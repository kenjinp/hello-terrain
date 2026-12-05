import { PLATE_SIM_MAX_PLATES, PLATE_SIM_MAX_RATE } from "../constants";
import { randomDirection } from "../random";
import type { Dice, Plate } from "../types";
import type { World } from "../world";

/**
 * A plate starting out: the mantle beneath it flows a random way at 25% to
 * 60% of top speed, and the plate drifts with it. Anything faster has to be
 * earned by slab pull.
 */
export function newFlow(
  dice: Dice,
): Pick<Plate, "spin" | "load" | "flow" | "flowTarget" | "strain"> {
  const axis = randomDirection(dice);
  const pace = PLATE_SIM_MAX_RATE * (0.25 + 0.35 * dice.next());
  const flow: [number, number, number] = [axis[0] * pace, axis[1] * pace, axis[2] * pace];
  return { spin: [...flow], load: [0, 0, 0], flow, flowTarget: [...flow], strain: 0 };
}

/** Turn every plate by `dt` million years of its spin. */
export function turnPlates(plates: Plate[], dt: number) {
  for (const plate of plates) {
    if (!plate.active) continue;
    const [sx, sy, sz] = plate.spin;
    const rate = Math.hypot(sx, sy, sz);
    if (rate < 1e-12) continue;
    const half = (rate * dt) / 2;
    const s = Math.sin(half) / rate;
    const [ax, ay, az, aw] = [sx * s, sy * s, sz * s, Math.cos(half)];
    const [bx, by, bz, bw] = plate.rotation;
    // rotation = step * rotation
    const x = aw * bx + ax * bw + ay * bz - az * by;
    const y = aw * by - ax * bz + ay * bw + az * bx;
    const z = aw * bz + ax * by - ay * bx + az * bw;
    const w = aw * bw - ax * bx - ay * by - az * bz;
    const norm = Math.hypot(x, y, z, w);
    plate.rotation = [x / norm, y / norm, z / norm, w / norm];
  }
}

/** Send every plate's rotation, spin and load to the GPU. */
export function uploadPlates(world: World, plates: Plate[]) {
  const { data, attribute } = world.plates;
  for (let p = 0; p < PLATE_SIM_MAX_PLATES; p++) {
    const plate = plates[p];
    data.set(plate ? plate.rotation : [0, 0, 0, 1], p * 12);
    // With the spin: the plate's rank, which decides who rides over whom.
    data.set(plate?.active ? [...plate.spin, plate.rank ?? 0] : [0, 0, 0, 0], p * 12 + 4);
    data.set(plate?.active ? [...plate.load, 0] : [0, 0, 0, 0], p * 12 + 8);
    world.repayByPlate.array[p] = plate?.active ? (plate.repaying ?? 0) : 0;
  }
  attribute.needsUpdate = true;
}
