import {
  COUNTERS_PER_PLATE,
  COUNTER_AREA,
  COUNTER_CONTINENT,
  COUNTER_CRASHES,
  COUNTER_CRUST_MOVED,
  COUNTER_CRUST_SETTLED,
  COUNTER_JOINS,
  COUNTER_ARC_LAID,
  COUNTER_ARC_SITES,
  COUNTER_COAST,
  COUNTER_CRUST_LAID,
  COUNTER_SEA_SEDIMENT_MOVED,
  COUNTER_SEA_SEDIMENT_SETTLED,
  SEA_SEDIMENT_SCALE,
  COUNTER_RIVER_LAID,
  COUNTER_RIVER_LOAD,
  COUNTER_SEA_AGE,
  RIVER_SCALE,
  SEA_AGE_UNIT,
  CRUST_COUNT_SCALE,
  COUNTER_GRIP,
  COUNTER_PULL,
  COUNTER_RESIST,
  COUNTER_TRENCH,
  FORCE_SCALE,
  JOIN_SCALE,
  PLATE_SIM_MAX_PLATES,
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
  /** Continental crust the last moves lost from this plate, per step, and the weight of collision belt it has to take it back. */
  crustLost: number;
  joins: number;
  /** Crust its collision belts were handed back, per step. */
  crustLaid: number;
};

export type Census = {
  /** Active plates that still cover some of the planet. */
  counts: PlateCount[];
  /** Continental cells on the whole planet. */
  landCells: number;
  /**
   * Per step, over the whole planet: rock before each move, after it, and
   * how much collision belt there is (cells, weighted by their squeeze).
   */
  crustSettled: number;
  crustMoved: number;
  joins: number;
  /** Rock rivers took off the land, sediment they laid at coasts, and cells of coast with room, per step, as heights. */
  riverLoad: number;
  riverLaid: number;
  coast: number;
  /** Sediment the sea floor lost to the moves since the last census, in all (as heights), and what arcs laid and how many cells of arc there were, per step. */
  seaSedimentLost: number;
  arcLaid: number;
  arcSites: number;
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
  let crustSettled = 0;
  let crustMoved = 0;
  let joins = 0;
  let riverLoad = 0;
  let riverLaid = 0;
  let coast = 0;
  let seaSedimentLost = 0;
  let arcLaid = 0;
  let arcSites = 0;
  for (let index = 0; index < PLATE_SIM_MAX_PLATES; index++) {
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
    // These wrap as unsigned, not signed: the totals are large.
    const count = (k: number) => {
      const at = index * COUNTERS_PER_PLATE + k;
      const delta = (totals[at] - clock.lastCounters[at]) >>> 0;
      clock.lastCounters[at] = totals[at];
      return delta / stepped;
    };
    const settled = count(COUNTER_CRUST_SETTLED) / CRUST_COUNT_SCALE;
    const moved = count(COUNTER_CRUST_MOVED) / CRUST_COUNT_SCALE;
    const plateJoins = count(COUNTER_JOINS) / JOIN_SCALE;
    const crustLaid = count(COUNTER_CRUST_LAID) / RIVER_SCALE;
    crustSettled += settled;
    crustMoved += moved;
    joins += plateJoins;
    const seaAge = count(COUNTER_SEA_AGE) * SEA_AGE_UNIT;
    riverLoad += count(COUNTER_RIVER_LOAD) / RIVER_SCALE;
    riverLaid += count(COUNTER_RIVER_LAID) / RIVER_SCALE;
    coast += count(COUNTER_COAST);
    arcLaid += count(COUNTER_ARC_LAID) / RIVER_SCALE;
    arcSites += count(COUNTER_ARC_SITES);
    // The two totals are huge and wrap; their difference is small, and
    // comes out right when taken as a signed number.
    const settledAt = index * COUNTERS_PER_PLATE + COUNTER_SEA_SEDIMENT_SETTLED;
    const movedAt = index * COUNTERS_PER_PLATE + COUNTER_SEA_SEDIMENT_MOVED;
    const before = (totals[settledAt] - clock.lastCounters[settledAt]) | 0;
    const after = (totals[movedAt] - clock.lastCounters[movedAt]) | 0;
    clock.lastCounters[settledAt] = totals[settledAt];
    clock.lastCounters[movedAt] = totals[movedAt];
    seaSedimentLost += ((before - after) | 0) / SEA_SEDIMENT_SCALE;
    const plate = plates[index];
    if (!plate?.active) continue;
    if (area < 1) {
      plate.active = false;
      continue;
    }
    // Rounded down cell by cell, so half a unit is added back.
    if (area - continent >= 1) plate.seaAge = seaAge / (area - continent) + SEA_AGE_UNIT / 2;
    counts.push({
      index,
      plate,
      crashes,
      area,
      continent,
      trench,
      pull,
      grip,
      resist,
      crustLost: settled - moved,
      joins: plateJoins,
      crustLaid,
    });
  }
  return {
    counts,
    landCells,
    crustSettled,
    crustMoved,
    joins,
    riverLoad,
    riverLaid,
    coast,
    seaSedimentLost,
    arcLaid,
    arcSites,
  };
}
