import type { Clock } from "../types";
import type { World } from "../world";
import type { Census } from "./census";

/** The most crust a cell at a join is handed back in one step. */
const MOST_PER_STEP = 0.04;

/**
 * Ledger: continental crust is not lost by moving it.
 *
 * Crust is moved by each cell choosing which parcel has arrived in it. Where
 * two continents meet, a cell has two to choose from and keeps one, so the
 * other is gone: that is the grid's way of shortening two continents that
 * are being pressed together, and the same happens in small amounts where
 * two ragged edges slide past each other. Continent cannot sink, so that
 * crust has to stay at the join.
 *
 * Rather than estimate how much goes missing, the plates measure it. The
 * GPU totals the continental crust before each move and again after it;
 * the difference is what the move lost. That is
 * owed, and it is handed back a share at a time to the cells where
 * continents are meeting, which is where it was lost. The repayments are
 * in the second total, so the debt closes on itself.
 */
export function settleLedger(world: World, census: Census, clock: Clock, stepped: number) {
  clock.owed += (census.crustSettled - census.crustMoved) * stepped;
  // Pay a third of what is owed over about as many steps again, spread over
  // the cells that are joins now.
  const due = census.joins * Math.max(stepped, 1) * 3;
  world.uniforms.repay.value =
    clock.owed > 0 && census.joins >= 1 ? Math.min(clock.owed / due, MOST_PER_STEP) : 0;
}
