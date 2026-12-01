import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, int } from "three/tsl";
import { findArrivals } from "../behaviours/arrivals";
import { dock } from "../behaviours/docking";
import { fillGap } from "../behaviours/spreading";
import { subduct } from "../behaviours/subduction";
import type { World } from "../world";

/**
 * First pass of a step: move the crust.
 *
 * The grid stays fixed in space. Every cell holds one parcel of crust, and a
 * parcel remembers its rest position: where it sits on its plate. Each cell
 * works out which parcel has arrived in it now that the plates have turned,
 * and what follows from that.
 *
 * Reads the settled state (`[0]`), writes the in-between state (`[1]`).
 */
export function createMoveCrust(world: World) {
  return world
    .forEachCell((slot, cell) => {
      const center = hexCenter(cell, int(world.level)).toVar();
      // The plate that owned this cell before the step.
      const home = world.rest.read[0].element(slot).w.toVar();
      const arrival = findArrivals(world, slot, cell, center, home);

      If(arrival.found.greaterThan(0.5), () => {
        If(arrival.under.greaterThan(0.5), () => {
          subduct(world, center, arrival);
        });
        dock(world, center, arrival);
        world.rest.write[1].element(slot).assign(arrival.rest);
        world.crust.write[1].element(slot).assign(arrival.crust);
        world.tag.write[1].element(slot).assign(arrival.tag);
      }).Else(() => {
        fillGap(world, slot, center, home, arrival);
      });
    })
    .setName(`plateSimMove${world.level}`);
}
