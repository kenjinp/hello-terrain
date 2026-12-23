import {
  atomicAdd,
  clamp,
  dot,
  float,
  floor,
  fract,
  max,
  min,
  pow,
  sin,
  uint,
  vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import {
  COUNTER_CRUST_LAID,
  COUNTER_JOINS,
  RIVER_SCALE,
  JOIN_SCALE,
  SEA_LEVEL_CRUST,
} from "../constants";
import { CAUSE_COLLISION, one } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";
import { eruptVolcanoes } from "./volcanism";

/** The height crust can be stacked to before it gives way, as a height: about 5,600 m. */
const STRONGEST = 0.86;
/** Crust standing above this is the root of an old belt, and weak, as a height: about 600 m. */
const OLD_BELT = 0.09;
/** How much of a push an old belt takes up, for each unit of height it stands above `OLD_BELT`. */
const GIVES_WAY = 50;
/** A belt this far above `OLD_BELT` is as weak as it gets, as a height: about 500 m. */
const WEAKEST = 0.08;
/** The most crust a cell of collision belt is handed back in one step, as a height (about 130 m). */
const MOST_PER_STEP = 0.02;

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
 * - Over a sinking slab the margin is given new crust by its arc
 *   (`arcs.ts`); only the volcanoes are here.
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
  const { continental, squeeze, heat } = parcel;
  const before = continental.toVar();
  const height = () => continental.sub(SEA_LEVEL_CRUST);
  const cause = floor(parcel.tag.x);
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
  // The limit is on how high the ground stands, bend of the plate and all.
  const room = clamp(float(STRONGEST).sub(height().add(parcel.flex)).div(0.15), 0, 1);
  // Old belts give way first. Crust that has been thickened before is
  // weak, and a push reaches it across strong ground that does not yield:
  // so thick crust takes a share that falls off far more slowly from the
  // join (as the squeeze to the power one and a half, not eight) and goes
  // with how thick it is. Near a join this is most of what a belt is
  // given: it is what gathers a range onto ground already raised and
  // keeps a plateau level. 1,500 km inland it is a few parts in a hundred
  // of the collision's crust, which is enough to raise an old root again.
  const weak = clamp(height().sub(OLD_BELT), 0, WEAKEST).mul(GIVES_WAY);
  //
  // No cell is given more than it can take in a step. When the middle of a
  // belt is full, the share for each unit of weight rises, and the flanks,
  // whose weight is small, are what take it: the belt grows outward. What
  // each cell is given is counted in whole units, so the ledger is exact.
  const row = world.counterRow(parcel.plate);
  const belt = floor(
    one(cause.equal(CAUSE_COLLISION))
      .mul(pow(squeeze, 8).add(pow(squeeze, 1.5).mul(weak)))
      .mul(room)
      .mul(JOIN_SCALE)
      .add(0.5),
  ).toVar();
  atomicAdd(world.counters.node.element(row.add(uint(COUNTER_JOINS))), uint(belt));
  const chance = fract(
    sin(dot(parcel.position, vec3(27.619, 57.583, 91.113)).add(parcel.age.mul(31.9))).mul(
      43758.5453,
    ),
  );
  const laid = floor(
    min(belt.div(JOIN_SCALE).mul(world.plateRepay(parcel.plate)), MOST_PER_STEP)
      .mul(RIVER_SCALE)
      .add(chance),
  ).toVar();
  continental.addAssign(laid.div(RIVER_SCALE));
  atomicAdd(world.counters.node.element(row.add(uint(COUNTER_CRUST_LAID))), uint(laid));
  // Thick crust spreading under its own weight: what one parcel loses its
  // neighbour gains (`surroundings.ts`).
  continental.addAssign(around.spreading);
  eruptVolcanoes(world, parcel, plume, grain);
  // Rock being built is warm.
  const rise = max(continental.sub(before), 0);
  heat.assign(min(heat.add(rise.mul(1.5)), max(heat, 0.5)));
}
