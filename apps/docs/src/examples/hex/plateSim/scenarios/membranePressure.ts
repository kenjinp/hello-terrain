import { storage } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { createMembranePressure } from "../systems/membranePressure";

/** Pressure virtual work against direct curved-edge velocity quadrature.
 * Gauge and matched-pressure checks specifically cover deformation modes,
 * which a rigid-torque closure check alone cannot validate. */
export async function checkMembranePressure(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  plateCapacity = 3,
) {
  if (!Number.isInteger(plateCapacity) || plateCapacity < 3 || plateCapacity > 48)
    throw new Error("Membrane pressure fixture needs 3..48 plate slots");
  // One edge beyond the 65,536-edge dispatch preserves genuine partial-work
  // coverage, including a partial final workgroup.
  const count = 65537,
    plates = plateCapacity,
    data = new Float32Array(count * 12),
    attribute = new StorageBufferAttribute(data, 4),
    input = storage(attribute, "vec4", count * 3).toReadOnly();
  const sourceData = new Uint32Array([count, 0]),
    sourceAttribute = new StorageBufferAttribute(sourceData, 1),
    source = storage(sourceAttribute, "uint", 2).toReadOnly();
  const edge = (i: Node) => ({
    first: input.element(i.mul(3)).w,
    second: input.element(i.mul(3).add(1)).w,
    before: input.element(i.mul(3)).xyz,
    after: input.element(i.mul(3).add(1)).xyz,
    internalFirst: input.element(i.mul(3).add(2)).x,
    internalSecond: input.element(i.mul(3).add(2)).y,
    external: input.element(i.mul(3).add(2)).z,
  });
  const system = createMembranePressure({
    edgeCount: count,
    plateCount: plates,
    maximumPressure: 128,
    activeEdgeCount: source.element(0),
    inputFailed: source.element(1).notEqual(0),
    edge,
  });
  const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0),
    cross = (a: number[], b: number[]) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));
  const quadrature = Array.from({ length: 16 }, (_, i) => {
    let x = Math.cos((Math.PI * (i + 0.75)) / 16.5),
      derivative = 0;
    for (let iteration = 0; iteration < 16; iteration++) {
      let p = 1,
        q = 0;
      for (let j = 1; j <= 16; j++) {
        const previous = q;
        q = p;
        p = ((2 * j - 1) * x * q - (j - 1) * previous) / j;
      }
      derivative = (16 * (x * p - q)) / (x * x - 1);
      const next = x - p / derivative;
      if (Math.abs(next - x) < 1e-15) {
        x = next;
        break;
      }
      x = next;
    }
    return { x, weight: 2 / ((1 - x * x) * derivative * derivative) };
  });
  const reference = () => {
    const load = Array<number>(plates * 8).fill(0);
    let occupied = 0;
    for (let slot = 0; slot < count; slot++) {
      const row = Array.from(data.slice(slot * 12, slot * 12 + 12)),
        a = row[3],
        b = row[7];
      if (a >= plates) continue;
      occupied++;
      const before = row.slice(0, 3),
        after = row.slice(4, 7),
        chord = after.map((v, k) => v - before[k]),
        theta = 2 * Math.asin(Math.hypot(...chord) / 2),
        m = unit(before.map((v, k) => v + after[k])),
        n = unit(cross(m, chord)),
        t = cross(n, m),
        flux = Array<number>(8).fill(0);
      for (let k = 0; k < 3; k++) flux[k] = before[k] - after[k];
      for (const { x, weight } of quadrature) {
        const s = (x * theta) / 2,
          r = m.map((v, k) => v * Math.cos(s) + t[k] * Math.sin(s));
        for (let k = 3; k < 8; k++) {
          const er = sphericalMembraneBasis(k - 3).map((row) => dot(row, r)),
            radial = dot(er, r),
            velocity = er.map((v, j) => v - r[j] * radial);
          flux[k] += ((weight * theta) / 2) * dot(velocity, n);
        }
      }
      for (let k = 0; k < 8; k++) {
        load[a * 8 + k] += (row[10] - row[8]) * flux[k];
        load[b * 8 + k] += (row[9] - row[10]) * flux[k];
      }
    }
    return { load, occupied };
  };
  for (let i = 0; i < count; i++) {
    const m = unit([Math.sin(i + 0.1), Math.cos(i * 0.7), Math.sin(i * 1.3)]),
      t = unit(cross(m, Math.abs(m[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0])),
      angle = 0.003 + (i % 13) * 0.025;
    const before = m.map((v, k) => v * Math.cos(angle / 2) - t[k] * Math.sin(angle / 2)),
      after = m.map((v, k) => v * Math.cos(angle / 2) + t[k] * Math.sin(angle / 2));
    data.set([...before, i % 3, ...after, i % 5 === 0 ? i % 3 : (i + 1) % 3, 1, 1, 1, 0], i * 12);
  }
  const read = async () => new Float32Array(await renderer.getArrayBufferAsync(system.attribute)),
    control = async () =>
      new Uint32Array(await renderer.getArrayBufferAsync(system.counterAttribute));
  const execute = () => {
    attribute.needsUpdate = true;
    sourceAttribute.needsUpdate = true;
    renderer.compute(system.passes as never);
  };
  const cases = [];
  const check = async (name: string, zero = false) => {
    const expected = reference();
    execute();
    const first = await read(),
      state = await control();
    execute();
    const second = await read();
    const actual = Array.from({ length: plates * 8 }, (_, k) => first[k * 2] + first[k * 2 + 1]);
    const error =
        Math.hypot(...actual.map((v, k) => v - expected.load[k])) /
        Math.max(Math.hypot(...expected.load), 1e-30),
      repeat = first.every((v, k) => v === second[k]);
    cases.push({
      name,
      error,
      repeat,
      count: state[system.indices.count],
      actual,
      expected: expected.load,
      pass:
        error < 2e-6 &&
        repeat &&
        state[system.indices.error] === 0 &&
        state[system.indices.count] === expected.occupied &&
        (!zero || first.every((v) => v === 0)),
    });
    return first;
  };
  try {
    await check("matched uniform pressure cancels all eight modes", true);
    for (let i = 0; i < count; i++) {
      const a = ((i % 7) - 3) * 0.5,
        b = ((i % 11) - 5) * 0.25;
      data[i * 12 + 8] = a;
      data[i * 12 + 9] = b;
      data[i * 12 + 10] = (a + b) / 2;
    }
    const original = await check("internal and external pressure virtual work");
    const originalData = data.slice();
    for (let i = 0; i < count; i++) for (let k = 8; k < 11; k++) data[i * 12 + k] += 64;
    const shifted = await check("same pressure differences with reference shifted by 64");
    const gaugeError =
      Math.hypot(
        ...original.map((_, i) =>
          i % 2 === 0 ? shifted[i] + shifted[i + 1] - original[i] - original[i + 1] : 0,
        ),
      ) / Math.hypot(...original);
    cases.push({ name: "pressure reference invariance", gaugeError, pass: gaugeError < 2e-8 });
    data.set(originalData);
    for (let i = 0; i < count; i++) {
      const before = Array.from(data.slice(i * 12, i * 12 + 4)),
        after = Array.from(data.slice(i * 12 + 4, i * 12 + 8));
      data.set(after, i * 12);
      data.set(before, i * 12 + 4);
      [data[i * 12 + 8], data[i * 12 + 9]] = [data[i * 12 + 9], data[i * 12 + 8]];
    }
    const reverse = await check("reversed oriented face and owner labels");
    cases.push({
      name: "orientation leaves every published force unchanged",
      pass: reverse.every((v, k) => v === original[k]),
    });
    data.set(originalData);
    for (let i = 0; i < 128; i++) data[i * 12 + 3] = plates;
    const previous = await check("valid pressure modes after unused leading slots");
    renderer.compute(system.initializationPasses as never);
    renderer.compute(system.stepPasses as never);
    const partial = await read(),
      running = await control();
    renderer.compute(system.passes as never);
    const reset = await read();
    renderer.compute(system.stepPasses as never);
    renderer.compute(system.stepPasses as never);
    const idle = await read(),
      ended = await control();
    cases.push({
      name: "partial reset and idle preserve publication",
      pass:
        partial.every((v, k) => v === previous[k]) &&
        running[system.indices.phase] === 1 &&
        reset.every((v, k) => v === previous[k]) &&
        idle.every((v, k) => v === previous[k]) &&
        ended[system.indices.phase] === 3,
    });
    const saved = data[128 * 12 + 8];
    data[128 * 12 + 8] = 129;
    execute();
    const failed = await read(),
      invalid = await control();
    cases.push({
      name: "invalid internal pressure preserves prior forces",
      pass: failed.every((v, k) => v === previous[k]) && invalid[system.indices.error] === 1,
    });
    data[128 * 12 + 8] = saved;
    await check("reset recovers from invalid pressure");
    for (const [name, length, failure] of [
      ["oversized GPU source", count + 1, 0],
      ["upstream GPU source failure", count, 1],
    ] as [string, number, number][]) {
      sourceData.set([length, failure]);
      execute();
      const result = await read(),
        state = await control();
      cases.push({
        name,
        pass:
          result.every((v, k) => v === previous[k]) &&
          state[system.indices.phase] === 4 &&
          state[system.indices.error] === 1,
      });
    }
    sourceData.set([count, 0]);
    for (let i = 0; i < count; i++) data[i * 12 + 3] = plates;
    await check("no active edges publishes zero", true);
    data.set(originalData);
    for (let i = 0; i < count; i++) {
      data[i * 12 + 8] = -0;
      data[i * 12 + 9] = 0;
      data[i * 12 + 10] = -0;
    }
    await check("negative zero pressure reference is finite and cancels", true);
    data.set(originalData);
    execute();
    const fixed = createMembranePressure({
      edgeCount: count,
      plateCount: plates,
      maximumPressure: 128,
      edge,
    });
    try {
      renderer.compute(fixed.passes as never);
      const output = new Float32Array(await renderer.getArrayBufferAsync(fixed.attribute)),
        state = new Uint32Array(await renderer.getArrayBufferAsync(fixed.counterAttribute));
      cases.push({
        name: "fixed-length dispatch matches GPU-sized source including its partial workgroup",
        pass:
          output.every((v, k) => v === original[k]) &&
          state[fixed.indices.count] === count &&
          state[fixed.indices.phase] === 2 &&
          state[fixed.indices.error] === 0,
      });
    } finally {
      fixed.dispose();
    }
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let cycle = 0; cycle < 16; cycle++) {
              renderer.compute(system.initializationPasses as never);
              for (let k = 0; k < system.batches; k++) renderer.compute(system.stepPasses as never);
            }
          }),
        );
    return {
      cases,
      edgeCount: count,
      batches: system.batches,
      bytes: system.bytes,
      timings,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    system.dispose();
  }
}
