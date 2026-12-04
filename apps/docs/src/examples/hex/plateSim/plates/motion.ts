import { PLATE_SIM_MAX_PLATES, PLATE_SIM_MAX_RATE } from "../constants";
import { randomDirection } from "../random";
import type { Dice, Plate } from "../types";
import type { World } from "../world";

/** A fresh heading and pace for a plate: a random axis, at 35% to 100% of top speed. */
export function newSpin(dice: Dice): Pick<Plate, "spin" | "cruise"> {
  const axis = randomDirection(dice);
  const cruise = PLATE_SIM_MAX_RATE * (0.35 + 0.65 * dice.next());
  return { spin: [axis[0] * cruise, axis[1] * cruise, axis[2] * cruise], cruise };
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

/** Send every plate's rotation and spin to the GPU. */
export function uploadPlates(world: World, plates: Plate[]) {
  const { data, attribute } = world.plates;
  for (let p = 0; p < PLATE_SIM_MAX_PLATES; p++) {
    const plate = plates[p];
    data.set(plate ? plate.rotation : [0, 0, 0, 1], p * 8);
    data.set(plate && plate.active ? [...plate.spin, 0] : [0, 0, 0, 0], p * 8 + 4);
  }
  attribute.needsUpdate = true;
}

/**
 * The plates moving as one with a plate: itself, and any welded to it.
 * Welding copies the spin exactly, so an identical spin is the mark.
 */
export function weldedTo(plates: Plate[], plate: Plate): Plate[] {
  const [x, y, z] = plate.spin;
  return plates.filter(
    (other) => other.active && other.spin[0] === x && other.spin[1] === y && other.spin[2] === z,
  );
}
