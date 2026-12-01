import { If, clamp, exp, float, max, min, select, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { RIDGE_HEIGHT, SEDIMENT_FILL } from "../constants";
import { CONTINENT, ISLAND } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";

/**
 * Sea floor: what happens to oceanic crust.
 *
 * - Subsidence. It cools, shrinks and sinks as it ages, which is why oceans
 *   are deepest far from their ridges.
 * - Shelves. Sediment washed off the land builds a shelf: shallow beside the
 *   coast, each cell further out a step deeper, until it meets the ordinary
 *   sea floor. Not where a plate is going under: a trench swallows what
 *   reaches it.
 * - Sediment fill. Water nearly shut in by continent (a narrow rift, an
 *   inlet) catches far more and fills right up. A rift that keeps opening
 *   outruns this and becomes a sea.
 * - Volcanoes. Above a sinking plate, and over a hotspot, the floor is built
 *   up: an arc of islands, not a wall.
 * - Emergence. What has built up above the waves is land: part of the
 *   continent if it silted up between continents, otherwise an island.
 */
export function shapeSeaFloor(
  world: World,
  parcel: Parcel,
  around: Surroundings,
  plume: Node,
  grain: Node,
) {
  const { years, arcRate, hotspotRate, erosionRate, shelfDrop } = world.uniforms;
  const { elevation, squeeze, heat, kind, age } = parcel;

  const settled = float(RIDGE_HEIGHT).sub(float(0.55).mul(float(1).sub(exp(age.div(-70)))));
  const apron = around.highest.sub(shelfDrop);
  const shelved = apron.greaterThan(settled).and(squeeze.lessThan(0.1));
  const enclosed = max(around.continents.sub(3), 0).div(3).toVar();
  // Anything building on the floor holds off its sinking.
  const building = clamp(squeeze.mul(3).add(plume.mul(3)).add(enclosed.mul(3)), 0, 1);
  const target = select(shelved, apron, settled);
  const pace = select(shelved, erosionRate.mul(10), float(0.06));
  elevation.addAssign(
    target
      .sub(elevation)
      .mul(min(years.mul(pace), 1))
      .mul(building.oneMinus()),
  );
  elevation.addAssign(enclosed.mul(erosionRate).mul(SEDIMENT_FILL).mul(years));

  const volcano = squeeze
    .mul(arcRate)
    .mul(years)
    .mul(smoothstep(-0.05, 0.3, grain));
  const eruption = volcano.add(plume.mul(hotspotRate).mul(years));
  elevation.addAssign(eruption);
  heat.assign(min(heat.add(eruption.mul(6)), max(heat, 0.9)));

  If(elevation.greaterThan(0.02), () => {
    kind.assign(select(enclosed.greaterThan(0), float(CONTINENT), float(ISLAND)));
  });
}
