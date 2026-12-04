import { If, float, max, min, select } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  BEDROCK_EROSION,
  COLLAPSE_RATE,
  PLAINS,
  SEA_LEVEL_CRUST,
  SEDIMENT_TRANSPORT,
} from "../constants";
import { elevationOf, isContinent } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/** What a parcel has around it, gathered once and used by several behaviours. */
export type Surroundings = {
  /** How many neighbours are continent, and the sum of their continental crust. */
  continents: Node;
  continentCrust: Node;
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
  const continentCrust = float(0).toVar();
  const spreading = float(0).toVar();
  const eroded = float(0).toVar();
  const silting = float(0).toVar();
  const mine = parcel.elevation().toVar();
  const mineErodes = parcel.continent.greaterThan(0.5).and(mine.greaterThan(0));
  const wear = min(years.mul(erosionRate).mul(BEDROCK_EROSION), 0.1);
  const carry = min(years.mul(erosionRate).mul(SEDIMENT_TRANSPORT), 0.15);
  return {
    continents,
    continentCrust,
    spreading,
    eroded,
    silting,
    visit(theirRest, theirCrust, theirTag) {
      If(isContinent(theirCrust), () => {
        continents.addAssign(1);
        continentCrust.addAssign(theirCrust.x);
      });
      const higher = max(max(theirCrust.x, parcel.continental).sub(SEA_LEVEL_CRUST), 0);
      const ease = min(years.mul(COLLAPSE_RATE).mul(higher).mul(higher).mul(higher), 0.12);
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
