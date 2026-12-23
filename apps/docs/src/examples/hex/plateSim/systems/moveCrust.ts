import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, int } from "three/tsl";
import { findArrivals } from "../behaviours/arrivals";
import { dock } from "../behaviours/docking";
import { fillGap } from "../behaviours/spreading";
import { subduct } from "../behaviours/subduction";
import {
  COUNTER_CRUST_MOVED,
  COUNTER_CRUST_SETTLED,
  COUNTER_SEA_SEDIMENT_MOVED,
  COUNTER_SEA_SEDIMENT_SETTLED,
} from "../constants";
import type { World } from "../world";
import { countCrust, countSeaSediment, rockOf } from "../behaviours/plateForces";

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
      // For the ledger: the continental crust and sediment here before anything moves.
      If(home.greaterThan(0.5), () => {
        countCrust(
          world,
          home,
          rockOf(world.crust.read[0].element(slot), world.rest.read[0].element(slot)),
          COUNTER_CRUST_SETTLED,
        );
        countSeaSediment(
          world,
          home,
          world.crust.read[0].element(slot),
          world.rest.read[0].element(slot),
          COUNTER_SEA_SEDIMENT_SETTLED,
        );
      });
      const arrival = findArrivals(world, slot, cell, center, home);

      If(arrival.found.greaterThan(0.5), () => {
        If(arrival.under.greaterThan(0.5), () => {
          subduct(world, center, arrival);
        });
        dock(world, center, arrival);
        world.rest.write[1].element(slot).assign(arrival.rest);
        world.crust.write[1].element(slot).assign(arrival.crust);
        world.tag.write[1].element(slot).assign(arrival.tag);
        countCrust(world, arrival.rest.w, rockOf(arrival.crust, arrival.rest), COUNTER_CRUST_MOVED);
        countSeaSediment(
          world,
          arrival.rest.w,
          arrival.crust,
          arrival.rest,
          COUNTER_SEA_SEDIMENT_MOVED,
        );
      }).Else(() => {
        fillGap(world, slot, center, home, arrival);
      });
    })
    .setName(`plateSimMove${world.level}`);
}
