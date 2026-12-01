import type { Dice } from "../types";
import type { Census } from "./census";
import { newSpin } from "./motion";

/**
 * Welding: continents that have run into each other stop fighting.
 *
 * Plates with enough land pressed on land weld: from now on they move as
 * one, at the pace of the largest. A later rift can part them again. A plate
 * crashing alone (its partner too big to notice) just eases off, and sets off
 * afresh once it has all but stopped.
 */
export function weldCollidingPlates(census: Census, dice: Dice) {
  const crashing = census.counts.filter(({ crashes, area }) => crashes / Math.sqrt(area) > 0.05);
  if (crashing.length > 1) {
    crashing.sort((a, b) => b.area - a.area);
    for (const { plate } of crashing.slice(1)) {
      plate.spin = [...crashing[0].plate.spin];
      plate.cruise = crashing[0].plate.cruise;
    }
  } else if (crashing.length === 1) {
    const plate = crashing[0].plate;
    plate.spin = [plate.spin[0] * 0.5, plate.spin[1] * 0.5, plate.spin[2] * 0.5];
    if (Math.hypot(...plate.spin) < plate.cruise * 0.2) Object.assign(plate, newSpin(dice));
  }
}
