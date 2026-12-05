import { atomicAdd, floor, max, min, pow, smoothstep, uint } from "three/tsl";
import type { Node } from "three/webgpu";
import { COUNTER_JOINS, JOIN_SCALE, VOLCANIC_FIELD_HEIGHT } from "../constants";
import { CAUSE_COLLISION, CAUSE_UNDER_CONTINENT, one } from "../crust";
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
 * - Collision. Conservative transport piles up the arriving crust. It then
 *   spreads: thick crust flows towards
 *   thinner under its own weight, much faster the higher it stands, so the
 *   pile becomes a belt and then a broad, level plateau, while low ground
 *   stays put. How high the belt gets is not set anywhere: it rises until
 *   it pushes back on the plates as hard as they are driven (`forces.ts`).
 * - Over a sinking slab. Shortening moves the margin's own crust inland
 *   (`transport.ts`); its converging flux thickens the range.
 * - Volcanoes. Where a hotspot breaks through, and inland of a trench where
 *   sea floor is sinking under the continent, volcanic rock piles up in
 *   patches and wears away again once it is no longer fed (`volcanism.ts`).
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
  grain: Node,
) {
  const { arcRate, hotspotRate, erosionRate } = world.uniforms;
  const { continental, squeeze, heat } = parcel;
  const before = continental.toVar();
  const cause = floor(parcel.tag.x);
  const overSlab = one(cause.equal(CAUSE_UNDER_CONTINENT));
  // Keep the collision-belt census for diagnostics. It no longer creates
  // replacement rock: arrivals already retain the incoming mass.
  const belt = one(cause.equal(CAUSE_COLLISION)).mul(pow(squeeze, 4)).toVar();
  atomicAdd(
    world.counters.node.element(world.counterRow(parcel.plate).add(uint(COUNTER_JOINS))),
    uint(belt.mul(JOIN_SCALE).add(0.5)),
  );
  // Each edge exchange must be identical from both ends: changing the net
  // gain here by this parcel's fold pattern creates or destroys crust.
  continental.addAssign(around.spreading);
  const arc = overSlab
    .mul(squeeze)
    .mul(arcRate)
    .mul(smoothstep(0.05, 0.4, grain))
    .mul(0.5);
  erupt(
    world,
    parcel,
    plume.mul(hotspotRate).mul(0.4).add(arc),
    VOLCANIC_FIELD_HEIGHT,
    erosionRate.mul(3),
  );
  // Rock being built is warm.
  const rise = max(continental.sub(before), 0);
  heat.assign(min(heat.add(rise.mul(1.5)), max(heat, 0.5)));
}
