import type { WebGPURenderer } from "three/webgpu";
import type { Clock, Dice, Plate } from "../types";
import type { World } from "../world";
import { takeCensus } from "./census";
import { settleLedger } from "./ledger";
import { stirMantle } from "./mantle";
import { uploadPlates } from "./motion";
import { buildStrain, riftStrainedPlate } from "./rifting";

/**
 * Let the plates react to what has happened to their crust.
 *
 * Reads the per-plate totals back from the GPU, which takes a frame or so,
 * then: prescribed mantle forcing shifts, the diagnostic ledger updates,
 * strain builds, and a plate strained past its limit rifts. Force balance
 * already runs on GPU after each physical step. This remaining CPU bridge
 * must be replaced before the GPU-only migration is complete.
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
  const years = Math.max(clock.time - clock.lastBalance, 0);
  clock.lastBalance = clock.time;

  const census = takeCensus(totals, plates, clock, stepped);
  clock.landShare = census.landCells / world.cellCount;
  // A scenario can switch any of the plates' own behaviours off (see `Dynamics`).
  if (clock.dynamics.mantle) stirMantle(plates, clock, dice, years);
  settleLedger(world, census, clock, stepped);
  if (clock.dynamics.rifting) {
    buildStrain(world, census, years);
    await riftStrainedPlate(world, renderer, splitPass, plates, census, totals, clock, dice);
  }
  uploadPlates(world, plates, undefined, false);
}
