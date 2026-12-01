import type { Clock, Dice, Plate } from "../types";
import { newSpin } from "./motion";

/**
 * Wandering: every 25 to 75 million years one plate, picked at random,
 * changes heading, as slabs pull and the mantle shifts.
 */
export function changeCourse(plates: Plate[], clock: Clock, dice: Dice) {
  if (clock.time < clock.nextTurn) return;
  clock.nextTurn = clock.time + 25 + dice.next() * 50;
  const moving = plates.filter((plate) => plate.active);
  if (moving.length > 0)
    Object.assign(moving[Math.floor(dice.next() * moving.length)], newSpin(dice));
}
