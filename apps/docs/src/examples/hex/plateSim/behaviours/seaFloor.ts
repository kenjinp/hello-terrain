import { If, max, min, select } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  CONTINENT_MIN,
  CRUST_KM_PER_HEIGHT,
  SURFACE_KM_PER_HEIGHT,
  SEAMOUNT_HEIGHT,
} from "../constants";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { arcMelt } from "./arcMelt";
import { erupt } from "./volcanism";
import { SEDIMENT_SOLID_FRACTION } from "./rockColumns";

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
 *   island arc caught hard against a continent, incorporate enough of their
 *   cover into the continental column to become buoyant crust.
 */
export function shapeSeaFloor(
  world: World,
  parcel: Parcel,
  around: Surroundings,
  plume: Node,
  grain: Node,
) {
  const { hotspotRate, erosionRate } = world.uniforms;
  const { squeeze, sediment, volcanism, continental } = parcel;

  // Continental crust spilling off high ground next door (`surroundings.ts`).
  continental.assign(max(continental.add(around.spreading), 0));

  // Volcanoes: a line close behind the trench, in patches, and over vents.
  const feed = arcMelt(world, parcel, grain).add(plume.mul(hotspotRate)).toVar();
  const height = parcel.elevation().toVar();
  // Magma supply builds the column across sea level without a prescribed
  // island height; the exposed part is limited by supply and erosion.
  // Waves can plane an emerged island to sea level, but cannot remove its
  // submerged pedestal. Extinct seamounts keep their rock as the plate cools
  // and sinks. Limit this step's wear to the rock actually above water.
  const wear = min(erosionRate.mul(6), max(height, 0).div(max(world.years, 1e-9)));
  erupt(world, parcel, feed, SEAMOUNT_HEIGHT, wear);

  // Joining a continent rearranges existing rock. Creating a whole new
  // root from surface elevation would manufacture continental material.
  const surfaced = parcel.elevation().toVar();
  // Built up above the sea mostly by sediment: new coastal plain.
  const silted = surfaced.greaterThan(0.02).and(sediment.greaterThan(volcanism));
  const caught = surfaced
    .greaterThan(0)
    .and(around.continents.greaterThan(2.5))
    .and(squeeze.greaterThan(0.3));
  If(silted.or(caught), () => {
    const ratio = SURFACE_KM_PER_HEIGHT / CRUST_KM_PER_HEIGHT;
    const needed = max(continental.negate().add(CONTINENT_MIN + 1e-4), 0)
      .div(ratio)
      .toVar();
    const beforeSediment = sediment.toVar(),
      beforeVolcanic = volcanism.toVar();
    const sedimentSolid = sediment.mul(SEDIMENT_SOLID_FRACTION).toVar();
    const preferred = select(silted, sedimentSolid, volcanism).toVar();
    const first = min(preferred, needed).toVar();
    const second = min(select(silted, volcanism, sedimentSolid), needed.sub(first)).toVar();
    sediment.subAssign(select(silted, first, second).div(SEDIMENT_SOLID_FRACTION));
    volcanism.subAssign(select(silted, second, first));
    const removedSediment = beforeSediment.sub(sediment).toVar();
    const removedVolcanic = beforeVolcanic.sub(volcanism).toVar();
    if (parcel.provenance) {
      const fromSediment = removedSediment
        .mul(parcel.provenance.y.div(max(beforeSediment, 1e-20)).clamp(0, 1))
        .toVar();
      const fromVolcanic = removedVolcanic
        .mul(parcel.provenance.z.div(max(beforeVolcanic, 1e-20)).clamp(0, 1))
        .toVar();
      parcel.provenance.x.addAssign(
        fromSediment.mul(SEDIMENT_SOLID_FRACTION).add(fromVolcanic).mul(ratio),
      );
      parcel.provenance.y.subAssign(fromSediment);
      parcel.provenance.z.subAssign(fromVolcanic);
    }
    continental.addAssign(
      removedSediment.mul(SEDIMENT_SOLID_FRACTION).add(removedVolcanic).mul(ratio),
    );
    If(first.add(second).greaterThan(0).and(parcel.origin.lessThan(0.5)), () => {
      parcel.origin.assign(parcel.plate);
    });
  });
}
