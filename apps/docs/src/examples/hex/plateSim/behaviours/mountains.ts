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
 * - Crumpling. Squeeze thickens the crust and it rises towards the height
 *   that much squeeze can hold up: about 6 km under the hardest collision,
 *   2 km under a third of that, and next to nothing under a faint one. So
 *   ranges stand near the boundary and fade inland, and a squeeze that
 *   lasts for ever still does not lift a whole continent.
 * - Volcanoes. Where a hotspot breaks through, and inland of a trench where
 *   sea floor is sinking under the continent, volcanic rock piles up in
 *   patches and wears away again once it is no longer fed (see
 *   `volcanism.ts`).
 * - Slumping. High ground sags towards the land beside it.
 * - Erosion. Whatever stands above the plains wears down.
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
  // The height the squeeze can hold up. Crust under stress thickens until
  // its own weight pushes back as hard as it is being pushed, so a given
  // squeeze supports a given height and no more, however long it lasts.
  const supported = min(
    float(PLAINS).add(pow(squeeze, 1.5).mul(SUPPORTED_HEIGHT).mul(uplift)),
    1,
  );
  const rise = max(supported.sub(elevation), 0).mul(min(years.mul(mountainRate), 1)).toVar();
  elevation.addAssign(rise);
  // Volcanoes: over a hotspot's vents, and inland of a trench, where sea
  // floor sinking under the continent melts and feeds an arc (an Andes).
  // Continents squeezing each other do not: nothing is sinking to melt.
  const overSlab = one(floor(parcel.tag.x).equal(CAUSE_UNDER_CONTINENT));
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
  heat.assign(min(heat.add(rise.mul(1.5)), max(heat, 0.5)));
}
