import { materialHeat, materialWord } from "../material";
import {
  If,
  atomicAdd,
  clamp,
  cross,
  dot,
  float,
  length,
  max,
  select,
  uint,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_MAX_RATE } from "../constants";
import { CAUSE_COLLISION, packPush, packRest, plateRank, turnBack } from "../crust";
import { boundaryTag } from "../tags";
import type { World } from "../world";
import { type Arrival, facingFrom } from "./arrivals";
import type { MaterialMotion } from "./transport";

/**
 * Docking: land that runs into a bigger body of land on another plate does
 * not plough through it. It sticks, and from then on belongs to that plate.
 *
 * This is how islands and slivers of continent end up plastered along a
 * continent's edge instead of cutting a channel through it. Which body is
 * bigger is judged locally, by counting each plate's land parcels in sight.
 */
export function dock(world: World, center: Node, arrival: Arrival, motion?: MaterialMotion) {
  const adopted = float(0).toVar();
  If(arrival.land.greaterThan(0.5), () => {
    const myPlate = arrival.rest.w;
    const otherPlate = float(0).toVar();
    for (const parcel of arrival.seen) {
      If(parcel.land.greaterThan(0.5).and(parcel.plate.notEqual(myPlate)), () => {
        otherPlate.assign(parcel.plate);
      });
    }
    If(otherPlate.greaterThan(0.5), () => {
      const mine = float(0).toVar();
      const theirs = float(0).toVar();
      for (const parcel of arrival.seen) {
        mine.addAssign(select(parcel.plate.equal(myPlate), parcel.land, float(0)));
        theirs.addAssign(select(parcel.plate.equal(otherPlate), parcel.land, float(0)));
      }
      // From their parcels towards mine.
      const facing = facingFrom(arrival.seen, center, myPlate, otherPlate);
      const closing = dot(
        motion
          ? motion.velocity(otherPlate, center).sub(motion.velocity(myPlate, center))
          : cross(world.plateSpin(otherPlate).sub(world.plateSpin(myPlate)), center),
        facing.div(max(length(facing), 1e-6)),
      )
        .div(PLATE_SIM_MAX_RATE)
        .toVar();
      const outnumbered = theirs
        .greaterThan(mine)
        .or(theirs.equal(mine).and(plateRank(otherPlate).greaterThan(plateRank(myPlate))));
      // Land riding over the other plate stays where it is: it is the other
      // plate's land that is being carried in underneath, and that is
      // scraped off onto this one (see `subduction.ts`), not the reverse.
      const ridingOver = arrival.under.greaterThan(0.5).and(arrival.underPlate.equal(otherPlate));
      If(
        closing
          .greaterThan(0.05)
          .and(theirs.greaterThan(1.5))
          .and(outnumbered)
          .and(ridingOver.not()),
        () => {
          adopted.assign(1);
          const otherRotation = world.plateRotation(otherPlate);
          // A real landmass arriving counts as a collision front (see
          // `systems/plateReactions.ts`); an island or a sliver does not.
          If(mine.greaterThan(2.5), () => {
            atomicAdd(world.counters.node.element(world.counterRow(myPlate)), uint(1));
            atomicAdd(world.counters.node.element(world.counterRow(otherPlate)), uint(1));
          });
          // Same place, new plate: the rest position is worked out afresh.
          arrival.rest.assign(
            packRest(turnBack(otherRotation, arrival.at), arrival.rest.z, otherPlate),
          );
          arrival.crust.z.assign(materialWord(otherPlate, materialHeat(arrival.crust.z)));
          // The join is squeezed like any other collision.
          arrival.crust.y.assign(max(arrival.crust.y, clamp(closing, 0, 1)));
          arrival.tag.assign(
            vec4(
              boundaryTag(float(CAUSE_COLLISION), float(1), float(0), float(0)),
              packPush(turnBack(otherRotation, facing.div(max(length(facing), 1e-6)))),
              arrival.tag.w,
            ),
          );
        },
      );
    });
  });
  return adopted;
}
