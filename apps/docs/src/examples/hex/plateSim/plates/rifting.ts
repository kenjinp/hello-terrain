import { readSettledColumns } from "../readback";
import type { WebGPURenderer } from "three/webgpu";
import {
  CONTINENT_MIN,
  COUNTERS_PER_PLATE,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_HOTSPOTS,
  PLATE_SIM_MAX_PLATES,
  PLATE_SIM_MAX_RATE,
} from "../constants";
import { unpackDirectionCpu } from "../crust";
import { randomDirection } from "../random";
import type { Clock, Dice, Plate } from "../types";
import type { World } from "../world";
import type { Census } from "./census";
import { uploadPlates } from "./motion";

type Vec3 = [number, number, number];

/** The planet's surface, in millions of square km. */
const PLANET_AREA = (4 * Math.PI * PLANET_RADIUS_KM * PLANET_RADIUS_KM) / 1e6;
/** A plate smaller than this share of the planet does not rift, however strained. */
const SMALLEST_TO_RIFT = 0.08;
/** A hotspot under a continent draws the rift to within this of itself (km). */
const PLUME_DRAW_KM = 450;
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
 * Strain: what brings a plate to the point of tearing. It builds from three
 * things and a plate rifts when it reaches 1:
 *
 * - Heat trapped under a big continent. Continent insulates the mantle
 *   beneath it, so a supercontinent sits on a growing swell: one a tenth of
 *   the planet's surface is ready in about 250 million years, smaller ones
 *   in proportion longer.
 * - Slabs pulling opposite ways. Trenches on two sides of a plate stretch
 *   it. What counts is the pull that cancels out: the trench there is, less
 *   the net pull that actually moves the plate.
 * - Sheer size. A plate covering a quarter of the planet strains under its
 *   own extent in about 500 million years.
 */
export function buildStrain(world: World, census: Census, years: number) {
  const cellArea = (world.cellKm * world.cellKm) / 1e6;
  for (const { plate, area, continent, trench, pull } of census.counts) {
    const insulation = (continent * cellArea) / (PLANET_AREA * 0.1) / 250;
    const stretch = Math.max(trench - Math.hypot(...pull), 0) / 10 / 200;
    const extent = (area * cellArea) / (PLANET_AREA * 0.25) / 500;
    plate.strain += (insulation + stretch + extent) * years;
  }
}

/**
 * Rifting: the most strained plate, once its strain reaches 1, splits in
 * two, and the mantle wells up along the tear and carries the halves apart
 * so that an ocean opens between them.
 *
 * Where to cut is chosen by looking at the plate's crust. Of a couple of
 * dozen planes through the plate's middle, the one kept leaves two halves of
 * similar size and either misses the plate's continents or splits them into
 * proper pieces; a cut that would shave a ribbon off a continent is never
 * taken. A cut that runs through a hotspot sitting under one of the plate's
 * continents is preferred: the plume has already weakened the crust there.
 * If no plane will do, the plate stays strained and tries again later.
 *
 * The new plate starts exactly where its parent is, so its crust keeps the
 * rest positions it already has; only the plate number changes, which is
 * what `splitPass` does on the GPU.
 */
