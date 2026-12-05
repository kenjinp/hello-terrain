import { If, max, min, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";
import { SEAMOUNT_HEIGHT, SEA_LEVEL_CRUST } from "../constants";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { erupt } from "./volcanism";

/**
 * Sea floor: what happens to crust with little or no continent in it.
 *
 * The floor itself needs no rule: how deep it lies follows from its age
 * (`oceanDepth`). What changes is what lies on it.
 *
 * - Volcanoes. Close behind a trench, and where a hotspot breaks through,
 *   volcanic rock piles up (`volcanism.ts`): seamounts, and where a pile
 *   breaks the surface, an island. An island is not a kind of crust here,
 *   only sea floor with enough on it; it builds to a modest height while it
 *   is fed. Waves plane off exposed rock; the submerged pedestal survives
 *   and sinks as its plate cools.
 * - Margins. A high range on a coast spreads continental crust onto the
 *   floor beside it. Enough of it and the floor is continent, at first
 *   still under water.
 * - Joining a continent. Floor that sediment has built up above the sea
 *   (see `surroundings.ts` for where the sediment comes from), and an
 *   island arc caught hard against a continent, become continental crust
 *   of the same height.
 */
export function shapeSeaFloor(
  world: World,
  parcel: Parcel,
  around: Surroundings,
  plume: Node,
  grain: Node,
) {
  const { arcRate, hotspotRate, erosionRate } = world.uniforms;
  const { squeeze, sediment, volcanism, continental } = parcel;

  // Continental crust spilling off high ground next door (`surroundings.ts`).
  continental.assign(max(continental.add(around.spreading), 0));

  // Volcanoes: a line close behind the trench, in patches, and over vents.
  const feed = smoothstep(0.25, 0.7, squeeze)
    .mul(arcRate)
    .mul(smoothstep(0, 0.3, grain))
    .add(plume.mul(hotspotRate))
    .toVar();
  const height = parcel.elevation().toVar();
  // Magma supply builds the column across sea level without a prescribed
  // island height; the exposed part is limited by supply and erosion.
  // Waves can plane an emerged island to sea level, but cannot remove its
  // submerged pedestal. Extinct seamounts keep their rock as the plate cools
  // and sinks. Limit this step's wear to the rock actually above water.
  const wear = min(erosionRate.mul(6), max(height, 0).div(max(world.uniforms.years, 1e-9)));
  erupt(world, parcel, feed, SEAMOUNT_HEIGHT, wear);

  // Joining a continent: what stands above the sea turns into continental
  // crust that stands just as high.
  const surfaced = parcel.elevation().toVar();
  // Built up above the sea mostly by sediment: new coastal plain.
  const silted = surfaced.greaterThan(0.02).and(sediment.greaterThan(volcanism));
  const caught = surfaced
    .greaterThan(0)
    .and(around.continents.greaterThan(2.5))
    .and(squeeze.greaterThan(0.3));
  If(silted.or(caught), () => {
    continental.assign(surfaced.add(SEA_LEVEL_CRUST));
    sediment.assign(0);
    volcanism.assign(0);
  });
}
