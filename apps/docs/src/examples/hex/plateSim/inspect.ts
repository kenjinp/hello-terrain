import { materialHeatCpu } from "./material";
import { hexCenter } from "@hello-terrain/hex";
import { locateJittered } from "../hexPlayground";
import {
  LAND_METRES,
  PLAINS,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_HOTSPOTS,
  SEA_METRES,
  CONTINENT_MIN,
  CRUST_KM_PER_HEIGHT,
} from "./constants";
import {
  CAUSE_COLLISION,
  CAUSE_UNDER_CONTINENT,
  CAUSE_UNDER_SEA_FLOOR,
  elevationCpu,
} from "./crust";
import type { Plate, TileCause, TileFeature, TileInfo } from "./types";
import { tagCauseCpu, tagFreshCpu } from "./tags";
import type { World } from "./world";

/**
 * The cell drawn under a direction: the one whose jittered centre is
 * nearest when cells are drawn jittered, the true cell otherwise. Matches
 * `views/sample.ts`, so what is picked is what is seen.
 */
export function pickCell(
  world: World,
  direction: [number, number, number],
  jittered: boolean,
): { i: number; j: number; slot: number } {
  const cell = locateJittered(
    direction[0],
    direction[1],
    direction[2],
    world.level,
    jittered ? 1 : 0,
    [0, 0],
  );
  return { i: cell[0], j: cell[1], slot: cell[0] + world.n + (cell[1] + world.n) * world.width };
}

const CAUSES: Record<number, TileCause> = {
  [CAUSE_COLLISION]: "continent pressed into continent",
  [CAUSE_UNDER_CONTINENT]: "sea floor sinking under continent",
  [CAUSE_UNDER_SEA_FLOOR]: "sea floor sinking under sea floor",
};

/**
 * Turn a cell's raw records (from `systems/probe.ts`) into something a
 * person can read: unpacked, in Earth's units, and labelled the way the
 * features view labels it.
 */
export function describeTile(
  world: World,
  plates: Plate[],
  cell: { i: number; j: number },
  records: Float32Array,
): TileInfo {
  const [, , sediment, plateWord, continental, squeezed, material, age, tag, , , pile] = records;
  const heat = materialHeatCpu(material);
  const elevation = elevationCpu(continental, age, sediment, pile, tag);
  const land = elevation > 0;
  const continent = continental > CONTINENT_MIN;
  const kind = continent ? "continent" : land ? "island" : "sea floor";
  const squeeze = Math.max(0, Math.min(1, squeezed));
  const causeNumber = tagCauseCpu(tag);
  const onOverlap = tagFreshCpu(tag);
  const cause = squeeze >= 0.03 ? (CAUSES[causeNumber] ?? null) : null;

  const center = hexCenter(cell.i, cell.j, world.level, [0, 0, 0]);
  let hotspot = false;
  for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
    const [x, y, z, strength] = world.hotspots.data.subarray(h * 4, h * 4 + 4);
    if (strength > 0 && x * center[0] + y * center[1] + z * center[2] > world.hotspotReach)
      hotspot = true;
  }

  // How fast the plate carries this spot: |spin x position|, as cm per year
  // on an Earth-sized planet (1 km per million years is 0.1 cm a year).
  const plate = plates[Math.round(plateWord) - 1];
  const [sx, sy, sz] = plate?.active ? plate.spin : [0, 0, 0];
  const speed = Math.hypot(
    sy * center[2] - sz * center[1],
    sz * center[0] - sx * center[2],
    sx * center[1] - sy * center[0],
  );

  // Same order of precedence as the features view, highest first.
  let feature: TileFeature | null = null;
  if (hotspot) feature = "hotspot";
  else if (!land && age < 6) feature = "spreading ridge";
  else if (cause && onOverlap && causeNumber >= CAUSE_UNDER_CONTINENT) feature = "subduction front";
  else if (cause && causeNumber === CAUSE_UNDER_SEA_FLOOR) feature = "island arc";
  else if (cause && causeNumber === CAUSE_UNDER_CONTINENT) feature = "continental arc";
  else if (cause && causeNumber === CAUSE_COLLISION) feature = "collision belt";
  else if (pile > 0.03 && heat > 0.6) feature = "active volcano";
  else if (pile > 0.05) feature = "old volcano";
  else if (kind === "island") feature = "volcanic islands";

  return {
    cell: { i: cell.i, j: cell.j, level: world.level },
    plate: Math.round(plateWord),
    plateSpeedCmPerYear: speed * PLANET_RADIUS_KM * 0.1,
    kind,
    elevationMetres: land
      ? Math.max(elevation - PLAINS, 0.002) * LAND_METRES
      : Math.min(elevation, -0.0001) * SEA_METRES,
    ageMillionYears: age,
    heat,
    squeeze,
    cause,
    feature,
    hotspot,
    volcanicPileMetres: pile * (land ? LAND_METRES : SEA_METRES),
    crustKm: continental * CRUST_KM_PER_HEIGHT,
    sedimentMetres: sediment * (land ? LAND_METRES : SEA_METRES),
    erupting: pile > 0.03 && heat > 0.6,
  };
}
