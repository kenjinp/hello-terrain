import type { WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_MAX_PLATES, PLATE_SIM_MAX_RATE } from "../constants";
import { CONTINENT } from "../crust";
import { randomDirection } from "../random";
import type { Clock, Dice, Plate } from "../types";
import type { World } from "../world";
import type { Census } from "./census";
import { uploadPlates, weldedTo } from "./motion";

type Vec3 = [number, number, number];

/** A plate rests this long after it formed or last split before it can rift (million years). */
const RIFT_REST_YEARS = 180;
/** Cuts tried per rift; the best is kept. */
const CANDIDATE_CUTS = 24;
/** A cut must leave each half at least this share of the plate. */
const SMALLEST_HALF = 0.25;
/** A cut may trim this share of the plate's continent, or split it properly, but nothing between. */
const TRIM = 0.04;
const PROPER_SPLIT = 0.3;

const normalised = (v: number[]): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Turn a rest position by a plate's rotation (x, y, z, w). */
const turned = (q: number[], v: Vec3): Vec3 => {
  const u: Vec3 = [q[0], q[1], q[2]];
  const t = cross(u, v).map((c) => c * 2) as Vec3;
  const s = cross(u, t);
  return [v[0] + q[3] * t[0] + s[0], v[1] + q[3] * t[1] + s[1], v[2] + q[3] * t[2] + s[2]];
};

/**
 * Rifting: every 80 to 200 million years the largest rested plate splits in
 * two, provided it covers at least a tenth of the planet, and the halves
 * pull apart so that an ocean opens between them.
 *
 * Where to cut is chosen by looking at the plate's crust. Of a couple of
 * dozen planes through the plate's middle, the one kept leaves two halves of
 * similar size and either misses the plate's continents or splits them into
 * proper pieces; a cut that would shave a ribbon off a continent is never
 * taken. If no plane manages that, the plate is left alone until next time.
 *
 * The new plate starts exactly where its parent is, so its crust keeps the
 * rest positions it already has; only the plate number changes, which is
 * what `splitPass` does on the GPU. Plates welded to the parent go with
 * whichever half they are on, so a rift does not also shear old sutures.
 */
