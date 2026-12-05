import { If, atomicAdd, dot, floor, fract, sin, uint, vec3 } from "three/tsl";
import { COUNTER_ARC_LAID, COUNTER_ARC_SITES, RIVER_SCALE, SEA_LEVEL_CRUST } from "../constants";
import { CAUSE_UNDER_CONTINENT } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/** Squeeze over a sinking slab above which a continent's margin is part of its arc. */
const ARC_SQUEEZE = 0.3;
/** Arc crust is not stacked higher than this, as a height: about 5,500 m. */
const HIGHEST = 0.85;

/**
 * Arcs: what goes down a trench comes back up behind it.
 *
 * Sediment carried under a continent on sinking sea floor does not stay in
 * the mantle. It melts out and rises under the margin as new crust: that
 * is what a volcanic arc is made of, and over hundreds of millions of years
 * it is how continents get back the rock that rivers take off them. Without
 * it a planet's land is slowly fed to its trenches.
 *
 * The move pass counts the sediment that sea floor loses (`moveCrust.ts`),
 * the plates keep it as one account (`plates/arcs.ts`), and here it is
 * added to the crust of continental margins that have a slab under them.
 * Both ends are counted in whole units, so nothing is made or lost.
 */
export function growArc(world: World, parcel: Parcel) {
  const overSlab = floor(parcel.tag.x).equal(CAUSE_UNDER_CONTINENT);
  const room = parcel.continental.sub(SEA_LEVEL_CRUST).lessThan(HIGHEST);
  If(overSlab.and(parcel.squeeze.greaterThan(ARC_SQUEEZE)).and(room), () => {
    const row = world.counterRow(parcel.plate);
    atomicAdd(world.counters.node.element(row.add(uint(COUNTER_ARC_SITES))), uint(1));
    const chance = fract(
      sin(dot(parcel.position, vec3(71.917, 23.441, 5.331)).add(parcel.age.mul(13.7))).mul(
        43758.5453,
      ),
    );
    const laid = floor(world.uniforms.arcDrop.mul(RIVER_SCALE).add(chance)).toVar();
    If(laid.greaterThan(0), () => {
      parcel.continental.addAssign(laid.div(RIVER_SCALE));
      atomicAdd(world.counters.node.element(row.add(uint(COUNTER_ARC_LAID))), uint(laid));
    });
  });
}
