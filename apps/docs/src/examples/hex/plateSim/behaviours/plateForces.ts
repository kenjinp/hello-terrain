import { atomicAdd, floor, int, uint, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { CRUST_COUNT_SCALE, FORCE_SCALE } from "../constants";
import type { World } from "../world";

/**
 * Add a turning force to one of a plate's running totals (`first` is where
 * its x, y, z start: `COUNTER_PULL` or `COUNTER_GRIP`).
 *
 * The totals are whole numbers that wrap, so a negative amount is added as
 * the matching large positive one; the CPU reads the change since last time
 * as a signed number.
 */
export function addTorque(world: World, plate: Node, first: number, torque: Node) {
  const row = world.counterRow(plate).add(uint(first)).toVar();
  const amount = floor(vec3(torque).mul(FORCE_SCALE).add(0.5)).toVar();
  atomicAdd(world.counters.node.element(row), uint(int(amount.x)));
  atomicAdd(world.counters.node.element(row.add(uint(1))), uint(int(amount.y)));
  atomicAdd(world.counters.node.element(row.add(uint(2))), uint(int(amount.z)));
}

/** Add a parcel's continental crust to one of its plate's running totals. */
export function countCrust(world: World, plate: Node, continental: Node, counter: number) {
  atomicAdd(
    world.counters.node.element(world.counterRow(plate).add(uint(counter))),
    uint(floor(continental.max(0).mul(CRUST_COUNT_SCALE).add(0.5))),
  );
}