export async function riftLargestPlate(
  world: World,
  renderer: WebGPURenderer,
  splitPass: unknown,
  plates: Plate[],
  census: Census,
  totals: Uint32Array,
  clock: Clock,
  dice: Dice,
) {
  if (clock.time < clock.nextSplit) return;
  let largest = -1;
  let largestArea = world.cellCount * 0.1;
  for (const { index, area, plate } of census.counts) {
    if (clock.time - (plate.restedSince ?? -RIFT_REST_YEARS) < RIFT_REST_YEARS) continue;
    if (area > largestArea) {
      largestArea = area;
      largest = index;
    }
  }
  if (largest < 0) return;
  let free = plates.findIndex((plate) => !plate.active);
  if (free < 0 && plates.length < PLATE_SIM_MAX_PLATES) free = plates.length;
  if (free < 0) return;
  // Whatever happens next, do not look again for a while.
  clock.nextSplit = clock.time + 20;

  // The plate's crust, as rest positions, and which of it is continent.
  const [restBytes, crustBytes] = await Promise.all([
    renderer.getArrayBufferAsync(world.rest.attributes[0]),
    renderer.getArrayBufferAsync(world.crust.attributes[0]),
  ]);
  const rest = new Float32Array(restBytes);
  const crust = new Float32Array(crustBytes);
  const stride = Math.max(1, Math.floor(largestArea / 40000));
  const points: number[] = [];
  const continental: boolean[] = [];
  let seen = 0;
  for (let slot = 0; slot < world.slotCount; slot++) {
    if (Math.round(rest[slot * 4 + 3]) !== largest + 1) continue;
    if (seen++ % stride !== 0) continue;
    points.push(rest[slot * 4], rest[slot * 4 + 1], rest[slot * 4 + 2]);
    continental.push(Math.floor(crust[slot * 4 + 1] + 0.25) === CONTINENT);
  }
  const count = continental.length;
  if (count < 16) return;
  const sum = [0, 0, 0];
  let continentCount = 0;
  for (let n = 0; n < count; n++) {
    sum[0] += points[n * 3];
    sum[1] += points[n * 3 + 1];
    sum[2] += points[n * 3 + 2];
    if (continental[n]) continentCount++;
  }
  const middle = normalised(sum);

  // Try planes through the middle, turned a step at a time.
  const across = normalised(cross(middle, randomDirection(dice) as Vec3));
  const along = cross(middle, across);
  let best: { normal: Vec3; score: number; anchors: [Vec3, Vec3] } | null = null;
  for (let c = 0; c < CANDIDATE_CUTS; c++) {
    const angle = (c / CANDIDATE_CUTS) * Math.PI;
    const normal: Vec3 = [
      across[0] * Math.cos(angle) + along[0] * Math.sin(angle),
      across[1] * Math.cos(angle) + along[1] * Math.sin(angle),
      across[2] * Math.cos(angle) + along[2] * Math.sin(angle),
    ];
    let far = 0;
    let farContinent = 0;
    const sums = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (let n = 0; n < count; n++) {
      const x = points[n * 3];
      const y = points[n * 3 + 1];
      const z = points[n * 3 + 2];
      const side = x * normal[0] + y * normal[1] + z * normal[2] > 0 ? 1 : 0;
      far += side;
      if (continental[n]) farContinent += side;
      sums[side][0] += x;
      sums[side][1] += y;
      sums[side][2] += z;
    }
    const balance = Math.min(far, count - far) / count;
    if (balance < SMALLEST_HALF) continue;
    const share =
      continentCount > count * 0.01
        ? Math.min(farContinent, continentCount - farContinent) / continentCount
        : 0;
    if (share > TRIM && share < PROPER_SPLIT) continue;
    const score = balance + dice.next() * 0.1;
    if (!best || score > best.score)
      best = { normal, score, anchors: [normalised(sums[0]), normalised(sums[1])] };
  }
  if (!best) return;
  clock.nextSplit = clock.time + 80 + dice.next() * 120;

  // The halves pull apart across the cut, give or take.
  const parent = plates[largest];
  const group = weldedTo(plates, parent);
  const middleNow = turned(parent.rotation, middle);
  const normalNow = turned(parent.rotation, best.normal);
  const opening = cross(middleNow, normalNow);
  const spinFor = (sign: number): Pick<Plate, "spin" | "cruise"> => {
    const sway = randomDirection(dice);
    const axis = normalised([
      opening[0] * sign + sway[0] * 0.4,
      opening[1] * sign + sway[1] * 0.4,
      opening[2] * sign + sway[2] * 0.4,
    ]);
    const cruise = PLATE_SIM_MAX_RATE * (0.35 + 0.65 * dice.next());
    return { spin: [axis[0] * cruise, axis[1] * cruise, axis[2] * cruise], cruise };
  };
  const near = spinFor(-1);
  const farSide = spinFor(1);
  for (const plate of group) {
    if (plate === parent) continue;
    const where = turned(plate.rotation, plate.anchor);
    const side = where[0] * normalNow[0] + where[1] * normalNow[1] + where[2] * normalNow[2];
    Object.assign(plate, side > 0 ? farSide : near, { spin: [...(side > 0 ? farSide : near).spin] });
  }
  plates[free] = {
    active: true,
    rotation: [...parent.rotation],
    anchor: best.anchors[1],
    restedSince: clock.time,
    ...farSide,
  };
  parent.anchor = best.anchors[0];
  parent.restedSince = clock.time;
  Object.assign(parent, near, { spin: [...near.spin] });
  // The slot may have belonged to a retired plate: start its census afresh.
  clock.lastCounters.set([totals[free * 3], totals[free * 3 + 1], totals[free * 3 + 2]], free * 3);

  const { splitFrom, splitTo, splitNormal, splitOffset } = world.uniforms;
  splitFrom.value = largest + 1;
  splitTo.value = free + 1;
  splitNormal.value.set(best.normal[0], best.normal[1], best.normal[2]);
  splitOffset.value = 0;
  uploadPlates(world, plates);
  renderer.compute(splitPass as never);
}
