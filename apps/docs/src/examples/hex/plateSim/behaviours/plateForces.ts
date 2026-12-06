import { atomicAdd, float, floor, int, select, uint, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  CRUST_COUNT_SCALE,
  FORCE_SCALE,
  CRUST_KM_PER_HEIGHT,
  SURFACE_KM_PER_HEIGHT,
} from "../constants";
import { SEDIMENT_SOLID_FRACTION } from "./rockColumns";
import { isContinent } from "../crust";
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

/**
 * What the ledger counts for a parcel: its continental crust, and the
 * sediment on it if it is continent. Sediment on sea floor is left out, so
 * what goes down a trench is gone: that is the planet's one way of losing
 * rock, against the new crust that volcanic arcs add.
 */
export const rockOf = (crust: Node, rest: Node) =>
  crust.x.add(
    select(
      isContinent(crust),
      rest.z.mul((SURFACE_KM_PER_HEIGHT * SEDIMENT_SOLID_FRACTION) / CRUST_KM_PER_HEIGHT),
      float(0),
    ),
  );
