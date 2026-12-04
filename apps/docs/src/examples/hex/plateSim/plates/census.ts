import {
  COUNTERS_PER_PLATE,
  COUNTER_AREA,
  COUNTER_CONTINENT,
  COUNTER_CRASHES,
  COUNTER_GRIP,
  COUNTER_PULL,
  COUNTER_RESIST,
  COUNTER_TRENCH,
  FORCE_SCALE,
} from "../constants";
import type { Clock, Plate } from "../types";

type Vec3 = [number, number, number];

/** What one plate did, per step, since the last census. */
export type PlateCount = {
  index: number;
  plate: Plate;
  /** Cells where its land pressed on another plate's land. */
  crashes: number;
  /** Cells it covers, and how many of them are continent. */
  area: number;
  continent: number;
  /** Trench its sea floor is sinking at, weighted by how old the floor is, in thousands of km. */
  trench: number;
  /** Turning force from its sinking slabs, in the same units. */
  pull: Vec3;
  /** Turning force from continents gripping it, per unit of top speed. */
  grip: Vec3;
  /** Turning force from mountain belts pushing back on it, per 1000 km of front at full height. */
  resist: Vec3;
};

export type Census = {
  /** Active plates that still cover some of the planet. */
  counts: PlateCount[];
  /** Continental cells on the whole planet. */
  landCells: number;
};

/**
 * Census: turn the GPU's running totals into per-step figures for each plate.
 *
 * Also retires any plate that no longer covers a single cell: it has been
 * swallowed whole, and its slot is free for a new plate.
 */
export function takeCensus(
  totals: Uint32Array,
  plates: Plate[],
  clock: Clock,
  stepped: number,
): Census {
  const counts: PlateCount[] = [];
  let landCells = 0;
  for (let index = 0; index < plates.length; index++) {
    // Totals wrap at 2^32; the change since last time survives that, and
    // read as a signed number it is right for forces too.
    const since = (k: number) => {
      const at = index * COUNTERS_PER_PLATE + k;
      const delta = (totals[at] - clock.lastCounters[at]) | 0;
      clock.lastCounters[at] = totals[at];
      return delta / stepped;
    };
    const force = (first: number): Vec3 => [
      since(first) / FORCE_SCALE,
      since(first + 1) / FORCE_SCALE,
      since(first + 2) / FORCE_SCALE,
    ];
    const crashes = since(COUNTER_CRASHES);
    const area = since(COUNTER_AREA);
    const continent = since(COUNTER_CONTINENT);
    const trench = since(COUNTER_TRENCH) / FORCE_SCALE;
    const pull = force(COUNTER_PULL);
    const grip = force(COUNTER_GRIP);
    const resist = force(COUNTER_RESIST);
    landCells += continent;
    const plate = plates[index];
    if (!plate.active) continue;
    if (area < 1) {
      plate.active = false;
      continue;
    }
    counts.push({ index, plate, crashes, area, continent, trench, pull, grip, resist });
  }
  return { counts, landCells };
}
