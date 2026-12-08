import type { WebGPURenderer } from "three/webgpu";
import {
  CONTINENT_DRAG,
  COUNTER_PAIRS,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_PLATES,
} from "../constants";
import type { MergePlate } from "../systems/mergePlate";
import type { Clock, Plate } from "../types";
import type { World } from "../world";
import type { Census } from "./census";
import { uploadPlates } from "./motion";

/** A join shorter than this does not make two plates one, in km. */
const SHORTEST_JOIN_KM = 600;
/** Two plates moving against each other more slowly than this have stopped, in cm a year. */
const STOPPED = 0.4;
/** How long a join has to have been still before the plates are one, in million years. */
const SETS_IN_MYR = 40;

/**
 * Welding: two plates whose continents have collided and come to rest
 * against each other are one plate.
 *
 * A collision ends. The belt between the continents rises until it holds
 * the plates off (`forces.ts`), they stop closing, and the join between
 * them sets: the suture down the middle of the Urals has not moved in 250
 * million years. From then on there is one plate, driven by all the slabs
 * and all the mantle under both. Kept as two, each goes on gripping the
 * other across a join that neither can move, and both are slowed by it
 * for good.
 *
 * The GPU counts, for every pair of plates, the cells where the continent
 * of one presses on the continent of the other (`behaviours/subduction.ts`).
 * A pair with a long join that has moved hardly at all for 40 million
 * years is merged: the smaller plate's parcels are handed to the larger
 * (`systems/mergePlate.ts`), and its accounts with them.
 */
export function weldPlates(
  world: World,
  renderer: WebGPURenderer,
  mergePass: MergePlate,
  plates: Plate[],
  census: Census,
  totals: Uint32Array,
  clock: Clock,
  stepped: number,
  years: number,
) {
  const areas = new Map(census.counts.map((count) => [count.index, count]));
  let best: { a: number; b: number; cells: number } | null = null;
  for (let a = 0; a < PLATE_SIM_MAX_PLATES; a++) {
    for (let b = a + 1; b < PLATE_SIM_MAX_PLATES; b++) {
      const pair = a * PLATE_SIM_MAX_PLATES + b;
      const at = COUNTER_PAIRS + pair;
      const cells = ((totals[at] - clock.lastCounters[at]) >>> 0) / stepped;
      clock.lastCounters[at] = totals[at];
      const first = plates[a];
      const second = plates[b];
      const still =
        first?.active &&
        second?.active &&
        cells * world.cellKm >= SHORTEST_JOIN_KM &&
        Math.hypot(...first.spin.map((s, k) => s - second.spin[k])) * PLANET_RADIUS_KM * 0.1 <
          STOPPED;
      clock.joinHeld[pair] = still ? clock.joinHeld[pair] + years : 0;
      if (clock.joinHeld[pair] >= SETS_IN_MYR && (!best || cells > best.cells))
        best = { a, b, cells };
    }
  }
  // One pair at a time: the census the rest were judged from is stale after a merge.
  if (!best) return;
  const one = areas.get(best.a);
  const other = areas.get(best.b);
  if (!one || !other) return;
  const [kept, gone] = one.area >= other.area ? [one, other] : [other, one];
  const hold = (count: typeof one) => count.area + (CONTINENT_DRAG - 1) * count.continent;
  const share = hold(gone) / Math.max(hold(kept) + hold(gone), 1);
  const blend = (a: number[], b: number[]) => {
    for (let k = 0; k < 3; k++) a[k] += (b[k] - a[k]) * share;
  };
  // The mantle under both now drives the one plate.
  blend(kept.plate.flow, gone.plate.flow);
  blend(kept.plate.flowTarget, gone.plate.flowTarget);
  blend(kept.plate.spin, gone.plate.spin);
  kept.plate.strain = Math.max(kept.plate.strain, gone.plate.strain);
  kept.plate.weight = Math.max(kept.plate.weight ?? 0, gone.plate.weight ?? 0);
  kept.plate.owed = (kept.plate.owed ?? 0) + (gone.plate.owed ?? 0);
  gone.plate.owed = 0;
  gone.plate.active = false;
  for (let p = 0; p < PLATE_SIM_MAX_PLATES; p++) {
    clock.joinHeld[Math.min(p, gone.index) * PLATE_SIM_MAX_PLATES + Math.max(p, gone.index)] = 0;
    clock.joinHeld[Math.min(p, kept.index) * PLATE_SIM_MAX_PLATES + Math.max(p, kept.index)] = 0;
  }
  clock.welds++;
  // The pass reads both rotations, so the plate that is going keeps its
  // row until it has run.
  mergePass.run(renderer, gone.index, kept.index);
  uploadPlates(world, plates);
}
