import { If, cross, dot, float, length, max, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { packRest, turnBack } from "../crust";
import type { World } from "../world";
import { type Arrival, facingFrom } from "./arrivals";
import type { MaterialMotion } from "./transport";

/** A gap counts as opening when the plates part at more than this share of their speed past each other. */
const OPENING_SHARE = 0.3;
/** Squeeze (0 to 1) on a parcel in sight above which a gap cannot be an opening. */
const PRESSED = 0.1;

/**
 * Spreading: nothing has arrived in this cell, so something new goes in it.
 *
 * If another plate is in sight and moving away, the two have parted here
 * and the gap fills with new sea floor: hot, high and of age zero.
 *
 * Otherwise nothing has opened. Either the crust here is under squeeze,
 * or only one plate is in sight, or the other is sliding past rather than leaving, as along a transform fault.
 * A plate boundary drawn on cells is a staircase, and each step of it opens
 * and closes a little as the plates slide; that is the grid, not the
 * planet, so the hole is patched with the crust next to it.
 *
 * Either way the new parcel joins the plate that last owned the cell, at the
 * rest position that puts it exactly on the cell's centre.
 */
export function fillGap(
  world: World,
  slot: Node,
  center: Node,
  home: Node,
  arrival: Arrival,
  motion?: MaterialMotion,
) {
  const freshRest = packRest(turnBack(world.plateRotation(max(home, 1)), center), float(0), home);
  world.rest.write[1].element(slot).assign(freshRest);
  world.tag.write[1].element(slot).assign(vec4(0));
  // How the other plate moves against this one here, and how much of that is straight away.
  const past = (
    motion
      ? motion
          .velocity(max(arrival.strangerPlate, 1), center)
          .sub(motion.velocity(max(home, 1), center))
      : cross(world.plateSpin(arrival.strangerPlate).sub(world.plateSpin(max(home, 1))), center)
  ).toVar();
  // The boundary faces from this plate's parcels towards the other's.
  const facing = facingFrom(arrival.seen, center, arrival.strangerPlate, max(home, 1)).toVar();
  const away = dot(past, facing).div(max(length(past).mul(length(facing)), 1e-12));
  // Crust that is being pressed together is not coming apart: a hole
  // among squeezed parcels is the ragged front of a trench or a collision.
  const parting = arrival.strangers
    .greaterThan(0.5)
    .and(away.greaterThan(OPENING_SHARE))
    .and(arrival.pressed.lessThan(PRESSED));
  If(parting.not().and(arrival.nearestGap.lessThan(1e8)), () => {
    world.crust.write[1].element(slot).assign(arrival.nearestCrust);
  }).Else(() => {
    // No continental crust, unsqueezed, hot, age zero.
    world.crust.write[1].element(slot).assign(vec4(0, 0, 1, 0));
  });
}
