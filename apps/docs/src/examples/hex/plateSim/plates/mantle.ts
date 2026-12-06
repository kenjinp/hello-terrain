import type { Clock, Dice, Plate } from "../types";
import { newFlow } from "./motion";

/** How long the mantle takes to settle into a new flow, in million years. */
const SHIFT_YEARS = 20;

/**
 * Mantle: the flow beneath each plate, which is what a plate drifts with
 * when nothing else is acting on it.
 *
 * Every 25 to 75 million years the flow under one plate, picked at random,
 * starts to shift to a new heading, and eases there over 20 million years
 * or so. The plate follows as fast as the other forces on it allow (see
 * `systems/plateReactions.ts`): one being pulled by a slab or held in a collision barely
 * notices.
 */
export function stirMantle(plates: Plate[], clock: Clock, dice: Dice, years: number) {
  if (clock.time >= clock.nextTurn) {
    clock.nextTurn = clock.time + 25 + dice.next() * 50;
    const moving = plates.filter((plate) => plate.active);
    if (moving.length > 0)
      moving[Math.floor(dice.next() * moving.length)].flowTarget = newFlow(dice).flow;
  }
  const share = Math.min(1, years / SHIFT_YEARS);
  for (const plate of plates) {
    if (!plate.active) continue;
    for (let k = 0; k < 3; k++) plate.flow[k] += (plate.flowTarget[k] - plate.flow[k]) * share;
  }
}
