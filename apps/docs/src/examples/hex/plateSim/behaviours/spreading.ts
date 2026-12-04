import { If, float, max, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { packRest, turnBack } from "../crust";
import type { World } from "../world";
import { COUNTER_CRUST_MOVED } from "../constants";
import type { Arrival } from "./arrivals";
import { countCrust } from "./plateForces";

/**
 * Spreading: nothing has arrived in this cell, so something new goes in it.
 *
 * If two plates are in sight they have parted here, and the gap fills with
 * new sea floor: hot, high and of age zero. If only one plate is in sight the
 * hole is a rounding artefact inside that plate, and is patched with the
 * crust next to it.
 *
 * Either way the new parcel joins the plate that last owned the cell, at the
 * rest position that puts it exactly on the cell's centre.
 */
export function fillGap(world: World, slot: Node, center: Node, home: Node, arrival: Arrival) {
  const freshRest = packRest(turnBack(world.plateRotation(max(home, 1)), center), float(0), home);
  world.rest.write[1].element(slot).assign(freshRest);
  world.tag.write[1].element(slot).assign(vec4(0));
  If(arrival.strangers.lessThan(0.5).and(arrival.nearestGap.lessThan(1e8)), () => {
    world.crust.write[1].element(slot).assign(arrival.nearestCrust);
    countCrust(world, max(home, 1), arrival.nearestCrust.x, COUNTER_CRUST_MOVED);
  }).Else(() => {
    // No continental crust, unsqueezed, hot, age zero.
    world.crust.write[1].element(slot).assign(vec4(0, 0, 1, 0));
  });
}
