import { Fn, float, instanceIndex, select, storage, uint, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateReactions } from "../systems/plateReactions";
import { createStepSchedule } from "../systems/stepSchedule";
import { GRIP_GAIN } from "../constants";

/** Real reaction and clock builders: no host observation selects either stage. */
export async function checkReactionSchedule(renderer: WebGPURenderer) {
  const cases = [];
  for (const fail of [false, true]) {
    // Clock, then spin/accumulated rotation for each of two plates.
    const attribute = new StorageBufferAttribute(new Float32Array(32), 4);
    const source = storage(attribute, "vec4", 8);
    const shared = {
      attribute,
      offset: 0,
      element: (row: import("three/webgpu").Node) => source.element(row),
      readElement: (row: import("three/webgpu").Node) => source.element(row),
    };
    const reactions = createPlateReactions({
      count: 2,
      request: source.element(1).w.equal(6),
      sequence: source.element(2).z,
      cellAreaKm2: 1e6,
      cellWidthKm: 1000,
      slabPull: float(0),
      collisionGrip: float(1),
      active: () => float(1).greaterThan(0),
      flow: (p) => vec3(select(p.equal(0), float(0.01), float(-0.005)), 0, 0),
      statistics: () => vec4(1, 1, fail ? -1 : 0, 0),
      pull: () => vec3(0),
      resistance: () => vec3(0),
      contact: () => [vec3(22, 0, 0), vec3(0), vec3(0)],
      write: (p, spin, _load, active) =>
        source.element(p.mul(2).add(4)).assign(vec4(spin, float(active))),
    });
    const schedule = createStepSchedule({
      state: shared,
      requestedYears: float(1.25),
      maximumStepYears: float(0.25),
      requiredExchanges: () => float(1),
      clearMaximumCrust: () => {},
      riverDone: float(1).greaterThan(0),
      reaction: {
        required: float(1).greaterThan(0),
        complete: reactions.complete,
        failed: reactions.failed,
      },
      workgroups: { rotation: 1, move: 0, exchange: 0, age: 0 },
    });
    const rotation = Fn(() => {
      const plate = uint(instanceIndex);
      source
        .element(plate.mul(2).add(5))
        .xyz.addAssign(source.element(plate.mul(2).add(4)).xyz.mul(source.element(1).x));
    })()
      .compute(2)
      .setName("plateSimReactionScheduleRotation");
    (rotation as typeof rotation & { dispatchSize: unknown }).dispatchSize =
      schedule.dispatch.rotation;
    const p = schedule.passes,
      batch = [
        p.begin,
        rotation,
        p.afterMove,
        p.prepareFirst,
        p.prepareSecond,
        p.prepareAge,
        p.finish,
        ...reactions.passes,
        p.finishReaction,
        p.finishRiver,
      ];
    const read = async () => ({
      field: Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute))),
      reaction: Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(reactions.controlAttribute)),
      ),
    });
    const tick = (count: number) => {
      for (let i = 0; i < count; i++) renderer.compute(batch as never);
    };
    try {
      schedule.reset(renderer);
      reactions.reset(renderer);
      schedule.request(renderer);
      tick(1);
      const partial = await read();
      tick(128);
      const result = await read();
      // A uniform spherical plate contributes the angular projection 2/3
      // of its area. Solve the two scalar torque equations independently.
      const drag = 2 / 3,
        k = (22 * GRIP_GAIN) / 1000,
        a = Math.fround(0.01),
        b = Math.fround(-0.005);
      const velocities = [
        ((drag + k) * a + k * b) / (drag + 2 * k),
        ((drag + k) * b + k * a) / (drag + 2 * k),
      ];
      const rotationError = fail
        ? 0
        : Math.max(...velocities.map((v, plate) => Math.abs(result.field[plate * 8 + 20] - v))); // Four post-reaction quarter-Myr steps.
      const partialHeld = fail
        ? partial.field[7] === 5
        : partial.field[7] === 6 && partial.field[16] === 0 && partial.field[24] === 0;
      const pass = fail
        ? result.field[0] === 0.25 &&
          result.field[2] === 1 &&
          result.field[7] === 5 &&
          result.field[14] === 4 &&
          result.reaction[0] === 4 &&
          result.reaction[3] === 0 &&
          result.field.slice(16).every((v) => v === 0)
        : result.field[0] === 1.25 &&
          result.field[2] === 0 &&
          result.field[7] === 0 &&
          result.field[10] === 5 &&
          result.field[13] === 1 &&
          result.field[14] === 0 &&
          result.reaction[0] === 3 &&
          result.reaction[3] === 5 &&
          rotationError < 1e-8;
      cases.push({
        name: fail
          ? "failed torque blocks motion and river"
          : "completed torque precedes every later motion",
        partialHeld,
        partial,
        result,
        velocities,
        rotationError,
        pass: partialHeld && pass,
      });
    } finally {
      reactions.dispose();
      schedule.dispose();
      rotation.dispose();
    }
  }
  return { cases, pass: cases.every((x) => x.pass) };
}
