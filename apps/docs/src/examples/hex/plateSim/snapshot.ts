import { readPlateSources, readSettledColumns } from "./readback";
import { materialHeatCpu } from "./material";
import { hexCanonical, hexCenter, hexLocate } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import {
  CONTINENT_MIN,
  CRUST_KM_PER_HEIGHT,
  LAND_METRES,
  PLANET_RADIUS_KM,
  SEA_METRES,
  SURFACE_KM_PER_HEIGHT,
} from "./constants";
import { SEDIMENT_SOLID_FRACTION } from "./behaviours/rockColumns";
import { elevationCpu } from "./crust";
import type { Clock, Column, Plate, Snapshot } from "./types";
import type { World } from "./world";

/**
 * Snapshot: the whole planet read back from the GPU once, to look things up
 * in on the CPU as often as wanted. This is what the feature tests measure
 * from (`scenarios/`).
 *
 * Heights are physical metres with one land/sea scale. Sediment is bulk
 * thickness in metres; volcanic rock is solid thickness in metres. Passive
 * markers are solid-equivalent km in each reservoir.
 */
export async function takeSnapshot(
  world: World,
  renderer: WebGPURenderer,
  plates: Plate[],
  clock: Clock,
): Promise<Snapshot> {
  const [rest, crust, tag, sources] = await Promise.all([
    readSettledColumns(world.rest, renderer),
    readSettledColumns(world.crust, renderer),
    readSettledColumns(world.tag, renderer),
    readPlateSources(world, renderer),
  ]);
  const provenance = world.provenance
    ? sources.subarray(world.provenance.offset, world.provenance.offset + world.slotCount * 4)
    : undefined;
  const { level, n, width, slotCount } = world;

  const column = (slot: number): Column => {
    const continental = crust[slot * 4];
    const sediment = rest[slot * 4 + 2];
    const volcanic = tag[slot * 4 + 3];
    const age = crust[slot * 4 + 3];
    const elevation = elevationCpu(continental, age, sediment, volcanic, tag[slot * 4]);
    return {
      plate: Math.round(rest[slot * 4 + 3]) - 1,
      continent: continental > CONTINENT_MIN,
      land: elevation > 0,
      elevation: elevation > 0 ? elevation * LAND_METRES : elevation * SEA_METRES,
      crustKm: continental * CRUST_KM_PER_HEIGHT,
      sediment: sediment * LAND_METRES,
      volcanic: volcanic * LAND_METRES,
      ...(provenance
        ? {
            initialVolcanic: {
              continental: provenance[slot * 4] * CRUST_KM_PER_HEIGHT,
              sediment: provenance[slot * 4 + 1] * SURFACE_KM_PER_HEIGHT * SEDIMENT_SOLID_FRACTION,
              volcanic: provenance[slot * 4 + 2] * SURFACE_KM_PER_HEIGHT,
            },
          }
        : {}),
      age,
      squeeze: crust[slot * 4 + 1],
      heat: materialHeatCpu(crust[slot * 4 + 2]),
    };
  };
  const cell = [0, 0];
  const center: [number, number, number] = [0, 0, 0];
  const cellAreaKm2 = (4 * Math.PI * PLANET_RADIUS_KM * PLANET_RADIUS_KM) / world.cellCount;
  return {
    time: world.gpuTime
      ? sources[world.clock.offset] + sources[world.clock.offset + 1]
      : clock.time,
    cellKm: world.cellKm,
    cellAreaKm2,
    spins: plates.map((_, p) =>
      sources[p * 12 + 7] > 0 ? Array.from(sources.subarray(p * 12 + 4, p * 12 + 7)) : [0, 0, 0],
    ) as Snapshot["spins"],
    at(direction) {
      hexLocate(direction[0], direction[1], direction[2], level, cell);
      return column(cell[0] + n + (cell[1] + n) * width);
    },
    forEachCell(visit) {
      for (let slot = 0; slot < slotCount; slot++) {
        const i = (slot % width) - n;
        const j = Math.floor(slot / width) - n;
        hexCanonical(i, j, level, cell);
        if (cell[0] !== i || cell[1] !== j) continue;
        hexCenter(i, j, level, center);
        visit(column(slot), center);
      }
    },
  };
}
