import { If, float, max, min } from "three/tsl";
import type { Node } from "three/webgpu";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";

/**
 * Mountains: what happens to continent.
 *
 * - Crumpling. Squeeze thickens the crust and it rises, less as it nears its
 *   limit. The rise goes with the square of the squeeze: a hard squeeze
 *   builds far more than a faint one, so ranges stand near the boundary and
 *   fade inland instead of lifting everything.
 * - A hotspot underneath swells it a little.
 * - Slumping. High ground sags towards the land beside it.
 * - Erosion. Whatever stands above the plains wears down.
 */
export function shapeContinent(
  world: World,
  parcel: Parcel,
  around: Surroundings,
  plume: Node,
  uplift: Node,
) {
  const { years, mountainRate, hotspotRate, erosionRate } = world.uniforms;
  const { elevation, squeeze, heat } = parcel;
  const rise = squeeze
    .mul(squeeze)
    .mul(mountainRate)
    .mul(years)
    .mul(uplift)
    .mul(max(float(1).sub(elevation), 0));
  elevation.addAssign(rise);
  elevation.addAssign(
    plume
      .mul(hotspotRate)
      .mul(years)
      .mul(0.4)
      .mul(max(float(1).sub(elevation.div(0.6)), 0)),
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
