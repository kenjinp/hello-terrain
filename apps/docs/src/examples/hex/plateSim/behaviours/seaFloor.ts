import { If, clamp, exp, float, max, min, select, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { RIDGE_HEIGHT, SEAMOUNT_HEIGHT, SEDIMENT_FILL } from "../constants";
import { CONTINENT, ISLAND } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { erupt } from "./volcanism";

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
 * - Accretion. Squeezed floor beside a continent slowly fills with what is
 *   scraped off the sinking plate, and joins the continent.
 * - Volcanoes. Above a sinking plate, and where a hotspot breaks through,
 *   volcanic rock piles up on the floor (see `volcanism.ts`): seamounts,
 *   and an arc of islands, not a wall.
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
  const { elevation, squeeze, kind, age } = parcel;

  const settled = float(RIDGE_HEIGHT).sub(float(0.55).mul(float(1).sub(exp(age.div(-70)))));
  const apron = around.highest.sub(shelfDrop);
  const shelved = apron.greaterThan(settled).and(squeeze.lessThan(0.1));
  const enclosed = max(around.continents.sub(3), 0).div(3).toVar();
  // An accretionary wedge: squeezed floor beside a continent is where the
  // sediment scraped off a sinking plate piles up, and in time it becomes
  // part of the continent.
  const wedge = smoothstep(0.3, 0.7, squeeze).mul(min(around.continents.div(2), 1)).toVar();
  // Anything building on the floor holds off its sinking.
  const building = clamp(squeeze.mul(3).add(plume.mul(3)).add(enclosed.mul(3)), 0, 1);
  // A seamount stands on the floor for as long as its pile lasts.
  const floorHere = settled.add(parcel.volcanism);
  const target = select(shelved, max(apron, floorHere), floorHere);
  const pace = select(shelved, erosionRate.mul(10), float(0.06));
  elevation.addAssign(
    target
      .sub(elevation)
      .mul(min(years.mul(pace), 1))
      .mul(building.oneMinus()),
  );
  elevation.addAssign(
    enclosed.add(wedge.mul(0.5)).mul(erosionRate).mul(SEDIMENT_FILL).mul(years),
  );

  // An arc is a line of volcanoes close behind the trench, not a belt as
  // wide as the squeeze reaches: only hard-squeezed floor erupts, and only
  // in patches.
  const volcano = smoothstep(0.25, 0.7, squeeze)
    .mul(arcRate)
    .mul(smoothstep(0, 0.3, grain));
  // The last climb to the surface is the slow part: most seamounts never
  // make it, and it takes steady feeding to raise an island.
  erupt(
    world,
    parcel,
    volcano.add(plume.mul(hotspotRate)),
    SEAMOUNT_HEIGHT,
    erosionRate.mul(3),
    clamp(elevation.negate().div(0.3), 0.3, 1),
  );

  If(elevation.greaterThan(0.02), () => {
    kind.assign(
      select(enclosed.greaterThan(0).or(wedge.greaterThan(0.5)), float(CONTINENT), float(ISLAND)),
    );
  });
}
