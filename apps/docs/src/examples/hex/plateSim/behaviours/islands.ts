import { If, float, max, min, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { ISLAND_HEIGHT } from "../constants";
import { CONTINENT, SEA_FLOOR } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";

/**
 * Islands: what happens to volcanic land standing on sea floor.
 *
 * - They keep building while something feeds them (squeeze from a sinking
 *   plate, or a hotspot), up to a modest height.
 * - Once that stops they wear down and sink back under the sea. This is what
 *   turns a hotspot's trail into a chain of islands instead of an
 *   ever-growing stripe of land.
 * - Caught in a collision beside a continent, an island arc is welded on and
 *   is continent from then on.
 */
export function shapeIsland(
  world: World,
  parcel: Parcel,
  around: Surroundings,
  plume: Node,
  grain: Node,
) {
  const { years, arcRate, hotspotRate, erosionRate } = world.uniforms;
  const { elevation, squeeze, heat, kind } = parcel;
  const feeding = squeeze
    .mul(arcRate)
    .mul(smoothstep(-0.05, 0.3, grain))
    .add(plume.mul(hotspotRate));
  const eruption = feeding.mul(years).mul(max(float(1).sub(elevation.div(ISLAND_HEIGHT)), 0));
  elevation.addAssign(eruption);
  heat.assign(min(heat.add(eruption.mul(6)), max(heat, 0.9)));
  If(squeeze.lessThan(0.05).and(plume.lessThan(0.05)), () => {
    elevation.subAssign(years.mul(erosionRate).mul(2));
    If(elevation.lessThan(0), () => {
      kind.assign(SEA_FLOOR);
    });
  });
  If(around.continents.greaterThan(2.5).and(squeeze.greaterThan(0.3)), () => {
    kind.assign(CONTINENT);
    elevation.assign(max(elevation, 0.1));
  });
}
