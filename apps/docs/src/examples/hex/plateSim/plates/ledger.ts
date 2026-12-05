import type { Clock } from "../types";
import type { World } from "../world";
import type { Census } from "./census";

/** The most crust a cell of collision belt is handed back in one step. */
const MOST_PER_STEP = 0.05;

/**
 * Ledger: rock is not lost by moving it.
 *
 * Crust is moved by each cell choosing which parcel has arrived in it. Where
 * two continents meet, a cell has two to choose from and keeps one, so the
 * other is gone: that is the grid's way of shortening two continents that
 * are being pressed together, and the same happens in small amounts where
 * two ragged edges slide past each other. Continent cannot sink, so that
 * crust has to stay in the collision.
 *
 * Rather than estimate how much goes missing, the plates measure it. The
 * GPU totals the rock before each move and again after it; the difference
 * is what the move lost. That is owed, and it is handed back a share at a
 * time across the belts that collisions are squeezing (`mountains.ts`),
 * most of it nearest the join. What has been handed back is taken off the
 * debt, so it closes on itself.
 *
 * Sediment riding on a continent is counted with it, since it is lost at a
 * join just as the continent under it is. Sediment on sea floor is not:
 * what goes down a trench is gone, which is the planet's one way of losing
 * rock, against the new crust that volcanic arcs add.
 */
export function settleLedger(world: World, census: Census, clock: Clock, stepped: number) {
  clock.owed += (census.crustSettled - census.crustMoved) * stepped;
  clock.owed -= clock.repaying * census.joins * stepped;
  // Pay a third of what is owed over about as many steps again, spread over
  // the belt there is now.
  const due = census.joins * Math.max(stepped, 1) * 3;
  clock.repaying =
    clock.owed > 0 && census.joins >= 1 ? Math.min(clock.owed / due, MOST_PER_STEP) : 0;
  world.uniforms.repay.value = clock.repaying;
}
