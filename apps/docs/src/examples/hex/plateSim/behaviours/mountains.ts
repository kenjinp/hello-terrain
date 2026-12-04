import { If, float, floor, max, min, pow, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLAINS, SUPPORTED_HEIGHT, VOLCANIC_FIELD_HEIGHT } from "../constants";
import { CAUSE_UNDER_CONTINENT, one } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { erupt } from "./volcanism";

/**
 * Mountains: what happens to continent.
 *
 * A continent's height is its thickness: crust floats on the mantle, and
 * extra thickness shows as extra height (see `SEA_LEVEL_CRUST`). So every
 * rule here moves crust about, and the heights follow.
 *
 * - Collision. The crust carried into a collision is added to the cells at
 *   the join (`subduction.ts`); here it spreads. Thick crust flows towards
 *   thinner under its own weight, much faster the higher it stands, so the
 *   pile becomes a belt and then a broad, level plateau, while low ground
 *   stays put. How high the belt gets is not set anywhere: it rises until
 *   it pushes back on the plates as hard as they are driven (`forces.ts`).
 * - Over a sinking slab. No continent arrives there, so the range is raised
 *   towards the height its squeeze can hold up: narrow, and next to the
 *   trench.
 * - Volcanoes. Where a hotspot breaks through, and inland of a trench where
 *   sea floor is sinking under the continent, volcanic rock piles up in
 *   patches and wears away again once it is no longer fed (see
 *   `volcanism.ts`).
 * - Slumping. All ground sags a little towards the land beside it.
 * - Erosion. Whatever stands above the plains wears down, slowly: as the
 *   top is stripped the root floats up, so most of what is removed is
 *   replaced from below.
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
  const { elevation, squeeze, heat } = parcel;
  const before = elevation.toVar();
  const cause = floor(parcel.tag.x);
  // Over a sinking slab no continent arrives to thicken the crust, but the
  // squeeze and the melt rising from the slab do: the ground rises towards
  // the height that much squeeze holds up, and no further.
  const overSlab = one(cause.equal(CAUSE_UNDER_CONTINENT));
  const supported = min(
    float(PLAINS).add(pow(squeeze, 1.5).mul(SUPPORTED_HEIGHT).mul(uplift)),
    1,
  );
  elevation.addAssign(
    max(supported.sub(elevation), 0).mul(min(years.mul(mountainRate), 1)).mul(overSlab),
  );
  // Thick crust spreads under its own weight (see `surroundings.ts`). At a
  // collision this is what turns the pile at the join into a belt, and a
  // belt into a plateau. Folds run through it where it is being squeezed.
  elevation.addAssign(around.spreading.mul(float(1).add(uplift.sub(1).mul(squeeze).mul(0.5))));
  // Volcanoes: over a hotspot's vents, and inland of a trench, where sea
  // floor sinking under the continent melts and feeds an arc (an Andes).
  // Continents squeezing each other do not: nothing is sinking to melt.
  const arc = overSlab.mul(squeeze).mul(arcRate).mul(smoothstep(0.05, 0.4, grain)).mul(0.5);
  erupt(
    world,
    parcel,
    plume.mul(hotspotRate).mul(0.4).add(arc),
    VOLCANIC_FIELD_HEIGHT,
    erosionRate.mul(3),
  );
  If(around.landCount.greaterThan(0), () => {
    elevation.addAssign(
      around.landHeight
        .div(around.landCount)
        .sub(elevation)
        .mul(min(years.mul(0.006), 0.5)),
    );
  });
  elevation.subAssign(max(elevation.sub(0.1), 0).mul(min(years.mul(erosionRate), 0.5)));
  // Rock being built is warm.
  const rise = max(elevation.sub(before), 0);
  heat.assign(min(heat.add(rise.mul(1.5)), max(heat, 0.5)));
}
