import { If, float, max, min } from "three/tsl";
import type { Node } from "three/webgpu";
import { COLLAPSE_RATE, SHELF_TOP } from "../constants";
import { CONTINENT, kindOf } from "../crust";
import type { World } from "../world";

/** What a parcel has around it, gathered once and used by several behaviours. */
export type Surroundings = {
  /** Sum of the elevations of neighbouring land, and how many there are. */
  landHeight: Node;
  landCount: Node;
  /** How many neighbours are continent (not counting islands). */
  continents: Node;
  /** Highest neighbour, with land counted as no higher than a shelf's top. */
  highest: Node;
  /** Height flowing in from higher land next door, less what flows out to lower (see `mountains.ts`). */
  spreading: Node;
  /** Call for each neighbour's crust. */
  visit: (theirCrust: Node) => void;
};

/** Surroundings: take stock of the crust on each side. */
export function surveySurroundings(world: World, elevation: Node): Surroundings {
  const { years } = world.uniforms;
  const spreading = float(0).toVar();
  const landHeight = float(0).toVar();
  const landCount = float(0).toVar();
  const continents = float(0).toVar();
  const highest = float(-10).toVar();
  return {
    landHeight,
    landCount,
    continents,
    highest,
    spreading,
    visit(theirCrust) {
      highest.assign(max(highest, min(theirCrust.x, SHELF_TOP)));
      const theirKind = kindOf(theirCrust.y).toVar();
      If(theirKind.equal(CONTINENT), () => {
        continents.addAssign(1);
      });
      If(theirKind.greaterThan(0.5), () => {
        landHeight.addAssign(theirCrust.x);
        landCount.addAssign(1);
        // Thick crust spreads towards thinner: the same amount leaves one
        // cell as enters the other, and it goes as the cube of the higher.
        const higher = max(max(theirCrust.x, elevation), 0);
        const ease = min(years.mul(COLLAPSE_RATE).mul(higher).mul(higher).mul(higher), 0.12);
        spreading.addAssign(theirCrust.x.sub(elevation).mul(ease));
      });
    },
  };
}
