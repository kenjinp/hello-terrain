import { If, atomicAdd, dot, float, floor, fract, max, min, sin, uint, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { COUNTER_COAST, COUNTER_RIVER_LAID, COUNTER_RIVER_LOAD, RIVER_SCALE } from "../constants";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/** Rivers fill the sea at a coast to this far above sea level and no higher (as a height; about 20 m): a delta's plain. */
const FILLS_TO = 0.003;

/**
 * Rivers: what is worn off the land is carried to the sea.
 *
 * A river takes far less than a step of this simulation to carry its load
 * to the coast, so the rock that erosion takes off the land is not handed
 * from cell to cell. It is added to one account for the whole planet
 * (`plates/rivers.ts`), and laid down as sediment in the sea along the
 * coasts, filling it to just above sea level and no higher: a delta's
 * plain, which is new land. A river crosses what it has already filled, so
 * a delta builds outward from the shore, nearest water first. What is laid
 * also slumps seaward at its own resting slope (`surroundings.ts`), and
 * that is what makes the shelf in front of the plain.
 *
 * The account is exact: what is taken and what is laid are both counted in
 * whole units, each amount rounded up or down at random in proportion, so
 * nothing is made or lost. It is one account and not one for each river
 * basin: a range's rock comes to rest along all the planet's coasts, not
 * its own. Routing rivers down the land would put that right.
 *
 * Returns what was taken off this parcel, as a height.
 */
export function carryToSea(world: World, parcel: Parcel, eroded: Node, coastal: Node): Node {
  const row = world.counterRow(parcel.plate);
  const chance = fract(
    sin(dot(parcel.position, vec3(39.346, 11.135, 83.155)).add(parcel.age.mul(57.3))).mul(
      43758.5453,
    ),
  ).toVar();
  const taken = floor(eroded.mul(RIVER_SCALE).add(chance)).toVar();
  If(taken.greaterThan(0), () => {
    atomicAdd(world.counters.node.element(row.add(uint(COUNTER_RIVER_LOAD))), uint(taken));
  });
  // Room left in the sea here, if this is sea at a coast.
  const room = max(float(FILLS_TO).sub(parcel.elevation()), 0).toVar();
  If(coastal.and(room.greaterThan(0)), () => {
    atomicAdd(world.counters.node.element(row.add(uint(COUNTER_COAST))), uint(1));
    const laid = floor(min(world.uniforms.riverDrop, room).mul(RIVER_SCALE).add(chance)).toVar();
    If(laid.greaterThan(0), () => {
      parcel.sediment.addAssign(laid.div(RIVER_SCALE));
      atomicAdd(world.counters.node.element(row.add(uint(COUNTER_RIVER_LAID))), uint(laid));
    });
  });
  return float(taken).div(RIVER_SCALE);
}
