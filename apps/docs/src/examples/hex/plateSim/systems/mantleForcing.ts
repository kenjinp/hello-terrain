import { hexCenter } from "@hello-terrain/hex/tsl";
import { Fn, cross, int, ivec2, select, storage, uint, vec4 } from "three/tsl";
import { IndirectStorageBufferAttribute } from "three/webgpu";
import { createMantleFlow } from "../behaviours/mantleFlow";
import { isContinent } from "../crust";
import {
  CONTINENT_DRAG,
  MANTLE_BACKGROUND_VISCOSITY_PA_S,
  MANTLE_CORE_RADIUS_KM,
  MANTLE_SHEAR_DEPTH_KM,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_PLATES,
} from "../constants";
import type { World } from "../world";
import { createPlateFlow } from "./plateFlow";

/** Live adapter: prescribed buoyancy -> Stokes basal field -> plate torque
 * projection. Ownership/coupling come from the completed physical step.
 * Workgroup barriers require indirect dispatch, not a per-invocation gate.
 */
export function createMantleForcing(world: World) {
  const outerRadiusKm = PLANET_RADIUS_KM - MANTLE_SHEAR_DEPTH_KM;
  const model = createMantleFlow({
    innerRadiusKm: MANTLE_CORE_RADIUS_KM,
    outerRadiusKm,
    viscosityPaS: MANTLE_BACKGROUND_VISCOSITY_PA_S,
    gravityMPerSecond2: 9.81,
    innerBoundary: "free-slip",
    outerBoundary: "free-slip",
  });
  const active = world.uniforms.mantleEnabled.and(world.uniforms.forcesEnabled);
  const projection = createPlateFlow({
    cellCount: world.slotCount,
    plateCount: PLATE_SIM_MAX_PLATES,
    cell: (slot) => {
      const cell = ivec2(
        int(slot.mod(world.width)).sub(world.n),
        int(slot.div(world.width)).sub(world.n),
      );
      const center = hexCenter(cell, int(world.level)).toVar();
      const velocity = model.velocity(center.mul(outerRadiusKm), {
        diagonal: world.uniforms.mantleDensityDiagonal,
        offDiagonal: world.uniforms.mantleDensityOffDiagonal,
      });
      return {
        plate: uint(world.rest.read[0].element(slot).w).sub(1),
        weight: select(
          isContinent(world.crust.read[0].element(slot)),
          uint(CONTINENT_DRAG),
          uint(1),
        ),
        angularDrive: cross(center, velocity).div(PLANET_RADIUS_KM),
      };
    },
    write: (plate, flow) => world.plateFlow.element(plate).assign(vec4(flow, 0)),
  });
  const groups = [
    Math.ceil((PLATE_SIM_MAX_PLATES * 8 + 1) / 64),
    Math.ceil(world.slotCount / 256),
    Math.ceil(PLATE_SIM_MAX_PLATES / 64),
  ];
  const dispatch = projection.passes.map((pass) => {
    const attribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
    (pass as typeof pass & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
      attribute;
    return storage(attribute, "uint", 3);
  });
  const gate = Fn(() => {
    const ready = active.and(world.clock.readElement(uint(1)).w.equal(3));
    for (let k = 0; k < dispatch.length; k++)
      dispatch[k].element(0).assign(select(ready, uint(groups[k]), uint(0)));
  })()
    .compute(1)
    .setName("plateSimMantleForcingGate");
  return {
    passes: [gate, ...projection.passes],
    failed: active.and(projection.failed),
    bytes: projection.bytes + 36,
    reset() {
      // Reset is external initialization. Later input uploads must not touch
      // these GPU-owned sums or the derived plate-flow output.
      projection.attribute.array.fill(0);
      projection.attribute.needsUpdate = true;
    },
    dispose() {
      projection.dispose();
      gate.dispose();
    },
  };
}
