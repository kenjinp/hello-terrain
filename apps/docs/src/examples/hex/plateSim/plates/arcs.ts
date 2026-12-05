import type { Clock } from "../types";
import type { World } from "../world";
import type { Census } from "./census";

/** The most new crust a cell of arc is given in one step, as a height (about 65 m). */
const MOST_PER_STEP = 0.01;

/**
 * The arcs' account: sediment that sea floor has taken down the trenches
 * and that has not yet come back up as arc crust (see `behaviours/arcs.ts`).
 * A third of what is owed is paid out over about as many steps again,
 * spread over the arcs there are.
 */
export function settleArcs(world: World, census: Census, clock: Clock, stepped: number) {
  clock.arcOwed += census.seaSedimentLost - census.arcLaid * stepped;
  const due = census.arcSites * Math.max(stepped, 1) * 3;
  world.uniforms.arcDrop.value =
    clock.arcOwed > 0 && census.arcSites >= 1 ? Math.min(clock.arcOwed / due, MOST_PER_STEP) : 0;
}
