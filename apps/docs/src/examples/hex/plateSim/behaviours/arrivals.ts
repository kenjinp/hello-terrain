import { If, dot, float, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  elevationOf,
  isContinent,
  one,
  plateRank,
  restPosition,
  settledTag,
  turn,
} from "../crust";
import type { World } from "../world";

/** A parcel in or beside the cell: where it is now, whose it is, whether it is land. */
export type Seen = { at: Node; plate: Node; land: Node };

/** What a cell found when it looked for the crust that has arrived in it. */
export type Arrival = {
  /** 1 if some parcel is within reach of the cell's centre. */
  found: Node;
  /** The parcel that stays: its rest record, crust, tag and present position. */
  rest: Node;
  crust: Node;
  tag: Node;
  at: Node;
  /** 1 if it stands above sea level. */
  land: Node;
  /** 1 if a parcel of another plate was also within reach, and lost. */
  under: Node;
  underCrust: Node;
  underPlate: Node;
  underLand: Node;
  /** The sediment and volcanic rock on the parcel that lost. */
  underSediment: Node;
  underVolcanic: Node;
  /** 1 if any parcel in sight belongs to a plate other than the cell's last owner. */
  strangers: Node;
  /** The nearest parcel of all, within reach or not. */
  nearestGap: Node;
  nearestCrust: Node;
  /** Every parcel looked at, for working out which way a boundary faces. */
  seen: Seen[];
};

/**
 * Arrivals: which crust is in this cell now?
 *
 * The cell looks at the parcel it held and the ones its neighbours held,
 * turns each one's rest position by its plate's rotation to find where it is
 * now, and keeps the nearest one within reach. If parcels of two plates are
 * within reach the plates overlap here: the more buoyant stays on top and the
 * other is recorded as going under. Where both are continent neither can go
 * under: the plate that already held the cell keeps it, so one continent
 * never cuts into another.
 */
export function findArrivals(
  world: World,
  slot: Node,
  cell: Node,
  center: Node,
  home: Node,
): Arrival {
  const found = float(0).toVar();
  const bestRest = vec4(0).toVar();
  const bestCrust = vec4(0).toVar();
  const bestTag = vec4(0).toVar();
  const bestAt = vec3(0).toVar();
  const bestGap = float(1e9).toVar();
  const bestLift = float(0).toVar();
  const bestLand = float(0).toVar();
  const under = float(0).toVar();
  const underLand = float(0).toVar();
  const underSediment = float(0).toVar();
  const underVolcanic = float(0).toVar();
  const bestSediment = float(0).toVar();
  const bestVolcanic = float(0).toVar();
  const underCrust = vec4(0).toVar();
  const underPlate = float(0).toVar();
  const strangers = float(0).toVar();
  const nearestGap = float(1e9).toVar();
  const nearestCrust = vec4(0).toVar();
  const seen: Seen[] = [];

  const consider = (theirSlot: Node) => {
    const rest = world.rest.read[0].element(theirSlot).toVar();
    const seenAt = vec3(0).toVar();
    const seenPlate = float(0).toVar();
    const seenLand = float(0).toVar();
    seen.push({ at: seenAt, plate: seenPlate, land: seenLand });
    If(rest.w.greaterThan(0.5), () => {
      const crust = world.crust.read[0].element(theirSlot).toVar();
      const tag = world.tag.read[0].element(theirSlot).toVar();
      const at = turn(world.plateRotation(rest.w), restPosition(rest)).toVar();
      const land = one(elevationOf(rest, crust, tag).greaterThan(0)).toVar();
      seenAt.assign(at);
      seenPlate.assign(rest.w);
      seenLand.assign(land);
      const offset = at.sub(center).toVar();
      const gap = dot(offset, offset).toVar();
      If(rest.w.notEqual(home), () => {
        strangers.assign(1);
      });
      If(gap.lessThan(nearestGap), () => {
        nearestGap.assign(gap);
        nearestCrust.assign(crust);
      });
      If(gap.lessThan(world.reach * world.reach), () => {
        // What stays: continent always rides over sea floor. Continent
        // cannot ride over continent, so where two meet the one already
        // holding the cell keeps it, and the boundary stays where it is
        // while the incoming crust piles up against it. Otherwise, between
        // two plates of the same kind, the plate with the higher rank.
        const continent = isContinent(crust);
        const lift = one(continent)
          .mul(8192)
          .add(one(continent.and(rest.w.equal(home))).mul(4096))
          .add(plateRank(rest.w))
          .toVar();
        const take = () => {
          found.assign(1);
          bestRest.assign(rest);
          bestCrust.assign(crust);
          bestTag.assign(settledTag(tag));
          bestAt.assign(at);
          bestGap.assign(gap);
          bestLift.assign(lift);
          bestLand.assign(land);
          bestSediment.assign(rest.z);
          bestVolcanic.assign(tag.w);
        };
        const sink = (
          crustDown: Node,
          plateDown: Node,
          landDown: Node,
          sedimentDown: Node,
          volcanicDown: Node,
        ) => {
          under.assign(1);
          underCrust.assign(crustDown);
          underPlate.assign(plateDown);
          underLand.assign(landDown);
          underSediment.assign(sedimentDown);
          underVolcanic.assign(volcanicDown);
        };
        If(found.lessThan(0.5), take)
          .ElseIf(rest.w.equal(bestRest.w), () => {
            // Same plate: simply the nearer parcel.
            If(gap.lessThan(bestGap), take);
          })
          .ElseIf(lift.greaterThan(bestLift), () => {
            sink(bestCrust, bestRest.w, bestLand, bestSediment, bestVolcanic);
            take();
          })
          .Else(() => {
            sink(crust, rest.w, land, rest.z, tag.w);
          });
      });
    });
  };

  consider(slot);
  world.forEachNeighbour(cell, consider);

  return {
    found,
    rest: bestRest,
    crust: bestCrust,
    tag: bestTag,
    at: bestAt,
    land: bestLand,
    under,
    underCrust,
    underPlate,
    underLand,
    underSediment,
    underVolcanic,
    strangers,
    nearestGap,
    nearestCrust,
    seen,
  };
}

/**
 * Which way a boundary faces at a cell: from the parcels of one plate
 * towards the parcels of another. Not normalised.
 */
export function facingFrom(seen: Seen[], center: Node, toPlate: Node, fromPlate: Node): Node {
  const facing = vec3(0).toVar();
  for (const parcel of seen) {
    const side = one(parcel.plate.equal(toPlate)).sub(
      one(parcel.plate.equal(toPlate).not().and(parcel.plate.equal(fromPlate))),
    );
    facing.addAssign(parcel.at.sub(center).mul(side));
  }
  return facing;
}
