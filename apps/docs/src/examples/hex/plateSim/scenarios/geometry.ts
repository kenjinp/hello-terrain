import { CRUST_KM_PER_HEIGHT, LAND_METRES, PLANET_RADIUS_KM } from "../constants";
import type { Column, Snapshot } from "../types";

/**
 * The test bench every scenario is set up on.
 *
 * The planet is cut into two plates along one great circle, and everything
 * of interest is put where that circle crosses the equator, at the point
 * the windows look down on. Places near it are given flat-map style, in km:
 * `x` across the boundary (negative on plate 0, positive on plate 1) and
 * `north` along it. Away from that point the plates do whatever the
 * geometry makes them do; nothing there is looked at.
 */
export type V = [number, number, number];
const R = PLANET_RADIUS_KM;

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scaled = (a: V, by: number): V => [a[0] * by, a[1] * by, a[2] * by];
const unit = (a: V): V => scaled(a, 1 / Math.hypot(...a));

/**
 * Where the bench is: its middle, and which way is north and east there.
 * Chosen to be nowhere in particular. The grid is an octahedron folded
 * flat, and a boundary laid along one of its edges, or a bench on one of
 * its corners, would be testing the grid's seams rather than the feature.
 */
export const CENTRE: V = unit([0.45, -0.75, 0.48]);
const towardsNorth: V = [0.3, 0.35, 0.89];
export const NORTH: V = unit(
  [0, 1, 2].map((k) => towardsNorth[k] - CENTRE[k] * dot(towardsNorth, CENTRE)) as V,
);
export const EAST: V = cross(NORTH, CENTRE);

/** The place `x` km across the boundary and `north` km along it. */
export const place = (x: number, north = 0): V => {
  const lon = x / R;
  const lat = north / R;
  const e = Math.cos(lat) * Math.sin(lon);
  const c = Math.cos(lat) * Math.cos(lon);
  const n = Math.sin(lat);
  return [0, 1, 2].map((k) => EAST[k] * e + CENTRE[k] * c + NORTH[k] * n) as V;
};
/** And back: where a direction is on the bench. */
export const whereIs = (d: V) => ({
  x: Math.atan2(dot(d, EAST), dot(d, CENTRE)) * R,
  north: Math.asin(Math.max(-1, Math.min(1, dot(d, NORTH)))) * R,
});
/** Which of the two plates a direction is on. */
export const plateOf = (d: V) => (dot(d, EAST) < 0 ? 0 : 1);

/** Radians per million years for a speed in cm per year at the bench. */
export const spinFor = (cmPerYear: number) => (cmPerYear * 10) / R;
/** A plate turning so that it moves east over the bench at `cmPerYear`. */
export const eastward = (cmPerYear: number): V => scaled(NORTH, spinFor(cmPerYear));
/** Two plates closing at the bench at a total of `cmPerYear`; negative to part. */
export const closing = (cmPerYear: number): { spin: V }[] => [
  { spin: eastward(cmPerYear / 2) },
  { spin: eastward(-cmPerYear / 2) },
];
/** Two plates sliding past each other along the boundary at a total of `cmPerYear`. */
export const sliding = (cmPerYear: number): { spin: V }[] => [
  { spin: scaled(EAST, spinFor(cmPerYear / 2)) },
  { spin: scaled(EAST, -spinFor(cmPerYear / 2)) },
];
/** How fast two plates are closing at the bench, km per million years (negative: parting). */
export const closingRate = (spins: V[]) => (dot(spins[0], NORTH) - dot(spins[1], NORTH)) * R;

/** One sample along a line over the planet. */
export type Sample = Column & { x: number; north: number };

/** Samples along a line across the boundary, every half cell. */
export function across(snapshot: Snapshot, from: number, to: number, north = 0): Sample[] {
  const step = snapshot.cellKm / 2;
  const samples: Sample[] = [];
  for (let x = from; x <= to; x += step)
    samples.push({ ...snapshot.at(place(x, north)), x, north });
  return samples;
}
/** Samples along a line parallel to the boundary, every half cell. */
export function along(snapshot: Snapshot, x: number, from: number, to: number): Sample[] {
  const step = snapshot.cellKm / 2;
  const samples: Sample[] = [];
  for (let north = from; north <= to; north += step)
    samples.push({ ...snapshot.at(place(x, north)), x, north });
  return samples;
}

/**
 * The same line, but each sample is the average over a band `halfWidth` km
 * to either side of it along the boundary: what a geologist would draw as
 * the typical cross-section. Yes-or-no values go by the majority, and the
 * plate is the one on the line itself.
 */
