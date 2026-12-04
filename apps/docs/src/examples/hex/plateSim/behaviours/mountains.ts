import { If, float, floor, max, min, pow, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLAINS, SEA_LEVEL_CRUST, SUPPORTED_HEIGHT, VOLCANIC_FIELD_HEIGHT } from "../constants";
import { CAUSE_UNDER_CONTINENT, one } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { erupt } from "./volcanism";

/**
 * Mountains: what happens to continental crust.
 *
 * A continent's height is its thickness (see `crust.ts`), so every rule
 * here moves crust about, and the heights follow.
 *
 * - Collision. The crust carried into a collision is added to the cells at
 *   the join (`subduction.ts`); here it spreads. Thick crust flows towards
 *   thinner under its own weight, much faster the higher it stands, so the
 *   pile becomes a belt and then a broad, level plateau, while low ground
 *   stays put. How high the belt gets is not set anywhere: it rises until
 *   it pushes back on the plates as hard as they are driven (`forces.ts`).
 * - Over a sinking slab. No continent arrives there, so crust is added
 *   until the range reaches the height its squeeze can hold up: narrow, and
 *   next to the trench.
 * - Volcanoes. Where a hotspot breaks through, and inland of a trench where
 *   sea floor is sinking under the continent, volcanic rock piles up in
 *   patches and wears away again once it is no longer fed (`volcanism.ts`).
 * - Slumping. All crust sags a little towards the continent beside it.
 *
 * Erosion is not here: what a parcel loses to its neighbours, and gains
 * from them, is worked out in `surroundings.ts` and applied to every parcel
 * alike.
 */
export function shapeContinent(
  world: World,
  parcel: Parcel,
  around: Surroundings,
  plume: Node,
  uplift: Node,
  grain: Node,
) {
  const { years, mountainRate, arcRate, hotspotRate, erosionRate } = world.uniforms;
  const { continental, squeeze, heat } = parcel;
  const before = continental.toVar();
  const height = () => continental.sub(SEA_LEVEL_CRUST);
  const overSlab = one(floor(parcel.tag.x).equal(CAUSE_UNDER_CONTINENT));
  const supported = min(
    float(PLAINS).add(pow(squeeze, 1.5).mul(SUPPORTED_HEIGHT).mul(uplift)),
    1,
  );
  continental.addAssign(
    max(supported.sub(height()), 0).mul(min(years.mul(mountainRate), 1)).mul(overSlab),
  );
  // Folds run through spreading crust where it is being squeezed.
  continental.addAssign(
    around.spreading.mul(float(1).add(uplift.sub(1).mul(squeeze).mul(0.5))),
  );
  const arc = overSlab.mul(squeeze).mul(arcRate).mul(smoothstep(0.05, 0.4, grain)).mul(0.5);
  erupt(
    world,
    parcel,
    plume.mul(hotspotRate).mul(0.4).add(arc),
    VOLCANIC_FIELD_HEIGHT,
    erosionRate.mul(3),
  );
  If(around.continents.greaterThan(0), () => {
    continental.addAssign(
      around.continentCrust
        .div(around.continents)
        .sub(continental)
        .mul(min(years.mul(0.006), 0.5)),
    );
  });
  // Rock being built is warm.
  const rise = max(continental.sub(before), 0);
  heat.assign(min(heat.add(rise.mul(1.5)), max(heat, 0.5)));
}
