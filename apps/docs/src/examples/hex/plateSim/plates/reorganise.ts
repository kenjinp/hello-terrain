import type { WebGPURenderer } from "three/webgpu";
import type { Clock, Dice, Plate } from "../types";
import type { World } from "../world";
import { takeCensus } from "./census";
import { riftLargestPlate } from "./rifting";
import { changeCourse } from "./wandering";
import { weldCollidingPlates } from "./welding";

/**
 * Let the plates react to what has happened to their crust.
 *
 * Reads the per-plate totals back from the GPU, which takes a frame or so,
 * then runs each plate behaviour in turn. Meant to be called a few times a
 * second, one call at a time.
 */
export async function reorganisePlates(
  world: World,
  renderer: WebGPURenderer,
  splitPass: unknown,
  plates: Plate[],
  clock: Clock,
  dice: Dice,
) {
  const stepped = clock.steps - clock.stepsAtLastRead;
  if (stepped <= 0) return;
  const totals = new Uint32Array(await renderer.getArrayBufferAsync(world.counters.attribute));
  clock.stepsAtLastRead = clock.steps;

  const census = takeCensus(totals, plates, clock, stepped);
  weldCollidingPlates(census, dice);
  changeCourse(plates, clock, dice);
  clock.landShare = census.landCells / world.cellCount;
  await riftLargestPlate(world, renderer, splitPass, plates, census, totals, clock, dice);
}