export async function riftStrainedPlate(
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
  let largestArea = 0;
  let most = 1;
  for (const { index, area, plate } of census.counts) {
    if (area < world.cellCount * SMALLEST_TO_RIFT || plate.strain < most) continue;
    most = plate.strain;
    largestArea = area;
    largest = index;
  }
  if (largest < 0) return;
  let free = plates.findIndex((plate) => !plate.active);
  if (free < 0 && plates.length < PLATE_SIM_MAX_PLATES) free = plates.length;
  if (free < 0) return;
  // Whatever happens next, do not look again for a while.
  clock.nextSplit = clock.time + 20;

  // The plate's crust, as rest positions, and which of it is continent.
  const [rest, crust] = await Promise.all([
    readSettledColumns(world.rest, renderer),
    readSettledColumns(world.crust, renderer),
  ]);
  const stride = Math.max(1, Math.floor(largestArea / 40000));
  const points: number[] = [];
  const continental: boolean[] = [];
  let seen = 0;
  for (let slot = 0; slot < world.slotCount; slot++) {
    if (Math.round(rest[slot * 4 + 3]) !== largest + 1) continue;
    if (seen++ % stride !== 0) continue;
    points.push(...unpackDirectionCpu(rest[slot * 4], rest[slot * 4 + 1]));
    continental.push(crust[slot * 4] > CONTINENT_MIN);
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

  // Lit hotspots under this plate's continents, in its rest frame.
  const parentNow = plates[largest];
  // Transitional dependency of the legacy CPU cut selection. Pose evolution
  // is already GPU-owned; this read must disappear with GPU fracture selection.
  // Read only when a rift candidate actually needs a material/world transform.
  const source = new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute));
  parentNow.rotation = Array.from(
    source.subarray(largest * 12, largest * 12 + 4),
  ) as Plate["rotation"];
  const back = [
    -parentNow.rotation[0],
    -parentNow.rotation[1],
    -parentNow.rotation[2],
    parentNow.rotation[3],
  ];
  const near = Math.cos(PLUME_DRAW_KM / PLANET_RADIUS_KM);
  const plumes: Vec3[] = [];
  for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
    const [x, y, z, lit] = world.hotspots.data.subarray(h * 4, h * 4 + 4);
    if (lit < 0.5) continue;
    const at = turned(back, [x, y, z]);
    for (let n = 0; n < count; n++) {
      if (!continental[n]) continue;
      if (points[n * 3] * at[0] + points[n * 3 + 1] * at[1] + points[n * 3 + 2] * at[2] > near) {
        plumes.push(at);
        break;
      }
    }
  }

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
    let draw = 0;
    for (const at of plumes) {
      const off = Math.abs(at[0] * normal[0] + at[1] * normal[1] + at[2] * normal[2]);
      draw = Math.max(draw, 1 - Math.min(off / Math.sin(PLUME_DRAW_KM / PLANET_RADIUS_KM), 1));
    }
    const score = balance + draw * 0.4 + dice.next() * 0.1;
    if (!best || score > best.score)
      best = { normal, score, anchors: [normalised(sums[0]), normalised(sums[1])] };
  }
  if (!best) return;

  // The mantle wells up along the tear and flows away from it on both
  // sides, give or take; the halves start out drifting with it.
  const parent = plates[largest];
  const middleNow = turned(parent.rotation, middle);
  const normalNow = turned(parent.rotation, best.normal);
  const opening = cross(middleNow, normalNow);
  const flowFor = (
    sign: number,
  ): Pick<Plate, "spin" | "load" | "flow" | "flowTarget" | "strain"> => {
    const sway = randomDirection(dice);
    const axis = normalised([
      opening[0] * sign + sway[0] * 0.4,
      opening[1] * sign + sway[1] * 0.4,
      opening[2] * sign + sway[2] * 0.4,
    ]);
    const pace = PLATE_SIM_MAX_RATE * (0.3 + 0.3 * dice.next());
    const flow: Vec3 = [axis[0] * pace, axis[1] * pace, axis[2] * pace];
    return { spin: [...flow], load: [0, 0, 0], flow, flowTarget: [...flow], strain: 0 };
  };
  plates[free] = {
    active: true,
    rotation: [...parent.rotation],
    anchor: best.anchors[1],
    ...flowFor(1),
  };
  parent.anchor = best.anchors[0];
  Object.assign(parent, flowFor(-1));
  // The slot may have belonged to a retired plate: start its census afresh.
  for (let k = 0; k < COUNTERS_PER_PLATE; k++)
    clock.lastCounters[free * COUNTERS_PER_PLATE + k] = totals[free * COUNTERS_PER_PLATE + k];

  const { splitFrom, splitTo, splitNormal, splitOffset } = world.uniforms;
  splitFrom.value = largest + 1;
  splitTo.value = free + 1;
  splitNormal.value.set(best.normal[0], best.normal[1], best.normal[2]);
  splitOffset.value = 0;
  uploadPlates(world, plates, free, [largest, free]);
  renderer.compute(splitPass as never);
  world.rest.cpuCurrent = false;
  world.crust.cpuCurrent = false;
  clock.nextSplit = clock.time + 20;
}
