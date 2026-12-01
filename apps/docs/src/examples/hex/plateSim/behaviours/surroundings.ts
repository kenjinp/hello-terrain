import { If, float, max, min } from "three/tsl";
import type { Node } from "three/webgpu";
import { SHELF_TOP } from "../constants";
import { CONTINENT, kindOf } from "../crust";

/** What a parcel has around it, gathered once and used by several behaviours. */
export type Surroundings = {
  /** Sum of the elevations of neighbouring land, and how many there are. */
  landHeight: Node;
  landCount: Node;
  /** How many neighbours are continent (not counting islands). */
  continents: Node;
  /** Highest neighbour, with land counted as no higher than a shelf's top. */
  highest: Node;
  /** Call for each neighbour's crust. */
  visit: (theirCrust: Node) => void;
};

/** Surroundings: take stock of the crust on each side. */
export function surveySurroundings(): Surroundings {
  const landHeight = float(0).toVar();
  const landCount = float(0).toVar();
  const continents = float(0).toVar();
  const highest = float(-10).toVar();
  return {
    landHeight,
    landCount,
    continents,
    highest,
    visit(theirCrust) {
      highest.assign(max(highest, min(theirCrust.x, SHELF_TOP)));
      const theirKind = kindOf(theirCrust.y).toVar();
      If(theirKind.equal(CONTINENT), () => {
        continents.addAssign(1);
      });
      If(theirKind.greaterThan(0.5), () => {
        landHeight.addAssign(theirCrust.x);
        landCount.addAssign(1);
      });
    },
  };
}
