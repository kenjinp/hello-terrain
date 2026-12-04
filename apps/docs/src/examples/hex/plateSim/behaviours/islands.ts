import { If, float, max, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { ISLAND_HEIGHT, SEAMOUNT_HEIGHT } from "../constants";
import { CONTINENT, SEA_FLOOR } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { erupt } from "./volcanism";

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
  const { elevation, squeeze, kind } = parcel;
  // The same narrow, patchy arc as on the sea floor (see `seaFloor.ts`).
  const feeding = smoothstep(0.25, 0.7, squeeze)
    .mul(arcRate)
    .mul(smoothstep(0, 0.3, grain))
    .add(plume.mul(hotspotRate))
    .toVar();
  erupt(
    world,
    parcel,
    feeding,
    SEAMOUNT_HEIGHT,
    erosionRate.mul(3),
    max(float(1).sub(elevation.div(ISLAND_HEIGHT)), 0),
  );
  If(feeding.lessThan(0.004), () => {
    elevation.subAssign(years.mul(erosionRate));
    If(elevation.lessThan(0), () => {
      kind.assign(SEA_FLOOR);
    });
  });
  If(around.continents.greaterThan(2.5).and(squeeze.greaterThan(0.3)), () => {
    kind.assign(CONTINENT);
    elevation.assign(max(elevation, 0.1));
  });
}
