import type { Clock } from "../types";
import type { World } from "../world";
import type { Census } from "./census";

/**
 * Ledger: a diagnostic of the material inventory before and after movement.
 * Conservative transport moves the rock itself. This counter never feeds
 * replacement crust back into a mountain belt.
 *
 * Sediment riding on a continent is counted with it, since it is lost at a
 * join just as the continent under it is. Sediment on sea floor is not:
 * what goes down a trench is gone, which is the planet's one way of losing
 * rock, against the new crust that volcanic arcs add.
 */
export function settleLedger(world: World, census: Census, clock: Clock, stepped: number) {
  clock.owed += (census.crustSettled - census.crustMoved) * stepped;
  // Transport conserves the columns directly. The quantized census is a
  // diagnostic, not a source of rock that would amplify rounding errors.
  clock.repaying = 0;
  world.uniforms.repay.value = 0;
}
