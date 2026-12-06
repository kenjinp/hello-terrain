import { hexCenter } from "@hello-terrain/hex/tsl";
import { Fn, If, cross, int, ivec2, select, storage, uint, vec3, vec4 } from "three/tsl";
import { IndirectStorageBufferAttribute, StorageBufferAttribute, type Node } from "three/webgpu";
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
  const active = world.uniforms.forcesEnabled;
  const resistanceAttribute = new StorageBufferAttribute(
    new Float32Array(PLATE_SIM_MAX_PLATES * 12),
    4,
  );
  const resistance = storage(resistanceAttribute, "vec4", PLATE_SIM_MAX_PLATES * 3);
  const rows = (p: Node): [Node, Node, Node] => [
    resistance.element(p.mul(3)).xyz,
    resistance.element(p.mul(3).add(1)).xyz,
    resistance.element(p.mul(3).add(2)).xyz,
  ];
  const projection = createPlateFlow({
    cellCount: world.slotCount,
    plateCount: PLATE_SIM_MAX_PLATES,
    cell: (slot) => {
      const cell = ivec2(
        int(slot.mod(world.width)).sub(world.n),
        int(slot.div(world.width)).sub(world.n),
      );
      const center = hexCenter(cell, int(world.level)).toVar();
      const angularDrive = vec3(0).toVar();
      If(world.uniforms.mantleEnabled, () => {
        const velocity = model.velocity(center.mul(outerRadiusKm), {
          diagonal: world.uniforms.mantleDensityDiagonal,
          offDiagonal: world.uniforms.mantleDensityOffDiagonal,
        });
        angularDrive.assign(cross(center, velocity).div(PLANET_RADIUS_KM));
      });
      return {
        plate: uint(world.rest.read[0].element(slot).w).sub(1),
        weight: select(
          isContinent(world.crust.read[0].element(slot)),
          uint(CONTINENT_DRAG),
          uint(1),
        ),
        angularDrive,
        position: center,
      };
    },
    write: (plate, flow) => {
      If(world.uniforms.mantleEnabled, () => world.plateFlow.element(plate).assign(vec4(flow, 0)));
    },
    resistance: {
      cellSolidAngle: (4 * Math.PI) / world.cellCount,
      write: (p, shape, weight) => {
        const area = (world.cellKm * world.cellKm) / 1e6;
        for (let k = 0; k < 3; k++)
          resistance
            .element(p.mul(3).add(k))
            .assign(vec4(shape[k].mul(area), k === 0 ? weight.mul(area) : 0));
      },
    },
  });
  const groups = [
    Math.ceil(projection.attribute.array.length / 64),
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
    bytes: projection.bytes + 36 + resistanceAttribute.array.byteLength,
    basal: {
      resistance: rows,
      drive: (p: Node) => {
        const flow = world.plateFlow.element(p).xyz,
          matrix = rows(p);
        return select(
          world.uniforms.mantleEnabled,
          flow.mul(resistance.element(p.mul(3)).w).mul(2 / 3),
          vec3(matrix[0].dot(flow), matrix[1].dot(flow), matrix[2].dot(flow)),
        );
      },
    },
    reset() {
      // Reset is external initialization. Later input uploads must not touch
      // these GPU-owned sums or the derived plate-flow output.
      projection.attribute.array.fill(0);
      projection.attribute.needsUpdate = true;
      resistanceAttribute.array.fill(0);
      resistanceAttribute.needsUpdate = true;
    },
    dispose() {
      projection.dispose();
      gate.dispose();
    },
  };
}