export function profile(snapshot: Snapshot, from: number, to: number, halfWidth = 450): Sample[] {
  const step = snapshot.cellKm / 2;
  const norths: number[] = [0];
  for (let north = snapshot.cellKm; north <= halfWidth; north += snapshot.cellKm)
    norths.push(north, -north);
  const samples: Sample[] = [];
  for (let x = from; x <= to; x += step) {
    const columns = norths.map((north) => snapshot.at(place(x, north)));
    const average = (pick: (column: Column) => number) => mean(columns.map(pick));
    samples.push({
      x,
      north: 0,
      plate: columns[0].plate,
      continent: average((c) => (c.continent ? 1 : 0)) > 0.5,
      land: average((c) => (c.land ? 1 : 0)) > 0.5,
      elevation: average((c) => c.elevation),
      crustKm: average((c) => c.crustKm),
      sediment: average((c) => c.sediment),
      volcanic: average((c) => c.volcanic),
      age: average((c) => c.age),
      squeeze: average((c) => c.squeeze),
      heat: average((c) => c.heat),
    });
  }
  return samples;
}

/** Stretches of a line where something holds, as [start, end] in km along it. */
export function runs(
  samples: Sample[],
  holds: (sample: Sample) => boolean,
  key: "x" | "north" = "x",
): [number, number][] {
  const found: [number, number][] = [];
  let start: number | null = null;
  let last = 0;
  for (const sample of samples) {
    if (holds(sample)) {
      if (start === null) start = sample[key];
      last = sample[key];
    } else if (start !== null) {
      found.push([start, last]);
      start = null;
    }
  }
  if (start !== null) found.push([start, last]);
  return found;
}
/** Total length of those stretches, counting each sample as its own half cell. */
export const lengthOf = (found: [number, number][], step: number) =>
  found.reduce((sum, [a, b]) => sum + Math.abs(b - a) + step, 0);

export const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : Number.NaN;
export const between = (samples: Sample[], from: number, to: number) =>
  samples.filter((s) => s.x >= from && s.x <= to);

/** Added territory between the trench and the advected original continent
 * edge. Exclude one cell beside the old edge so its pre-existing root
 * cannot satisfy the welded-island check. The current coastline is not
 * the old edge: using it would exclude the newly accreted continent.
 */
export function accretedStrip(
  samples: Sample[],
  boundary: number,
  originalEdge: number,
  cellKm: number,
) {
  const added = between(samples, boundary, originalEdge - cellKm);
  return {
    widthKm: originalEdge - boundary,
    rootKm: added.length ? Math.max(...added.map((sample) => sample.crustKm)) : Number.NaN,
  };
}

/** Where along a line the plate changes, in km. */
export function boundaries(samples: Sample[]): number[] {
  const found: number[] = [];
  for (let k = 1; k < samples.length; k++) {
    if (samples[k].plate !== samples[k - 1].plate && samples[k].plate >= 0)
      found.push((samples[k].x + samples[k - 1].x) / 2);
  }
  return found;
}

/**
 * How much of the sea floor that should have gone down a trench went down
 * on plate 0's side. Where the two plates part, on the far side of the
 * planet, each gains the same; where they close, only the one that goes
 * under loses. So the difference in what the two have gained is the area
 * swallowed: 1 if plate 0 went under everywhere, -1 if plate 1 did.
 */
export function swallowedShare(start: Snapshot, end: Snapshot, closingKmPerMyr: number): number {
  const count = (snapshot: Snapshot) => {
    const cells = [0, 0];
    snapshot.forEachCell((column) => {
      if (column.plate === 0 || column.plate === 1) cells[column.plate]++;
    });
    return cells;
  };
  const before = count(start);
  const after = count(end);
  // The closing speed falls off towards the poles of the turning, as the cosine of latitude.
  const expected = (closingKmPerMyr * (end.time - start.time) * 2 * R) / end.cellAreaKm2;
  return (after[1] - before[1] - (after[0] - before[0])) / Math.max(expected, 1e-9);
}

/** A parcel's rock as one thickness: continental crust plus sediment, in the simulation's own unit. */
export const rockOf = (column: Column) =>
  column.crustKm / CRUST_KM_PER_HEIGHT + column.sediment / LAND_METRES;

/** Totals over the planet, or over the part of it a test cares about. */
export function totals(
  snapshot: Snapshot,
  inside: (x: number, north: number, column: Column) => boolean = () => true,
) {
  const sum = { cells: 0, rock: 0, crust: 0, sediment: 0, volcanic: 0, continent: 0, land: 0 };
  snapshot.forEachCell((column, direction) => {
    const { x, north } = whereIs(direction);
    if (!inside(x, north, column)) return;
    sum.cells++;
    sum.rock += rockOf(column);
    sum.crust += column.crustKm / CRUST_KM_PER_HEIGHT;
    sum.sediment += column.sediment / LAND_METRES;
    sum.volcanic += column.volcanic / LAND_METRES;
    if (column.continent) sum.continent++;
    if (column.land) sum.land++;
  });
  return sum;
}
