import type { Node } from "three/webgpu";
import { hexCenter } from "@hello-terrain/hex/tsl";
import { asin, float, int, ivec2, length, min, uint, vec3 } from "three/tsl";
import { bareRockElevationKm, SEDIMENT_SOLID_FRACTION } from "../behaviours/rockColumns";
import { slabFlexure } from "../behaviours/flexure";
import {
  CRUST_KM_PER_HEIGHT,
  EROSION_SPREAD,
  PLANET_RADIUS_KM,
  SURFACE_KM_PER_HEIGHT,
  USUAL_EROSION,
} from "../constants";
import { oceanDepth } from "../crust";
import type { World } from "../world";
import { createRiverEvolution } from "./riverEvolution";

/** Adapt normalized live columns to the shared physical GPU river systems. */
export function createRiverErosion(world: World) {
  const scale = vec3(CRUST_KM_PER_HEIGHT, SURFACE_KM_PER_HEIGHT, SURFACE_KM_PER_HEIGHT);
  const markerScale = vec3(
    CRUST_KM_PER_HEIGHT,
    SURFACE_KM_PER_HEIGHT * SEDIMENT_SOLID_FRACTION,
    SURFACE_KM_PER_HEIGHT,
  );
  const rest = world.rest.write[0],
    crust = world.crust.write[0],
    tag = world.tag.write[0];
  const cellOfSlot = (slot: Node) =>
    ivec2(
      int(slot.mod(uint(world.width))).sub(world.n),
      int(slot.div(uint(world.width))).sub(world.n),
    );
  return createRiverEvolution({
    count: world.slotCount,
    cellAreaKm2: (4 * Math.PI * PLANET_RADIUS_KM ** 2) / world.cellCount,
    request: {
      active: world.clock.readElement(uint(1)).w.equal(4),
      sequence: world.clock.readElement(uint(2)).x,
      interval: float(1),
      rate: world.uniforms.erosionRate.mul(
        world.spreads.erosion / (EROSION_SPREAD * USUAL_EROSION),
      ),
    },
    valid: (slot) => rest.element(slot).w.greaterThan(0),
    columns: (slot) =>
      vec3(crust.element(slot).x, rest.element(slot).z, tag.element(slot).w).mul(scale),
    markers: world.provenance
      ? (slot) => world.provenance!.element(0, slot).xyz.mul(markerScale)
      : undefined,
    bareHeightKm: (slot, columns) =>
      bareRockElevationKm(
        columns.x,
        columns.z,
        oceanDepth(crust.element(slot).w).mul(SURFACE_KM_PER_HEIGHT),
        slabFlexure(crust.element(slot).w, tag.element(slot).x).mul(SURFACE_KM_PER_HEIGHT),
      ),
    neighbours(slot, visit) {
      const cell = cellOfSlot(slot).toVar(),
        center = hexCenter(cell, int(world.level)).toVar();
      world.forEachNeighbour(cell, (near) => {
        const position = hexCenter(cellOfSlot(near), int(world.level));
        const distance = asin(min(length(center.sub(position)).mul(0.5), 1)).mul(
          2 * PLANET_RADIUS_KM,
        );
        visit(near, distance);
      });
    },
    write(slot, columns, markers) {
      const normalized = columns.div(scale).toVar();
      crust.element(slot).x.assign(normalized.x);
      rest.element(slot).z.assign(normalized.y);
      tag.element(slot).w.assign(normalized.z);
      if (world.provenance) world.provenance.element(0, slot).xyz.assign(markers.div(markerScale));
    },
  });
}
