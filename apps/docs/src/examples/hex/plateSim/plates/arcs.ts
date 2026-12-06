import type { Clock } from "../types";
import type { World } from "../world";
import type { Census } from "./census";

/** The most new crust a cell of arc is given in one step, as a height (about 65 m). */
const MOST_PER_STEP = 0.01;

/** How long what goes down a trench takes to come back up, in Myr: the slab has to sink some 100 km first. */
const RISES_IN_MYR = 3;

/**
 * The arcs' account: sediment that sea floor has taken down the trenches
 * and that has not yet come back up as arc crust (see `behaviours/arcs.ts`).
 * What is owed is paid out over the time it takes to rise, or over as long
 * again as since the last count if that is longer, spread over the arcs
 * there are.
 */
export function settleArcs(
  world: World,
  census: Census,
  clock: Clock,
  stepped: number,
  years: number,
) {
  clock.arcOwed += census.seaSedimentLost - census.arcLaid * stepped;
  const steps = Math.max(stepped, (RISES_IN_MYR * stepped) / Math.max(years, 1e-6), 1);
  const due = census.arcSites * steps;
  world.uniforms.arcDrop.value =
    clock.arcOwed > 0 && census.arcSites >= 1 ? Math.min(clock.arcOwed / due, MOST_PER_STEP) : 0;
}
