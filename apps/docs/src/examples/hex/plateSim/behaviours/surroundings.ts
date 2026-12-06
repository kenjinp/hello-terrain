import { materialPlate } from "../material";
import { If, float, max, min, select, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { SEA_LEVEL_CRUST, USUAL_EROSION } from "../constants";
import { elevationOf, isContinent } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";

export type Surroundings = {
  /** How many neighbours are continent. */
  continents: Node;
  /** Continental crust flowing in from thicker crust next door, less what flows out to thinner. */
  spreading: Node;
  /** Bedrock this parcel loses to erosion, and sediment it gains less what it passes on. */
  eroded: Node;
  silting: Node;
  provenance?: Node;
  /** Call for each neighbour's records. */
  visit: (theirRest: Node, theirCrust: Node, theirTag: Node, theirProvenance?: Node) => void;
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
 * Rivers handle erosion and transport across land on the CPU. Here only
 * underwater sediment relaxes down slopes steeper than its resting slope.
 * The shared edge calculation preserves what either side gives or takes.
 */
export function surveySurroundings(world: World, parcel: Parcel): Surroundings {
  const { erosionRate, shelfDrop } = world.uniforms;
  const { exchangeYears } = world;
  const continents = float(0).toVar();
  const spreading = float(0).toVar();
  const eroded = float(0).toVar();
  const silting = float(0).toVar();
  const provenance = parcel.provenance ? vec3(0).toVar() : undefined;
  const incomingOrigin = float(0).toVar();
  const mine = parcel.elevation().toVar();
  // Shares of a difference that pass between two neighbours this step. All
  // are rates per km turned into rates per cell. The measured stability
  // bound sets exchangeYears so all six neighbours together remain stable.
  // These are worked out here, once, and not where they are first used. An
  // expression first used inside a branch is only worked out if that branch
  // is taken, and a neighbour that takes another branch then reads nothing:
  // that once made a parcel give to all six neighbours and receive from one.
  const share = exchangeYears.mul(world.sharePerSpread).toVar();
  const erosion = erosionRate.div(USUAL_EROSION).toVar();
  const carry = share.mul(erosion).mul(world.spreads.sediment).toVar();
  return {
    continents,
    spreading,
    eroded,
    silting,
    provenance,
    visit(theirRest, theirCrust, theirTag, theirProvenance) {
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
      const ease = share.mul(creep.add(higher.mul(higher).mul(higher).mul(world.spreads.collapse)));
      const transfer = theirCrust.x.sub(parcel.continental).mul(ease).toVar();
      spreading.addAssign(transfer);
      if (provenance && parcel.provenance && theirProvenance) {
        const donor = select(
          transfer.greaterThan(0),
          theirProvenance.x.div(max(theirCrust.x, 1e-20)),
          parcel.provenance.x.div(max(parcel.continental, 1e-20)),
        ).clamp(0, 1);
        provenance.x.addAssign(transfer.mul(donor));
      }
      If(transfer.greaterThan(incomingOrigin).and(parcel.continental.lessThanEqual(0)), () => {
        incomingOrigin.assign(transfer);
        parcel.origin.assign(materialPlate(theirCrust.z));
      });

      const theirs = elevationOf(theirRest, theirCrust, theirTag).toVar();
      const fall = mine.sub(theirs).toVar();
      // Marine sediment relaxes between submerged neighbours. Rivers
      // deliver land sediment directly to their outlets at sea level.
      If(mine.lessThanEqual(0).and(theirs.lessThanEqual(0)), () => {
        const sent = min(max(fall.sub(shelfDrop), 0).mul(carry), parcel.sediment.div(6)).toVar();
        const received = min(
          max(fall.negate().sub(shelfDrop), 0).mul(carry),
          max(theirRest.z, 0).div(6),
        ).toVar();
        silting.subAssign(sent);
        silting.addAssign(received);
        if (provenance && parcel.provenance && theirProvenance) {
          provenance.y.subAssign(
            sent.mul(parcel.provenance.y.div(max(parcel.sediment, 1e-20)).clamp(0, 1)),
          );
          provenance.y.addAssign(
            received.mul(theirProvenance.y.div(max(theirRest.z, 1e-20)).clamp(0, 1)),
          );
        }
      });
    },
  };
}
