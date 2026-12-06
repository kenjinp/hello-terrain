import { If, atomicAdd, dot, float, floor, fract, select, sin, uint, vec3 } from "three/tsl";
import { COUNTER_ARC_LAID, COUNTER_ARC_SITES, RIVER_SCALE, SEA_LEVEL_CRUST } from "../constants";
import { CAUSE_UNDER_CONTINENT, CAUSE_UNDER_SEA_FLOOR } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/** Squeeze over a sinking slab above which a continent's margin is part of its arc. */
const ARC_SQUEEZE = 0.2;
/** Arc crust is not stacked higher than this, as a height: about 5,500 m. */
const HIGHEST = 0.85;
/** An arc's ridge on sea floor is built to this, as a height: about 500 m under water. */
const RIDGE_TOP = -0.06;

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
 * added as crust to whatever has a slab under it: the margin of a
 * continent, or the sea floor of an upper plate, where it builds the thick
 * ridge an island arc stands on and, in time, new continent.
 * Both ends are counted in whole units, so nothing is made or lost.
 */
export function growArc(world: World, parcel: Parcel) {
  const cause = floor(parcel.tag.x);
  const overSlab = cause.equal(CAUSE_UNDER_CONTINENT).or(cause.equal(CAUSE_UNDER_SEA_FLOOR));
  // Under a continent the arc builds a range. On sea floor it builds a
  // ridge that stops short of the surface: the islands along it are the
  // volcanoes that stand on the ridge (`volcanism.ts`), not the ridge.
  const room = parcel.continental
    .sub(SEA_LEVEL_CRUST)
    .lessThan(select(parcel.continent.greaterThan(0.5), float(HIGHEST), float(RIDGE_TOP)));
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
