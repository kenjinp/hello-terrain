import type { Clock } from "../types";
import type { World } from "../world";
import type { Census } from "./census";

/** The most sediment a cell of coast is given in one step, as a height (about 65 m). */
const MOST_PER_STEP = 0.01;

/**
 * The rivers' account: rock taken off the land that has not yet been laid
 * down at a coast (see `behaviours/rivers.ts`). A third of what is owed is
 * paid out over about as many steps again, spread over the coast there is.
 */
export function settleRivers(world: World, census: Census, clock: Clock, stepped: number) {
  clock.riverOwed += (census.riverLoad - census.riverLaid) * stepped;
  const due = census.coast * Math.max(stepped, 1) * 3;
  world.uniforms.riverDrop.value =
    clock.riverOwed > 0 && census.coast >= 1 ? Math.min(clock.riverOwed / due, MOST_PER_STEP) : 0;
}
