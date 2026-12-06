import { riftThermalAge } from "../behaviours/riftHeating";
import { materialHeat, materialPlate, materialWord } from "../material";
import { If, atomicMax, ceil, float, max, select, uint, vec4 } from "three/tsl";
import { findArrivals } from "../behaviours/arrivals";
import { dock } from "../behaviours/docking";
import { fillGap } from "../behaviours/spreading";
import { subduct } from "../behaviours/subduction";
import { transportCrust, type MaterialMotion } from "../behaviours/transport";
import { accumulateBoundaryForces } from "../behaviours/boundaryForces";
import {
  CAUSE_UNDER_CONTINENT,
  CAUSE_UNDER_SEA_FLOOR,
  isContinent,
  packDirection,
  settledTag,
  turnBack,
} from "../crust";
import {
  COUNTER_CRUST_MOVED,
  COUNTER_CRUST_SETTLED,
  COUNTER_MAX_CRUST,
  MAX_CRUST_SCALE,
} from "../constants";
import { tagCause, tagFresh } from "../tags";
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
export function createMoveCrust(world: World, motion?: MaterialMotion) {
  return world
    .forEachCell((slot, cell) => {
      const center = world.geometry.center(cell).toVar();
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
      const arrival = findArrivals(world, slot, cell, center, home, motion);

      const adopted = float(0).toVar();
      If(arrival.found.greaterThan(0.5), () => {
        If(arrival.under.greaterThan(0.5), () => {
          subduct(world, center, arrival, motion);
        });
        adopted.assign(dock(world, center, arrival, motion));
        world.rest.write[1].element(slot).assign(arrival.rest);
        world.crust.write[1].element(slot).assign(arrival.crust);
        world.tag.write[1].element(slot).assign(arrival.tag);
      }).Else(() => {
        fillGap(world, slot, center, home, arrival, motion);
      });
      const rest = world.rest.write[1].element(slot);
      const crust = world.crust.write[1].element(slot);
      const tag = world.tag.write[1].element(slot);
      const cause = tagCause(tag.x);
      const sinking = tagFresh(tag.x).and(
        cause.equal(CAUSE_UNDER_CONTINENT).or(cause.equal(CAUSE_UNDER_SEA_FLOOR)),
      );
      const transported = transportCrust(
        world,
        slot,
        cell,
        center,
        rest.w,
        sinking,
        world.gpuTime && !motion ? (edge) => accumulateBoundaryForces(world, edge) : undefined,
        motion,
      );
      const rock = transported.rock;
      if (world.provenance && transported.provenance)
        world.provenance.element(1, slot).assign(vec4(transported.provenance, 0));
      const previous = world.crust.read[0].element(slot).toVar();
      const ownContinent = isContinent(previous).and(materialPlate(previous.z).equal(home)).toVar();
      // Ownership may select another representative at a mixed edge. Keep
      // the existing continent with its original plate unless docking has
      // explicitly transferred it to the receiving plate.
      const origin = select(
        adopted.greaterThan(0.5),
        rest.w,
        select(ownContinent, home, materialPlate(transported.continentalCrust.z)),
      ).toVar();
      // A cell filled by arriving continental material must travel with
      // that material's plate. Letting it keep the ocean plate's identity
      // invents a second continent at the trench and locks the boundary.
      If(isContinent(rock).and(origin.greaterThan(0)).and(origin.notEqual(rest.w)), () => {
        rest.w.assign(origin);
        rest.xy.assign(packDirection(turnBack(world.plateRotation(rest.w), center)));
        crust.assign(transported.continentalCrust);
        tag.assign(settledTag(transported.continentalTag));
      });
      crust.z.assign(materialWord(origin, materialHeat(crust.z)));
      crust.w.assign(
        riftThermalAge(isContinent(previous).or(isContinent(crust)), rock.x, crust.w, tag),
      );
      crust.x.assign(rock.x);
      rest.z.assign(rock.y);
      tag.w.assign(rock.z);
      atomicMax(
        world.counters.node.element(uint(COUNTER_MAX_CRUST)),
        uint(ceil(max(rock.x, 0).mul(MAX_CRUST_SCALE))),
      );
      countCrust(world, rest.w, rockOf(crust, rest), COUNTER_CRUST_MOVED);
    })
    .setName(`plateSimMove${world.level}`);
}
