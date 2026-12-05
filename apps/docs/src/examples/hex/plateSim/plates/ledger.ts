import type { Clock } from "../types";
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
export function settleLedger(census: Census, clock: Clock, stepped: number) {
  // Each plate keeps its own account, so crust lost in one collision is
  // handed back in that collision and not in another across the planet.
  let counted = 0;
  for (const { plate, crustLost, joins } of census.counts) {
    plate.owed = (plate.owed ?? 0) + crustLost * stepped - (plate.repaying ?? 0) * joins * stepped;
    counted += crustLost;
  }
  // What plates that no longer exist lost is shared among the rest.
  const orphaned =
    ((census.crustSettled - census.crustMoved - counted) * stepped) /
    Math.max(census.counts.length, 1);
  clock.owed = 0;
  clock.repaying = 0;
  for (const { plate, joins } of census.counts) {
    plate.owed = (plate.owed ?? 0) + orphaned;
    // Pay a third of what is owed over about as many steps again, spread
    // over the belt the plate has now.
    const due = joins * Math.max(stepped, 1) * 3;
    plate.repaying = plate.owed > 0 && joins >= 1 ? Math.min(plate.owed / due, MOST_PER_STEP) : 0;
    clock.owed += plate.owed;
  }
  // Land that docks changes plate, so one plate's loss can be another's
  // gain and not a loss at all. Plates in debt are paid in proportion, and
  // never more between them than the planet as a whole is short.
  const debts = census.counts.reduce((sum, { plate }) => sum + Math.max(plate.owed ?? 0, 0), 0);
  const scale = debts > 0 ? Math.min(Math.max(clock.owed, 0) / debts, 1) : 0;
  for (const { plate } of census.counts) {
    plate.repaying = (plate.repaying ?? 0) * scale;
    clock.repaying = Math.max(clock.repaying, plate.repaying);
  }
}
