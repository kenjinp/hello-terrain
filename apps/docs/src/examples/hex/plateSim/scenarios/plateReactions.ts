import { float, select, storage, uniform, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_MAX_RATE, PULL_GAIN, RESIST_GAIN, GRIP_GAIN } from "../constants";
import { createPlateReactions } from "../systems/plateReactions";

/** Publication, coefficient snapshots, retirement, failures and repeatable transactions. */
export async function checkPlateReactions(
  renderer: WebGPURenderer,
  time?: (run: () => void) => Promise<unknown>,
) {
  const count = 48;
  // Per plate: collision/area/continent/trench, flow, pull, outward resistance.
  const values = new Float32Array(count * 16);
  values.set([
    1, 2, 1, 0, 0.01, 0.002, 0, 0, 0, 0, 0.2, 0, 0.01, 0, 0, 0, 1, 3, 0, 0, -0.005, 0.001, 0, 0, 0,
    0, 0, 0, -0.01, 0, 0, 0, 0, 0, 0, 0, 0.01, 0.01, 0.01, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  const inputAttribute = new StorageBufferAttribute(values, 4);
  const source = storage(inputAttribute, "vec4", count * 4).toReadOnly();
  const outputAttribute = new StorageBufferAttribute(new Float32Array(count * 8).fill(-7), 4);
  const output = storage(outputAttribute, "vec4", count * 2);
  const request = uniform(true),
    sequence = uniform(0),
    grip = uniform(1);
  const reactions = createPlateReactions({
    count,
    request,
    sequence,
    cellAreaKm2: 1e6,
    cellWidthKm: 1000,
    slabPull: float(1),
    collisionGrip: grip,
    active: () => float(1).greaterThan(0),
    flow: (p) => source.element(p.mul(4).add(1)).xyz,
    statistics: (p) => source.element(p.mul(4)),
    pull: (p) => source.element(p.mul(4).add(2)).xyz,
    resistance: (p) => source.element(p.mul(4).add(3)).xyz,
    contact: (p, q) => [
      vec3(select(p.lessThan(2).and(q.lessThan(2)), float(22), float(0)), 0, 0),
      vec3(0),
      vec3(0),
    ],
    write: (p, spin, load, active) => {
      output.element(p.mul(2)).assign(vec4(spin, float(active)));
      output.element(p.mul(2).add(1)).assign(vec4(load, 0));
    },
  });
  const read = async () => ({
    motion: Array.from(new Float32Array(await renderer.getArrayBufferAsync(outputAttribute))),
    control: Array.from(
      new Float32Array(await renderer.getArrayBufferAsync(reactions.controlAttribute)),
    ),
  });
  const expected = (collisionGrip: number) => {
    // Integral of the tangential projection over an isotropic sphere is 2/3 of its area.
    const drag = [8 / 3, 2],
      front = [1, 1],
      drive: number[][] = [],
      mantle: number[][] = [];
    for (let p = 0; p < 2; p++) {
      mantle.push(
        [0, 1, 2].map(
          (a) =>
            drag[p] * values[p * 16 + 4 + a] +
            values[p * 16 + 8 + a] * PULL_GAIN * PLATE_SIM_MAX_RATE,
        ),
      );
      drive.push(
        mantle[p].map(
          (v, a) => v + values[p * 16 + 12 + a] * collisionGrip * RESIST_GAIN * PLATE_SIM_MAX_RATE,
        ),
      );
    }
    const k = (22 * GRIP_GAIN * collisionGrip) / 1000;
    const denominator = drag[0] * drag[1] + k * (drag[0] + drag[1]);
    const spins = [
      [((drag[1] + k) * drive[0][0] + k * drive[1][0]) / denominator],
      [((drag[0] + k) * drive[1][0] + k * drive[0][0]) / denominator],
    ];
    for (let p = 0; p < 2; p++) for (let a = 1; a < 3; a++) spins[p].push(drive[p][a] / drag[p]);
    const result = Array.from({ length: count * 8 }, () => 0);
    for (let p = 0; p < 2; p++) {
      result.splice(p * 8, 4, ...spins[p], 1);
      const load = spins[p].map(
        (v, a) => (mantle[p][a] - drag[p] * v) / (front[p] * PLATE_SIM_MAX_RATE),
      );
      result.splice(p * 8 + 4, 4, ...load, 0);
    }
    return result;
  };
  const error = (actual: number[], target: number[]) =>
    Math.max(...actual.map((v, i) => Math.abs(v - target[i])));
  const cases = [];
  try {
    reactions.reset(renderer);
    reactions.tick(renderer);
    const partial = await read();
    cases.push({
      name: "incomplete solve never publishes partial motion",
      control: partial.control,
      pass: partial.control[0] === 2 && partial.motion.every((x) => x === -7),
    });
    grip.value = 2;
    reactions.tick(renderer, 512);
    const completed = await read(),
      firstError = error(completed.motion, expected(1));
    cases.push({
      name: "frozen coefficients, paired torque solution and empty-slot retirement",
      control: completed.control,
      motion: completed.motion,
      expected: expected(1),
      error: firstError,
      pass: completed.control[0] === 3 && completed.control[3] === 1 && firstError < 2e-6,
    });
    reactions.tick(renderer, 32);
    const idle = await read();
    cases.push({
      name: "same sequence is applied once",
      pass: JSON.stringify(idle) === JSON.stringify(completed),
    });
    sequence.value = 1;
    reactions.tick(renderer, 512);
    const next = await read(),
      secondError = error(next.motion, expected(2));
    cases.push({
      name: "new physical sequence samples changed coefficients",
      control: next.control,
      error: secondError,
      pass: next.control[0] === 3 && next.control[3] === 2 && secondError < 2e-6,
    });
    values[2] = -4;
    inputAttribute.needsUpdate = true;
    sequence.value = 2;
    reactions.tick(renderer, 512);
    const failed = await read();
    cases.push({
      name: "invalid drag fails without overwriting completed motion",
      control: failed.control,
      pass:
        failed.control[0] === 4 &&
        failed.control[3] === 2 &&
        JSON.stringify(failed.motion) === JSON.stringify(next.motion),
    });
    values[2] = 1;
    inputAttribute.needsUpdate = true;
    grip.value = 1;
    sequence.value = 0;
    reactions.reset(renderer);
    reactions.tick(renderer, 512);
    const reset = await read();
    cases.push({
      name: "reset repeats the first transaction",
      pass: JSON.stringify(reset) === JSON.stringify(completed),
    });
    request.value = false;
    sequence.value = 3;
    reactions.tick(renderer, 32);
    const disabled = await read();
    cases.push({
      name: "disabled request is inert",
      pass: JSON.stringify(disabled) === JSON.stringify(reset),
    });
    const timings: unknown[] = [];
    if (time) {
      request.value = true;
      sequence.value = 0;
      for (let repetition = 0; repetition < 3; repetition++)
        timings.push(
          await time(() => {
            reactions.reset(renderer);
            reactions.tick(renderer, 512);
          }),
        );
    }
    return {
      cases,
      count,
      batches: 512,
      timings,
      bytes: reactions.bytes,
      pass: cases.every((x) => x.pass),
    };
  } finally {
    reactions.dispose();
  }
}
