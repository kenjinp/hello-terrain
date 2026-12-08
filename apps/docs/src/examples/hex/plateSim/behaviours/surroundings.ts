import { float, If, max, min, pow, select } from "three/tsl";
import type { Node } from "three/webgpu";
import { EROSION_MYR, SEA_LEVEL_CRUST, USUAL_EROSION } from "../constants";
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
const MOST_CARRIED = 0.06;
const MOST_SPREAD = 0.04;
/**
 * The height at which thick crust flows out sideways as readily as the
 * collapse rate says: about 5,500 m, a high plateau. It falls off steeply
 * below that (as the sixth power), so a plateau spreads and an ordinary
 * range of 3 or 4 km keeps its shape.
 */
const FLOWS_FREELY = 0.85;
/** Plates are parting where they close at less than this share of their speed (`systems/faults.ts`). */
const PARTING = -0.25;
/** How readily crust beside a tear is drawn out, in square km per million years, */
const STRETCH_SPREAD = 3000;
/** and the thickness below which it gives no more: about 13 km. */
const TEARS_AT = 0.3;
/** How deep waves stir the sea bed, as a height: about 130 m. */
const WAVE_BASE = 0.016;

export type Surroundings = {
  /** How many neighbours are continent. */
  continents: Node;
  /** How many neighbours a river could reach this parcel across: land, or shelf already filled to the waves. */
  shores: Node;
  /** Continental crust flowing in from thicker crust next door, less what flows out to thinner. */
  spreading: Node;
  /** Bedrock this parcel loses to erosion, and sediment it gains less what it passes on. */
  eroded: Node;
  silting: Node;
  /** Call for each neighbour's records. */
  visit: (theirRest: Node, theirCrust: Node, theirTag: Node, theirFault: Node) => void;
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
 *   beside it. And beside a tear between parting plates it is drawn out
 *   thin: the stretched crust of a rifted margin.
 *
 * All of these are set as distances covered in a time (see `constants.ts`),
 * not as shares per cell, so a range is as wide in km at one level of the
 * grid as at another.
 * - Erosion. Land wears down towards the level its rivers can cut to: sea
 *   level at the coast, rising gently inland (`systems/grade.ts`). The
 *   further above that level it stands the faster it goes, so a range is
 *   cut down quickly and a plain hardly at all. What comes off goes to
 *   the coasts (`rivers.ts`).
 * - Sediment moves on downhill wherever the slope is steeper than it can
 *   rest at. In shallow water that is almost no slope at all, so what
 *   rivers bring to a coast is swept outward into a flat shelf, as wide as
 *   however much has arrived; at the shelf's edge it drops down the
 *   continental slope, which is the slope it rests at in deep water.
 */
export function surveySurroundings(
  world: World,
  parcel: Parcel,
  fault: Node,
  grade: Node,
): Surroundings {
  const { years, erosionRate, shelfDrop } = world.uniforms;
  const continents = float(0).toVar();
  const shores = float(0).toVar();
  const spreading = float(0).toVar();

  const silting = float(0).toVar();
  const mine = parcel.seen;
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
  // Erosion: land loses height above the level its rivers can cut to
  // (`systems/grade.ts`) at a rate that goes with that height (see
  // `EROSION_MYR`). Neither depends on the size of a cell, so it is the same
  // at every level of the grid.
  const eroded = select(
    mineErodes,
    max(mine.sub(grade), 0).mul(min(years.mul(erosion).div(EROSION_MYR), 0.2)),
    float(0),
  ).toVar();
  const carry = min(share.mul(erosion).mul(world.spreads.sediment), MOST_CARRIED).toVar();
  return {
    continents,
    shores,
    spreading,
    eroded,
    silting,
    visit(theirRest, theirCrust, theirTag, theirFault) {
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
      // Stretching: where two plates are parting (`systems/faults.ts`),
      // continental crust near the tear is hot and weak and is drawn out
      // thin towards it, until it is too thin to give any more. Then the
      // gap that opens stays open, as new sea floor.
      const tearing = max(fault, theirFault.x)
        .lessThan(PARTING)
        .and(max(theirCrust.x, parcel.continental).greaterThan(TEARS_AT));
      const stretch = select(tearing, float(STRETCH_SPREAD), float(0));
      const ease = min(
        share.mul(
          creep
            .add(stretch)
            .add(pow(higher.div(FLOWS_FREELY), 6).mul(world.spreads.collapse * FLOWS_FREELY ** 3)),
        ),
        MOST_SPREAD,
      );
      spreading.addAssign(theirCrust.x.sub(parcel.continental).mul(ease));

      const theirs = elevationOf(theirRest, theirCrust, theirTag, theirFault.z).toVar();
      const fall = mine.sub(theirs).toVar();
      // A river reaches the sea across land, and across a shelf it has
      // already filled. A volcanic island has no river to speak of.
      If(
        theirs
          .greaterThan(-WAVE_BASE)
          .and(isContinent(theirCrust).or(theirRest.z.greaterThan(theirTag.w))),
        () => {
          shores.addAssign(1);
        },
      );
      // Sediment: down any slope steeper than it rests at, and never more
      // than a sixth of what is there, so six neighbours cannot overdraw it.
      // Rivers carry it across land on a gentle slope. In water shallower
      // than the waves reach it is swept on until it finds deeper water,
      // which is what keeps a shelf flat and ends it at a sharp edge. Below
      // that it rests on the continental slope.
      const top = max(mine, theirs);
      const rests = select(
        top.greaterThan(0),
        shelfDrop.mul(0.03),
        select(top.greaterThan(-WAVE_BASE), float(world.sweptStep), shelfDrop),
      );
      silting.subAssign(min(max(fall.sub(rests), 0).mul(carry), parcel.sediment.div(6)));
      silting.addAssign(
        min(max(fall.negate().sub(rests), 0).mul(carry), max(theirRest.z, 0).div(6)),
      );
    },
  };
}
