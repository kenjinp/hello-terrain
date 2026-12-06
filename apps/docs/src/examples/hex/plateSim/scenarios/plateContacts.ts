import { Fn, If, Loop, float, storage, uint, uniform, vec3 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import {
  accumulatePlateContact,
  PLATE_CONTACT_AXIS_SCALE,
  PLATE_CONTACT_WORDS,
  plateContactPair,
} from "../behaviours/plateContact";
import { createPlateContacts } from "../systems/plateContacts";
import { createPlateTorqueBalance } from "../systems/plateTorqueBalance";

/** Integer reference for concurrent signed carry, tensor symmetry and time weighting. */
export async function checkPlateContacts(
  renderer: WebGPURenderer,
  time?: (run: () => void) => Promise<unknown>,
) {
  const count = 48,
    pairs = (count * (count - 1)) / 2,
    prefix = 4,
    boundaryLengthKm = 22;
  const raw = new Uint32Array(prefix + pairs * PLATE_CONTACT_WORDS + 4);
  raw.fill(12345, 0, prefix);
  raw.fill(54321, raw.length - 4);
  const counterAttribute = new StorageBufferAttribute(raw, 1);
  const counters = storage(counterAttribute, "uint", raw.length).toAtomic();
  const axisAttribute = new StorageBufferAttribute(
    new Float32Array([
      0.6,
      -0.8,
      0,
      0,
      1 / 3,
      2 / 3,
      -2 / 3,
      0,
      1 / PLATE_CONTACT_AXIS_SCALE,
      -1 / PLATE_CONTACT_AXIS_SCALE,
      0,
      0,
    ]),
    4,
  );
  const axes = storage(axisAttribute, "vec4", 3).toReadOnly();
  const axisIndex = uniform(0, "uint"),
    first = uniform(0, "uint"),
    second = uniform(1, "uint");
  const enabled = uniform(true),
    years = uniform(0.25);
  const contacts = createPlateContacts({
    count,
    counterAttribute,
    wordOffset: prefix,
    boundaryLengthKm,
    enabled,
    years,
  });
  const makeEmit = (observations: number) =>
    Fn(() => {
      const base = plateContactPair(first, second).mul(PLATE_CONTACT_WORDS).add(prefix);
      accumulatePlateContact(counters, base, axes.element(axisIndex).xyz);
    })()
      .compute(observations)
      .setName("plateSimContactFixtureEmit" + observations);
  const one = makeEmit(1),
    many = makeEmit(65536);
  const expectedTensor = (index: number, observations: number) => {
    const axis = Array.from(axisAttribute.array)
      .slice(index * 4, index * 4 + 3)
      .map((v) => BigInt(Math.round(Math.fround(v * PLATE_CONTACT_AXIS_SCALE))));
    return [
      axis[0] * axis[0],
      axis[0] * axis[1],
      axis[0] * axis[2],
      axis[1] * axis[1],
      axis[1] * axis[2],
      axis[2] * axis[2],
    ].map(
      (v) => (Number(v * BigInt(observations)) * boundaryLengthKm) / PLATE_CONTACT_AXIS_SCALE ** 2,
    );
  };
  const read = async () => ({
    field: Array.from(new Float32Array(await renderer.getArrayBufferAsync(contacts.attribute))),
    raw: Array.from(new Uint32Array(await renderer.getArrayBufferAsync(counterAttribute))),
  });
  const submit = (axis: number, duration: number, crowded = false) => {
    axisIndex.value = axis;
    years.value = duration;
    renderer.compute([crowded ? many : one, contacts.passes.sample] as never);
  };
  const cases = [];
  const compare = (actual: number[], expected: number[]) =>
    Math.max(
      ...expected.map((value, i) => Math.abs(actual[i] - value) / Math.max(Math.abs(value), 1e-20)),
    );
  const sentinels = (values: number[]) =>
    values.slice(0, prefix).every((v) => v === 12345) && values.slice(-4).every((v) => v === 54321);
  try {
    renderer.compute(contacts.passes.reset as never);
    submit(2, 0.25);
    let result = await read();
    const tiny = expectedTensor(2, 1).map((v) => v * 0.25);
    cases.push({
      name: "one negative integer quantum survives decoding",
      actual: result.field.slice(0, 6),
      expected: tiny,
      pass: compare(result.field.slice(0, 6), tiny) < 2e-7 && result.field[pairs * 8] === 0.25,
    });
    renderer.compute(contacts.passes.reset as never);
    submit(0, 0.25, true);
    submit(1, 0.75, true);
    result = await read();
    const tensorA = expectedTensor(0, 65536),
      tensorB = expectedTensor(1, 65536);
    const expected = tensorA.map((v, k) => v * 0.25 + tensorB[k] * 0.75);
    const tensorError = compare(result.field.slice(0, 6), expected);
    const cleared = result.raw.slice(prefix, -4).every((v) => v === 0);
    cases.push({
      name: "concurrent signed 64-bit accumulation and unequal physical time",
      observations: 131072,
      tensorError,
      cleared,
      sentinels: sentinels(result.raw),
      pass: tensorError < 5e-7 && cleared && sentinels(result.raw) && result.field[pairs * 8] === 1,
    });
    enabled.value = false;
    renderer.compute(contacts.passes.sample as never);
    const idle = await read();
    cases.push({
      name: "idle sampling is inert",
      pass: JSON.stringify(idle) === JSON.stringify(result),
    });
    enabled.value = true;
    renderer.compute(contacts.passes.clearWindow as never);
    first.value = 47;
    second.value = 0;
    submit(1, 0.5);
    result = await read();
    const last = (47 * 46) / 2;
    cases.push({
      name: "unordered pair and independent window",
      pass:
        compare(
          result.field.slice(last * 8, last * 8 + 6),
          expectedTensor(1, 1).map((v) => v * 0.5),
        ) < 2e-7 &&
        result.field.slice(0, last * 8).every((v) => v === 0) &&
        result.field[pairs * 8] === 0.5,
    });

    // Compose actual GPU builders: pair (0,47) applies equal/opposite torques.
    const balance = createPlateTorqueBalance({
      count,
      drag: () => float(1),
      drive: (plate) => vec3(float(plate.equal(0)), float(plate.equal(47)), 0),
      links: (plate, visit) => {
        Loop(count, ({ i }) => {
          const other = uint(i);
          If(other.notEqual(plate), () => {
            visit(other, contacts.rows(plate, other));
          });
        });
      },
    });
    try {
      balance.initialize(renderer);
      balance.step(renderer, 256);
      const field = new Float32Array(await renderer.getArrayBufferAsync(balance.attribute));
      const control = Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(balance.controlAttribute)),
      );
      const velocity = (p: number, a: number) => field[p * 24 + a] + field[p * 24 + 4 + a];
      const netTorque = [0, 1, 2].map((a) => velocity(0, a) + velocity(47, a) - Number(a < 2));
      cases.push({
        name: "GPU contact assembly composes with torque balance",
        control,
        netTorque,
        pass: control[0] === 3 && Math.hypot(...netTorque) < 2e-6,
      });
    } finally {
      balance.dispose();
    }
    const samples = 512;
    const timing = time
      ? await time(() => {
          for (let i = 0; i < samples; i++) renderer.compute(contacts.passes.sample as never);
        })
      : undefined;
    return {
      cases,
      bytes: contacts.bytes,
      counterBytes: contacts.counterBytes,
      samples,
      timing,
      pass: cases.every((x) => x.pass),
    };
  } finally {
    contacts.dispose();
    one.dispose();
    many.dispose();
  }
}
