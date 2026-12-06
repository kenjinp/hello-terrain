import {
  CONTINENT_DRAG,
  GRIP_GAIN,
  PLATE_SIM_MAX_RATE,
  PULL_GAIN,
  RESIST_GAIN,
} from "../constants";
import type { World } from "../world";
import type { Census } from "./census";

/** A collision front is never treated as shorter than this, in thousands of km: a first touch is not a point. */
const SHORTEST_CONTACT = 0.5;

/** The sliders that scale the forces; 1 is the tuned strength. */
export type ForceTuning = { slabPull: number; collisionGrip: number; mantleDrive: number };

/**
 * Forces: a plate's speed is whatever balances the forces on it.
 *
 * Plates have no momentum to speak of. The mantle is so stiff that a plate
 * moves only as fast as it is being pushed and stops the moment the push
 * does, so nothing here coasts or bounces. Each plate's spin is the one at
 * which the mantle's hold on it equals everything else:
 *
 * - Mantle drag. The mantle holds every cell of a plate to its own flow
 *   (see `mantle.ts`), continents three times as hard as sea floor. Left
 *   alone, a plate drifts with the flow beneath it.
 * - Slab pull. Sea floor sinking at a trench pulls the rest of its plate
 *   after it, harder the more trench there is and the older the floor.
 *   This is what makes a plate fast, and a plate whose trenches close
 *   slows back to a drift.
 * - Collision. Continent cannot sink, so the crust carried into a collision
 *   piles up there as mountains, and the mountains push back: high ground
 *   bears outward with a force that goes as its height squared. The plates
 *   keep closing, and the belt keeps rising, until that push matches what
 *   is driving them. Nothing sets how high that is; it is where the forces
 *   balance. There is friction along the join as well, in proportion to
 *   how fast the two are moving past each other.
 *
 * The same balance gives the stress in each collision (the `load` worked
 * out below), which is what `behaviours/subduction.ts` turns into squeeze.
 *
 * The GPU adds the last two up for each plate as it moves the crust. The
 * grip is measured at the speeds the plates had and gives way as they
 * change, which the balance allows for, and each plate moves half way to
 * its answer at a time; that keeps two locked plates from jittering
 * against each other.
 */
export function balanceForces(world: World, census: Census, tuning: ForceTuning) {
  // A cell's area in millions of square km, and its width in thousands of km.
  const cellArea = (world.cellKm * world.cellKm) / 1e6;
  const cellWidth = world.cellKm / 1000;
  for (const { plate, area, continent, crashes, pull, grip, resist } of census.counts) {
    const hold = (area + (CONTINENT_DRAG - 1) * continent) * cellArea;
    if (hold <= 0) continue;
    const pullGain = (PULL_GAIN * tuning.slabPull * PLATE_SIM_MAX_RATE) / hold;
    const gripGain = (GRIP_GAIN * tuning.collisionGrip * PLATE_SIM_MAX_RATE) / hold;
    const resistGain = (RESIST_GAIN * tuning.collisionGrip * PLATE_SIM_MAX_RATE) / hold;
    const stiffness = (GRIP_GAIN * tuning.collisionGrip * crashes * cellWidth) / hold;
    // Stress. A plate held back in a collision is being driven harder than
    // it is moving, and the force it is not using goes into the collision:
    // the mantle's hold on it times the speed it is short by. Spread along
    // the contact, that is the stress that builds mountains. A big plate
    // with a strong slab behind it, pressed on a short front, loads it
    // enormously; a small drifting one barely does.
    const contact = Math.max(crashes * cellWidth, SHORTEST_CONTACT);
    for (let k = 0; k < 3; k++) {
      const short = plate.flow[k] + pull[k] * pullGain - plate.spin[k];
      plate.load[k] = crashes > 0 ? ((short / PLATE_SIM_MAX_RATE) * hold) / contact : 0;
    }
    for (let k = 0; k < 3; k++) {
      // The grip was measured at the spin the plate had; a change of spin
      // changes it by about `stiffness` times as much, the other way.
      const balanced =
        (plate.flow[k] +
          pull[k] * pullGain +
          resist[k] * resistGain +
          grip[k] * gripGain +
          stiffness * plate.spin[k]) /
        (1 + stiffness);
      plate.spin[k] += (balanced - plate.spin[k]) * 0.5;
    }
    // A step assumes no plate outruns this.
    const rate = Math.hypot(...plate.spin);
    if (rate > PLATE_SIM_MAX_RATE) {
      for (let k = 0; k < 3; k++) plate.spin[k] *= PLATE_SIM_MAX_RATE / rate;
    }
  }
}
