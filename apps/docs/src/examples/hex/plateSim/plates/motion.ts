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

/**
 * Upload initial/input state. During the remaining CPU fracture migration only
 * the affected parent/daughter spin and load may be uploaded. GPU poses are initialized on reset, or copied to
 * the single new daughter slot at a legacy CPU rift; other poses stay on GPU.
 */
export function uploadPlates(
  world: World,
  plates: Plate[],
  poses?: "all" | number,
  motion: true | number[] | false = true,
) {
  const { data, attribute } = world.plates;
  for (let p = 0; p < PLATE_SIM_MAX_PLATES; p++) {
    const plate = plates[p];
    if (poses === "all" || poses === p) {
      data.set(plate ? plate.rotation : [0, 0, 0, 1], p * 12);
      attribute.addUpdateRange(p * 12, 4);
    }
    if (motion === true || (motion !== false && motion.includes(p))) {
      data.set(plate?.active ? [...plate.spin, 1] : [0, 0, 0, 0], p * 12 + 4);
      data.set(plate?.active ? [...plate.load, 0] : [0, 0, 0, 0], p * 12 + 8);
      attribute.addUpdateRange(p * 12 + 4, 8);
    }
    if (poses === "all" || !world.uniforms.mantleEnabled.value)
      world.plateFlow.data.set(plate?.active ? [...plate.flow, 0] : [0, 0, 0, 0], p * 4);
  }
  if (poses !== undefined || motion !== false) attribute.needsUpdate = true;
  if (poses === "all" || !world.uniforms.mantleEnabled.value)
    world.plateFlow.attribute.needsUpdate = true;
  if (poses === "all" && motion === true) world.plates.cpuCurrent = true;
}
