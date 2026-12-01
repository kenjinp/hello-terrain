import type { WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_MAX_PLATES } from "../constants";
import { randomDirection } from "../random";
import type { Clock, Dice, Plate } from "../types";
import type { World } from "../world";
import type { Census } from "./census";
import { newSpin, uploadPlates } from "./motion";

/**
 * Rifting: every 50 to 140 million years the largest plate splits in two,
 * provided it covers at least a tenth of the planet, and the halves head off
 * in new directions.
 *
 * The cut is a plane through the plate's anchor, facing a random way. The
 * new plate starts exactly where its parent is, so its crust keeps the rest
 * positions it already has; only the plate number changes, which is what
 * `splitPass` does on the GPU.
 */
export function riftLargestPlate(
  world: World,
  renderer: WebGPURenderer,
  splitPass: unknown,
  plates: Plate[],
  census: Census,
  totals: Uint32Array,
  clock: Clock,
  dice: Dice,
) {
  let largest = -1;
  let largestArea = 0;
  for (const { index, area } of census.counts) {
    if (area > largestArea) {
      largestArea = area;
      largest = index;
    }
  }
  if (clock.time < clock.nextSplit || largest < 0 || largestArea <= world.cellCount * 0.1) return;
  clock.nextSplit = clock.time + 50 + dice.next() * 90;
  let free = plates.findIndex((plate) => !plate.active);
  if (free < 0 && plates.length < PLATE_SIM_MAX_PLATES) free = plates.length;
  if (free < 0) return;

  const parent = plates[largest];
  const side = randomDirection(dice);
  const a = parent.anchor;
  const d = side[0] * a[0] + side[1] * a[1] + side[2] * a[2];
  const normal: [number, number, number] = [
    side[0] - a[0] * d,
    side[1] - a[1] * d,
    side[2] - a[2] * d,
  ];
  const size = Math.hypot(...normal) || 1;
  normal[0] /= size;
  normal[1] /= size;
  normal[2] /= size;
  // Each half gets an anchor on its own side of the cut.
  const shifted = (sign: number): [number, number, number] => {
    const v = [
      a[0] + normal[0] * sign * 0.3,
      a[1] + normal[1] * sign * 0.3,
      a[2] + normal[2] * sign * 0.3,
    ];
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  plates[free] = {
    active: true,
    rotation: [...parent.rotation],
    anchor: shifted(1),
    ...newSpin(dice),
  };
  parent.anchor = shifted(-1);
  Object.assign(parent, newSpin(dice));
  // The slot may have belonged to a retired plate: start its census afresh.
  clock.lastCounters.set([totals[free * 3], totals[free * 3 + 1], totals[free * 3 + 2]], free * 3);

  const { splitFrom, splitTo, splitNormal, splitOffset } = world.uniforms;
  splitFrom.value = largest + 1;
  splitTo.value = free + 1;
  splitNormal.value.set(normal[0], normal[1], normal[2]);
  splitOffset.value = 0;
  uploadPlates(world, plates);
  renderer.compute(splitPass as never);
}
