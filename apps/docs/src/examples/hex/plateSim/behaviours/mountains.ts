import { atomicAdd, clamp, float, floor, max, min, pow, smoothstep, uint } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  COUNTER_JOINS,
  JOIN_SCALE,
  PLAINS,
  SEA_LEVEL_CRUST,
  SUPPORTED_HEIGHT,
  VOLCANIC_FIELD_HEIGHT,
} from "../constants";
import { CAUSE_COLLISION, CAUSE_UNDER_CONTINENT, one } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { erupt } from "./volcanism";

/** The height crust can be stacked to before it gives way, as a height: about 5,500 m. */
const STRONGEST = 0.85;

/**
 * Mountains: what happens to continental crust.
 *
 * A continent's height is its thickness (see `crust.ts`), so every rule
 * here moves crust about, and the heights follow.
 *
 * - Collision. The crust two continents lose where they overlap is handed
 *   back across the belt the collision is squeezing, and then spreads. Thick crust flows towards
 *   thinner under its own weight, much faster the higher it stands, so the
 *   pile becomes a belt and then a broad, level plateau, while low ground
 *   stays put. How high the belt gets is not set anywhere: it rises until
 *   it pushes back on the plates as hard as they are driven (`forces.ts`).
 * - Over a sinking slab. No continent arrives there, so crust is added
 *   until the range reaches the height its squeeze can hold up: narrow, and
 *   next to the trench.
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
  uplift: Node,
  grain: Node,
) {
  const { years, mountainRate, arcRate, hotspotRate, erosionRate } = world.uniforms;
  const { continental, squeeze, heat } = parcel;
  const before = continental.toVar();
  const height = () => continental.sub(SEA_LEVEL_CRUST);
  const cause = floor(parcel.tag.x);
  const overSlab = one(cause.equal(CAUSE_UNDER_CONTINENT));
  const supported = min(float(PLAINS).add(pow(squeeze, 1.5).mul(SUPPORTED_HEIGHT).mul(uplift)), 1);
  continental.addAssign(
    max(supported.sub(height()), 0)
      .mul(min(years.mul(mountainRate), 1))
      .mul(overSlab),
  );
  // Collision. The crust a plate loses where it overlaps another is handed
  // back to it here (see `plates/ledger.ts`), in the belt its collisions
  // are squeezing and sharply nearest the join: as the eighth power of the
  // squeeze, which halves about every 75 km. So a collision first builds a
  // narrow chain along the join. It widens into a plateau only once it is
  // too high to hold itself up and spreads (`surroundings.ts`). Squeeze
  // reaches a set distance inland whatever the size of a cell, so the
  // chain is as wide in km at every level of the grid.
  //
  // Crust can only be stacked so high before it gives way: a cell that
  // already stands near that limit takes no more, so what is still owed
  // goes to the lower ground beside it and the belt grows outward instead
  // of upward. That is how a long collision turns a chain into a plateau.
  const room = clamp(float(STRONGEST).sub(height()).div(0.15), 0, 1);
  const belt = one(cause.equal(CAUSE_COLLISION)).mul(pow(squeeze, 8)).mul(room).toVar();
  continental.addAssign(belt.mul(world.plateRepay(parcel.plate)));
  atomicAdd(
    world.counters.node.element(world.counterRow(parcel.plate).add(uint(COUNTER_JOINS))),
    uint(belt.mul(JOIN_SCALE).add(0.5)),
  );
  // Folds run through spreading crust where it is being squeezed.
  continental.addAssign(around.spreading.mul(float(1).add(uplift.sub(1).mul(squeeze).mul(0.5))));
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
