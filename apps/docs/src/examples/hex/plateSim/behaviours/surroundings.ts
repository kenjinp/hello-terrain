import { If, float, max, min, select } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLAINS, SEA_LEVEL_CRUST, USUAL_EROSION } from "../constants";
import { elevationOf, isContinent } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/** What a parcel has around it, gathered once and used by several behaviours. */
/**
 * The most of a difference in height that each kind of exchange may pass to
 * one neighbour in a step. A parcel has six neighbours and all three kinds
 * move its surface, so together they must stay under a sixth: past that a
 * peak can give away more than it stands above its neighbours, the surface
 * overshoots and rings, and the clamps at zero turn the ringing into rock
 * from nowhere. Where a rate asks for more than this (fine grids, long
 * steps) it is slowed to it.
 */
const MOST_WORN = 0.05;
const MOST_CARRIED = 0.06;
const MOST_SPREAD = 0.04;

export type Surroundings = {
  /** How many neighbours are continent. */
  continents: Node;
  /** Continental crust flowing in from thicker crust next door, less what flows out to thinner. */
  spreading: Node;
  /** Bedrock this parcel loses to erosion, and sediment it gains less what it passes on. */
  eroded: Node;
  silting: Node;
  /** Call for each neighbour's records. */
  visit: (theirRest: Node, theirCrust: Node, theirTag: Node) => void;
};

/**
 * Surroundings: take stock of the crust on each side, and work out what
 * passes between this parcel and each neighbour.
 *
 * Everything that passes is worked out from the two parcels' own state in a
 * way that reads the same from either side, so what one loses the other
 * gains and nothing is made or lost:
 *
 * - Spreading. Thick continental crust flows towards thinner, as the cube
 *   of how far the thicker stands above sea level. Out to sea as well as
 *   inland: a high range on a coast spills crust onto the floor beside it.
 *   All continental crust also creeps, very slowly, towards the continent
 *   beside it.
 *
 * All of these are set as distances covered in a time (see `constants.ts`),
 * not as shares per cell, so a range is as wide in km at one level of the
 * grid as at another.
 * - Erosion. Uplands wear down in proportion to how steeply they fall to
 *   the neighbour, counting the fall only as far as the level of the
 *   plains: lowlands and coasts do not wear away, and flat ground does not
 *   erode however high. What comes off is laid on that neighbour as
 *   sediment.
 * - Sediment moves on downhill wherever the slope is steeper than it can
 *   rest at, under water as well as on land. That is what carries rock off
 *   the mountains to the coast and builds it out into a shelf, whose slope
 *   is the resting slope and whose width is however much has arrived.
 */
export function surveySurroundings(world: World, parcel: Parcel): Surroundings {
  const { years, erosionRate, shelfDrop } = world.uniforms;
  const continents = float(0).toVar();
  const spreading = float(0).toVar();
  const eroded = float(0).toVar();
  const silting = float(0).toVar();
  const mine = parcel.elevation().toVar();
  const mineErodes = parcel.continent.greaterThan(0.5).and(mine.greaterThan(0)).toVar();
  // Shares of a difference that pass between two neighbours this step. All
  // are rates per km turned into rates per cell, and capped so that six
  // neighbours together never move more than there is.
  // These are worked out here, once, and not where they are first used. An
  // expression first used inside a branch is only worked out if that branch
  // is taken, and a neighbour that takes another branch then reads nothing:
  // that once made a parcel give to all six neighbours and receive from one.
  const share = years.mul(world.sharePerSpread).toVar();
  const erosion = erosionRate.div(USUAL_EROSION).toVar();
  const wear = min(share.mul(erosion).mul(world.spreads.erosion), MOST_WORN).toVar();
  const carry = min(share.mul(erosion).mul(world.spreads.sediment), MOST_CARRIED).toVar();
  return {
    continents,
    spreading,
    eroded,
    silting,
    visit(theirRest, theirCrust, theirTag) {
      If(isContinent(theirCrust), () => {
        continents.addAssign(1);
      });
      const higher = max(max(theirCrust.x, parcel.continental).sub(SEA_LEVEL_CRUST), 0);
      // Creep only within a continent, or coasts would leak into the sea.
      const creep = select(
        isContinent(theirCrust).and(parcel.continent.greaterThan(0.5)),
        float(world.spreads.creep),
        float(0),
      );
      const ease = min(
        share.mul(creep.add(higher.mul(higher).mul(higher).mul(world.spreads.collapse))),
        MOST_SPREAD,
      );
      spreading.addAssign(theirCrust.x.sub(parcel.continental).mul(ease));

      const theirs = elevationOf(theirRest, theirCrust, theirTag).toVar();
      const fall = mine.sub(theirs).toVar();
      // Bedrock: off whichever of the two is higher. Rivers cut uplands
      // down towards the level of the plains and no further, so a fall is
      // only counted above that: lowlands and coasts do not wear away.
      const cut = max(mine, PLAINS).sub(max(theirs, PLAINS)).toVar();
      If(cut.greaterThan(0).and(mineErodes), () => {
        eroded.addAssign(cut.mul(wear));
      });
      If(cut.lessThan(0).and(isContinent(theirCrust)), () => {
        silting.addAssign(cut.negate().mul(wear));
      });
      // Sediment: down any slope steeper than it rests at, and never more
      // than a sixth of what is there, so six neighbours cannot overdraw it.
      // Rivers carry it across land on a tenth of the slope it holds under
      // water.
      const rests = select(max(mine, theirs).greaterThan(0), shelfDrop.mul(0.1), shelfDrop);
      silting.subAssign(min(max(fall.sub(rests), 0).mul(carry), parcel.sediment.div(6)));
      silting.addAssign(
        min(max(fall.negate().sub(rests), 0).mul(carry), max(theirRest.z, 0).div(6)),
      );
    },
  };
}
