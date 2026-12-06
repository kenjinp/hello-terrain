import { captureStrayPieces } from "./pieces";
import { settleArcs } from "./arcs";
import { settleRivers } from "./rivers";
import { rankPlates } from "./buoyancy";
import type { WebGPURenderer } from "three/webgpu";
import type { Clock, Dice, Plate } from "../types";
import type { World } from "../world";
import { takeCensus } from "./census";
import { type ForceTuning, balanceForces } from "./forces";
import { settleLedger } from "./ledger";
import { stirMantle } from "./mantle";
import { uploadPlates } from "./motion";
import { buildStrain, riftStrainedPlate } from "./rifting";

/**
 * Let the plates react to what has happened to their crust.
 *
 * Reads the per-plate totals back from the GPU, which takes a frame or so,
 * then: the mantle shifts, each plate's speed is set by the forces on it,
 * strain builds, and a plate strained past its limit rifts. Meant to be
 * called a few times a second, one call at a time.
 */
export async function reorganisePlates(
  world: World,
  renderer: WebGPURenderer,
  splitPass: unknown,
  capturePass: unknown,
  plates: Plate[],
  clock: Clock,
  dice: Dice,
  tuning: ForceTuning,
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
  settleLedger(census, clock, stepped);
  settleRivers(world, census, clock, stepped);
  settleArcs(world, census, clock, stepped);
  if (clock.dynamics.forces) balanceForces(world, census, tuning);
  if (clock.dynamics.rifting) {
    buildStrain(world, census, years);
    await riftStrainedPlate(world, renderer, splitPass, plates, census, totals, clock, dice);
  }
  rankPlates(plates);
  uploadPlates(world, plates);
  // After the upload: the capture pass needs each plate's rotation as it now is.
  await captureStrayPieces(world, renderer, capturePass, clock);
}
