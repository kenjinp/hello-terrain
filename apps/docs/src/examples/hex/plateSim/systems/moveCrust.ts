import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, floor, int } from "three/tsl";
import { findArrivals } from "../behaviours/arrivals";
import { dock } from "../behaviours/docking";
import { fillGap } from "../behaviours/spreading";
import { subduct } from "../behaviours/subduction";
import { transportCrust } from "../behaviours/transport";
import {
  CAUSE_UNDER_CONTINENT,
  CAUSE_UNDER_SEA_FLOOR,
  isContinent,
  packDirection,
  settledTag,
  turnBack,
} from "../crust";
import { COUNTER_CRUST_MOVED, COUNTER_CRUST_SETTLED } from "../constants";
import type { World } from "../world";
import { countCrust, rockOf } from "../behaviours/plateForces";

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
      }).Else(() => {
        fillGap(world, slot, center, home, arrival);
      });
      const rest = world.rest.write[1].element(slot);
      const crust = world.crust.write[1].element(slot);
      const tag = world.tag.write[1].element(slot);
      const cause = floor(tag.x);
      const sinking = tag.x
        .fract()
        .greaterThan(0.25)
        .and(cause.equal(CAUSE_UNDER_CONTINENT).or(cause.equal(CAUSE_UNDER_SEA_FLOOR)));
      const transported = transportCrust(world, slot, cell, center, rest.w, sinking);
      const rock = transported.rock;
      // A cell filled by arriving continental material must travel with
      // that material's plate. Letting it keep the ocean plate's identity
      // invents a second continent at the trench and locks the boundary.
      If(
        isContinent(world.crust.read[0].element(slot))
          .not()
          .and(isContinent(rock))
          .and(transported.continentalRest.w.notEqual(rest.w)),
        () => {
          rest.w.assign(transported.continentalRest.w);
          rest.xy.assign(packDirection(turnBack(world.plateRotation(rest.w), center)));
          crust.assign(transported.continentalCrust);
          tag.assign(settledTag(transported.continentalTag));
        },
      );
      crust.x.assign(rock.x);
      rest.z.assign(rock.y);
      tag.w.assign(rock.z);
      countCrust(world, rest.w, rockOf(crust, rest), COUNTER_CRUST_MOVED);
    })
    .setName(`plateSimMove${world.level}`);
}
