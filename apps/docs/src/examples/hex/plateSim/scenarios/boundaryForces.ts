import { Fn, cos, float, instanceIndex, normalize, sin, uint, vec3, vec4 } from "three/tsl";
import type { WebGPURenderer } from "three/webgpu";
import { accumulateBoundaryForces } from "../behaviours/boundaryForces";
import type { TransportEdge } from "../behaviours/transport";
import {
  COUNTER_CONTACTS,
  COUNTER_RESIST,
  COUNTERS_PER_PLATE,
  CRUST_KM_PER_HEIGHT,
  FORCE_SCALE,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_PLATES,
} from "../constants";
import { materialWordCpu } from "../material";
import { createPlateContacts } from "../systems/plateContacts";
import { createWorld } from "../world";

/** Half-circle contact: analytic tensor, pressure torque, reversed-edge ownership and refinement. */
export async function checkBoundaryForces(renderer: WebGPURenderer) {
  const cases = [];
  for (const config of [
    { segments: 32, axis: 0, reversed: false, otherKm: 70 },
    { segments: 64, axis: 0, reversed: false, otherKm: 70 },
    { segments: 128, axis: 0, reversed: false, otherKm: 70 },
    { segments: 64, axis: 0, reversed: true, otherKm: 70 },
    { segments: 64, axis: 2, reversed: false, otherKm: 70 },
    { segments: 64, axis: 0, reversed: false, otherKm: 10 },
  ]) {
    const world = createWorld(4, {}, false, true);
    const sample = Fn(() => {
      const i = uint(instanceIndex),
        angle = float(i).mul(Math.PI / config.segments);
      const middleAngle = angle.add(Math.PI / (2 * config.segments));
      const radial = (theta: ReturnType<typeof float>) =>
        config.axis === 0 ? vec3(0, cos(theta), sin(theta)) : vec3(cos(theta), sin(theta), 0);
      const normal = config.axis === 0 ? vec3(1, 0, 0) : vec3(0, 0, 1);
      const middle = radial(middleAngle);
      const edge: TransportEdge = {
        slot: i,
        otherSlot: i.add(config.segments),
        center: normalize(middle.add(normal.mul(0.01))),
        otherCenter: normalize(middle.sub(normal.mul(0.01))),
        before: radial(angle),
        after: radial(angle.add(Math.PI / config.segments)),
        rest: vec4(0, 0, 0, 1),
        otherRest: vec4(0, 0, 0, 2),
        crust: vec4(70 / CRUST_KM_PER_HEIGHT, 0, materialWordCpu(1, 0), 80),
        otherCrust: vec4(config.otherKm / CRUST_KM_PER_HEIGHT, 0, materialWordCpu(2, 0), 80),
        tag: vec4(0),
        otherTag: vec4(0),
      };
      accumulateBoundaryForces(world, edge);
      if (config.reversed)
        accumulateBoundaryForces(world, {
          slot: edge.otherSlot,
          otherSlot: edge.slot,
          center: edge.otherCenter,
          otherCenter: edge.center,
          before: edge.after,
          after: edge.before,
          rest: edge.otherRest,
          otherRest: edge.rest,
          crust: edge.otherCrust,
          otherCrust: edge.crust,
          tag: edge.otherTag,
          otherTag: edge.tag,
        });
    })()
      .compute(config.segments)
      .setName("plateSimBoundaryForcesCheck");
    const contacts = createPlateContacts({
      count: PLATE_SIM_MAX_PLATES,
      counterAttribute: world.counters.attribute,
      wordOffset: COUNTER_CONTACTS,
      boundaryLengthKm: 2 * world.cellKm,
      enabled: float(1).equal(1),
      years: float(1),
    });
    try {
      renderer.compute(contacts.passes.reset as never);
      renderer.compute(sample as never);
      renderer.compute(contacts.passes.sample as never);
      const [tensorBuffer, counterBuffer] = await Promise.all([
        renderer.getArrayBufferAsync(contacts.attribute),
        renderer.getArrayBufferAsync(world.counters.attribute),
      ]);
      const tensor = Array.from(new Float32Array(tensorBuffer).slice(0, 6));
      const counters = new Int32Array(counterBuffer);
      const torques = [0, 1].map((p) =>
        Array.from(
          counters.slice(
            p * COUNTERS_PER_PLATE + COUNTER_RESIST,
            p * COUNTERS_PER_PLATE + COUNTER_RESIST + 3,
          ),
          (x) => x / FORCE_SCALE,
        ),
      );
      const expectedTensor = [0, 0, 0, 0, 0, 0],
        expectedTorque = [0, 0, 0];
      if (config.otherKm === 70) {
        expectedTensor[config.axis === 0 ? 0 : 5] = Math.PI * PLANET_RADIUS_KM;
        const pressure = (0.5 * 2800 * 9.81 * (1 - 2800 / 3300) * (70000 ** 2 - 35000 ** 2)) / 1e12;
        expectedTorque[config.axis === 0 ? 1 : 0] = ((2 * PLANET_RADIUS_KM) / 1000) * pressure;
      }
      const tensorError =
        Math.max(...tensor.map((x, i) => Math.abs(x - expectedTensor[i]))) /
        (Math.PI * PLANET_RADIUS_KM);
      const torqueError =
        Math.max(...torques[0].map((x, i) => Math.abs(x - expectedTorque[i]))) /
        Math.max(1, ...expectedTorque);
      const internalTorque = Math.max(...torques[0].map((x, i) => Math.abs(x + torques[1][i])));
      cases.push({
        ...config,
        tensor,
        torques,
        expectedTensor,
        expectedTorque,
        tensorError,
        torqueError,
        internalTorque,
        pass: tensorError < 0.002 && torqueError < 0.002 && internalTorque < 0.002,
      });
    } finally {
      sample.dispose();
      contacts.dispose();
    }
  }
  const duplicateExact =
    JSON.stringify(cases[1].tensor) === JSON.stringify(cases[3].tensor) &&
    JSON.stringify(cases[1].torques) === JSON.stringify(cases[3].torques);
  return { cases, duplicateExact, pass: cases.every((x) => x.pass) && duplicateExact };
}
