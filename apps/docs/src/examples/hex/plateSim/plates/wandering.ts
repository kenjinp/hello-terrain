import type { Clock, Dice, Plate } from "../types";
import { newSpin, weldedTo } from "./motion";

/**
 * Wandering: every 25 to 75 million years one plate, picked at random,
 * changes heading, as slabs pull and the mantle shifts. Plates welded to it
 * change with it.
 */
export function changeCourse(plates: Plate[], clock: Clock, dice: Dice) {
  if (clock.time < clock.nextTurn) return;
  clock.nextTurn = clock.time + 25 + dice.next() * 50;
  const moving = plates.filter((plate) => plate.active);
  if (moving.length === 0) return;
  // Plates welded to the one picked turn with it, so the weld holds.
  const heading = newSpin(dice);
  for (const plate of weldedTo(plates, moving[Math.floor(dice.next() * moving.length)]))
    Object.assign(plate, heading, { spin: [...heading.spin] });
}
