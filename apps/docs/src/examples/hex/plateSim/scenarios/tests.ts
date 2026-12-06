import { hexCenter, hexLocate, hexNeighbors } from "@hello-terrain/hex";
import { CRUST_KM_PER_HEIGHT, LAND_METRES, SEDIMENT_METRES } from "../constants";
import type { ScenarioColumn, Snapshot } from "../types";
import {
  type Sample,
  type V,
  R,
  across,
  along,
  between,
  boundaries,
  closing,
  closingRate,
  lengthOf,
  mean,
  place,
  plateOf,
  profile,
  runs,
  eastward,
  sliding,
  swallowedShare,
  totals,
  whereIs,
} from "./geometry";
import type { Check, FeatureTest } from "./types";

/**
 * The feature tests: each of Earth's plate-tectonic features, set up alone
 * on the bench and held against numbers taken from the real planet.
 *
 * Every scenario is a planet of two plates meeting along one great circle
 * (see `geometry.ts`), with crust laid out in stripes that run the whole
 * length of the boundary, so that what happens at the bench is as near to a
 * flat tank experiment as a sphere allows. The targets are what the feature
 * looks like on Earth, not what the simulation does today: a failing check
 * is a finding, and stays in the list until the simulation meets it.
 */

// ---- Writing checks --------------------------------------------------------

const km = (value: number) => (Number.isFinite(value) ? `${Math.round(value)} km` : "none");
const metres = (value: number) =>
  Number.isFinite(value) ? `${(Math.round(value / 10) * 10).toLocaleString("en")} m` : "none";
const percent = (value: number) =>
  Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "none";
const times = (value: number) => (Number.isFinite(value) ? `${value.toFixed(2)}×` : "none");
const myr = (value: number) => (Number.isFinite(value) ? `${value.toFixed(0)} Myr` : "none");
const plain = (value: number) => (Number.isFinite(value) ? `${Math.round(value)}` : "none");

type Unit = (value: number) => string;
const within = (name: string, value: number, low: number, high: number, unit: Unit): Check => ({
  name,
  value: unit(value),
  target: `${unit(low)} to ${unit(high)}`,
  pass: Number.isFinite(value) && value >= low && value <= high,
});
const atMost = (name: string, value: number, high: number, unit: Unit): Check => ({
  name,
  value: unit(value),
  target: `at most ${unit(high)}`,
  pass: Number.isFinite(value) && value <= high,
});
const atLeast = (name: string, value: number, low: number, unit: Unit): Check => ({
  name,
  value: unit(value),
  target: `at least ${unit(low)}`,
  pass: Number.isFinite(value) && value >= low,
});
/** Two values that must both be in range: one for each side of something. */
const bothWithin = (
  name: string,
  a: number,
  b: number,
  low: number,
  high: number,
  unit: Unit,
): Check => ({
  name,
  value: `${unit(a)} and ${unit(b)}`,
  target: `${unit(low)} to ${unit(high)} each`,
  pass: [a, b].every((value) => Number.isFinite(value) && value >= low && value <= high),
});
const notModelled = (name: string, why: string): Check => ({
  name,
  value: "not measurable",
  target: why,
  pass: null,
});

// ---- Measuring -------------------------------------------------------------

const highest = (samples: Sample[], pick: (sample: Sample) => number) =>
  samples.reduce<Sample | null>(
    (best, s) => (best === null || pick(s) > pick(best) ? s : best),
    null,
  );
const maxOf = (samples: Sample[], pick: (sample: Sample) => number) =>
  samples.length ? Math.max(...samples.map(pick)) : Number.NaN;
const minOf = (samples: Sample[], pick: (sample: Sample) => number) =>
  samples.length ? Math.min(...samples.map(pick)) : Number.NaN;
const stepOf = (snapshot: Snapshot) => snapshot.cellKm / 2;
/** Width of the stretches of a line where something holds. */
const widthWhere = (samples: Sample[], step: number, holds: (sample: Sample) => boolean) =>
  lengthOf(runs(samples, holds), step);
/** The plate boundary nearest to where one is expected, or that place if there is none. */
const boundaryNear = (samples: Sample[], expected: number) =>
  boundaries(samples).reduce(
    (best, x) => (Math.abs(x - expected) < Math.abs(best - expected) ? x : best),
    Number.POSITIVE_INFINITY,
  );
const orElse = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
/** Where along a line something is centred, weighted by how much of it there is. */
const centreOf = (samples: Sample[], pick: (sample: Sample) => number) => {
  const weight = samples.reduce((sum, s) => sum + pick(s), 0);
  return weight > 0 ? samples.reduce((sum, s) => sum + s.x * pick(s), 0) / weight : Number.NaN;
};

/** How much deeper the deepest point by the boundary is than the open floor beyond it. */
function trenchDepth(section: Sample[], margin: number): number {
  const beside = between(section, margin - 250, margin + 50);
  const floor = between(section, margin - 1100, margin - 500);
  return mean(floor.map((s) => s.elevation)) - minOf(beside, (s) => s.elevation);
}
const trenchCheck = (section: Sample[], margin: number) =>
  within(
    "A trench runs along the boundary, deeper than the floor beside it",
    trenchDepth(section, margin),
    1500,
    5000,
    metres,
  );

/** What a volcanic arc looks like on a line across it: where its rock is centred and how wide. */
function arcOn(section: Sample[], margin: number, step: number) {
  const behind = between(section, margin - 100, margin + 900);
  const most = maxOf(behind, (s) => s.volcanic);
  if (!(most > 50)) return { distance: Number.NaN, width: Number.NaN, most: 0 };
  return {
    distance: centreOf(behind, (s) => s.volcanic) - margin,
    width: widthWhere(behind, step, (s) => s.volcanic > most * 0.2),
    most,
  };
}

const degrees = (value: number) => (Number.isFinite(value) ? `${value.toFixed(1)}°` : "none");
/** The angle of a drop of `metres` over `km`. */
const angleOf = (dropMetres: number, km: number) =>
  km > 0 ? (Math.atan(dropMetres / (km * 1000)) * 180) / Math.PI : Number.NaN;

/**
 * The shape of a continental margin, walked from the land out to sea.
 * `seaward` is a line of samples in that order. The shelf runs from the
 * shore to the shelf break, which is the first place the sea bed falls
 * away at more than one degree; the slope runs from there down to 3,000 m.
 * Samples are half a cell apart and averaged along the coast, so the fall
 * is taken over two of them: over one, a sample that is half shelf and
 * half slope reads as the deepest of the shelf.
 */
function marginShape(seaward: Sample[], step: number) {
  const none = {
    shoreAt: Number.NaN,
    shelf: Number.NaN,
    breakDepth: Number.NaN,
    shelfAngle: Number.NaN,
    slopeAngle: Number.NaN,
  };
  // The shore is where the land ends for good: just past the last land sample.
  let shore = -1;
  for (let k = 0; k < seaward.length; k++) if (seaward[k].elevation >= 0) shore = k;
  shore++;
  if (shore <= 0 || shore >= seaward.length - 1) return none;
  let edge = -1;
  for (let k = shore; k < seaward.length - 2; k++) {
    if (angleOf(seaward[k].elevation - seaward[k + 2].elevation, 2 * step) > 1) {
      edge = k;
      break;
    }
  }
  if (edge < 0) return { ...none, shoreAt: seaward[shore].x };
  const deep = seaward.findIndex((s, k) => k >= edge && s.elevation < -3000);
  const shelf = (edge - shore) * step;
  return {
    shoreAt: seaward[shore].x,
    shelf,
    breakDepth: -seaward[edge].elevation,
    shelfAngle: angleOf(-seaward[edge].elevation, shelf + step),
    slopeAngle:
      deep < 0
        ? Number.NaN
        : angleOf(seaward[edge].elevation - seaward[deep].elevation, (deep - edge) * step),
  };
}

/**
 * Every cell's rock (crust and sediment, in the simulation's unit) and where
 * it is on the bench. On a planet where nothing moves the cells of two
 * snapshots line up, so what each has gained or lost can be told apart.
 */
function rockByCell(snapshot: Snapshot) {
  const rock: number[] = [];
  const sediment: number[] = [];
  const xs: number[] = [];
  snapshot.forEachCell((column, direction) => {
    rock.push(column.crustKm / CRUST_KM_PER_HEIGHT + column.sediment / SEDIMENT_METRES);
    sediment.push(column.sediment / SEDIMENT_METRES);
    xs.push(whereIs(direction).x);
  });
  return { rock, sediment, xs };
}

/** Area of the ground above a height over the length of its edge: half the width of a typical patch of it, in km. */
function halfWidthAbove(snapshot: Snapshot, level: number, height: number): number {
  const cell = [0, 0];
  const around = new Int32Array(12);
  const centre: V = [0, 0, 0];
  let high = 0;
  let rim = 0;
  snapshot.forEachCell((column, direction) => {
    if (column.elevation < height) return;
    high++;
    hexLocate(direction[0], direction[1], direction[2], level, cell);
    const count = hexNeighbors(cell[0], cell[1], level, around);
    for (let k = 0; k < count; k++) {
      hexCenter(around[k * 2], around[k * 2 + 1], level, centre);
      if (snapshot.at(centre).elevation < height) {
        rim++;
        break;
      }
    }
  });
  return rim > 0 ? (snapshot.cellKm * high) / rim : 0;
}

// ---- Laying out crust ------------------------------------------------------

const SHELF_AGE = 100;
// 650 m of sediment: about what lies on Earth's sea floor, taken over all of it.
const seaFloor = (plate: number, age = SHELF_AGE, sediment = 650): ScenarioColumn => ({
  plate,
  age,
  sediment,
});
const lowland = (plate: number): ScenarioColumn => ({ plate, height: 300 });
/** Paint by position on the bench. */
const painted =
  (paint: (x: number, north: number, plate: number) => ScenarioColumn) =>
  (direction: V): ScenarioColumn => {
    const { x, north } = whereIs(direction);
    return paint(x, north, plateOf(direction));
  };

// ---- The tests -------------------------------------------------------------

const RIDGE_RATE = 6;
/**
 * A ridge is not a ruled line: it has the shape of the rift it began as
 * (`systems/splitPlate.ts`). Here it starts in three lengths, the outer two
 * set 150 km to either side of the middle one.
 */
const RIDGE_OFFSET = 150;
const ridgeAt = (north: number) => (Math.abs(north) > 600 ? Math.sign(north) * RIDGE_OFFSET : 0);
const ridge: FeatureTest = {
  id: "ridge",
  title: "Mid-ocean ridge",
  earth: "Mid-Atlantic Ridge, East Pacific Rise",
  about:
    "Two plates of old sea floor part at 6 cm a year for 40 million years, along a boundary that starts in three lengths set 150 km apart. New floor should be made in the gap, the same on both sides, youngest and shallowest at the ridge and deepening as it ages, and the three lengths of ridge should stay offset, joined by faults that make nothing.",
  years: 40,
  setup: {
    plates: closing(-RIDGE_RATE),
    paint: painted((x, north) => seaFloor(x < ridgeAt(north) ? 0 : 1, 120)),
  },
  window: { x: 0, north: 0, widthKm: 4500 },
  views: ["age", "elevation", "features"],
  judge({ end }) {
    const step = stepOf(end);
    const half = (RIDGE_RATE / 2) * 10;
    const section = profile(end, -2200, 2200);
    // Floor is either new (younger than the run) or what was laid out (120 older still).
    const made = section.filter((s) => s.age < end.time + 60);
    const line = across(end, -2200, 2200).filter((s) => s.age < end.time + 2);
    // The ridge is where the floor is newest: the middle of everything under 8 million years old.
    const youth = (s: Sample) => Math.max(0, 8 - s.age);
    const axis = orElse(centreOf(made, youth), 0);
    const west = minOf(made, (s) => s.x);
    const east = maxOf(made, (s) => s.x);
    const misfit = mean(line.map((s) => Math.abs(s.age - Math.abs(s.x - axis) / half)));
    const crest = maxOf(made, (s) => s.elevation);
    const fresh = line.filter((s) => s.age < 8);
    const aged = line.filter((s) => s.age > 28);
    // Where the ridge is, along 3,000 km of it.
    const crossings: number[] = [];
    for (let north = -1500; north <= 1500; north += end.cellKm) {
      crossings.push(orElse(centreOf(across(end, -600, 600, north), youth), 0));
    }
    // Everything well inside the gap the plates opened should be new.
    let inside = 0;
    let stranded = 0;
    end.forEachCell((column, direction) => {
      const { x, north } = whereIs(direction);
      if (Math.abs(north) > 1500 || Math.abs(x - axis) > half * end.time * 0.8) return;
      inside++;
      if (column.age > end.time + 2) stranded++;
    });
    return {
      section,
      marks: [{ x: axis, label: "ridge" }],
      checks: [
        bothWithin(
          "New sea floor on each side matches what the plates opened",
          axis - west,
          east - axis,
          half * end.time * 0.88 - step,
          half * end.time * 1.12 + step,
          km,
        ),
        atMost(
          "Age of the floor grows evenly away from the ridge (mean error)",
          misfit,
          Math.max(3, (1.5 * end.cellKm) / half),
          myr,
        ),
        atMost(
          "Old floor left stranded inside the new",
          stranded / Math.max(inside, 1),
          0.01,
          percent,
        ),
        within("Depth of the ridge crest", -crest, 2300, 2900, metres),
        within(
          "Floor 28 to 40 million years old lies deeper than floor under 8 by",
          mean(fresh.map((s) => s.elevation)) - mean(aged.map((s) => s.elevation)),
          1100,
          1700,
          metres,
        ),
        atMost(
          "No land or continental crust is made",
          widthWhere(section, step, (s) => s.land || s.continent),
          0,
          km,
        ),
        atLeast(
          "The ridge is broken into segments offset along transform faults",
          Math.max(...crossings) - Math.min(...crossings) - end.cellKm,
          100,
          km,
        ),
      ],
    };
  },
};

const ANDES_RATE = 7;
const andes: FeatureTest = {
  id: "andes",
  title: "Sea floor under a continent",
  earth: "Andes, Cascades, Sumatra",
  about:
    "Sea floor 60 million years old meets the edge of a continent at 7 cm a year for 40 million years. It should go under at a trench; a narrow, high range and a line of volcanoes should rise a few hundred km inland; sediment should be scraped off at the edge; the rest of the continent should stay as it was.",
  years: 40,
  setup: {
    plates: closing(ANDES_RATE),
    paint: painted((x, _n, plate) =>
      plate === 0 ? seaFloor(0, 60) : x <= 3500 ? lowland(1) : seaFloor(1),
    ),
  },
  window: { x: -1000, north: 0, widthKm: 4500 },
  views: ["elevation", "features", "volcanism"],
  judge({ start, end }) {
    const step = stepOf(end);
    const expected = -(ANDES_RATE / 2) * 10 * end.time;
    const section = profile(end, expected - 2000, expected + 3200);
    const margin = orElse(boundaryNear(section, expected), expected);
    const inland = (from: number, to: number) => between(section, margin + from, margin + to);
    const belt = inland(0, 1200);
    const crest = highest(belt, (s) => s.elevation);
    const arc = arcOn(section, margin, step);
    const incoming = mean(inland(-1100, -500).map((s) => s.sediment));
    // The wedge: how much thicker the crust at the very edge is than the
    // untouched interior.
    const wedge =
      maxOf(inland(-50, 90), (s) => s.crustKm) - mean(inland(1500, 2500).map((s) => s.crustKm));
    const before = totals(start);
    const after = totals(end);
    const height = crest?.elevation ?? Number.NaN;
    const width = widthWhere(belt, step, (s) => s.elevation > 1500);
    const root = maxOf(belt, (s) => s.crustKm);
    // The coast, walked from 400 km inland out to the trench.
    const coast = marginShape([...inland(-400, 400)].reverse(), step);
    return {
      section,
      marks: [{ x: margin, label: "boundary" }, ...(crest ? [{ x: crest.x, label: "crest" }] : [])],
      metrics: { "crest height": height, "range width": width, "thickest crust": root },
      checks: [
        within(
          "The sea floor goes under, not the continent (share of what was swallowed)",
          swallowedShare(start, end, ANDES_RATE * 10),
          0.85,
          1.1,
          percent,
        ),
        trenchCheck(section, margin),
        within("A narrow shelf off the coast, as on an active margin", coast.shelf, 5, 120, km),
        within("Height of the range (averaged along it)", height, 3000, 5500, metres),
        within("Width of the range above 1,500 m", width, 150, 700, km),
        within(
          "Crest stands this far inland of the boundary",
          (crest?.x ?? Number.NaN) - margin,
          100,
          500,
          km,
        ),
        within("Thickest crust under the range", root, 50, 75, km),
        within("Volcanoes sit this far inland of the boundary", arc.distance, 100, 400, km),
        // An arc that has broken off closes on its trench faster and loses a
        // cell of its forearc to it, so its line reads a cell wider.
        atMost("The volcanic line is this wide", arc.width, 300, km),
        atLeast(
          "Sediment scraped off thickens the crust at the plate's edge by",
          wedge,
          Math.max((incoming / 1000) * 3, 1),
          km,
        ),
        atMost(
          "The interior, 1,500 km and more inland, stays low",
          mean(inland(1500, 3000).map((s) => s.elevation)),
          800,
          metres,
        ),
        within("Area of continent kept", after.continent / before.continent, 0.97, 1.08, percent),
        within("Continental crust kept", after.crust / before.crust, 0.98, 1.06, percent),
      ],
    };
  },
};

const MARIANAS_RATE = 6;
const marianas: FeatureTest = {
  id: "island-arc",
  title: "Sea floor under sea floor",
  earth: "Marianas, Aleutians, Lesser Antilles",
  about:
    "Old sea floor (150 million years) meets young sea floor (30) at 6 cm a year for 40 million years. The old, heavy plate should go under at a trench, and a single line of volcanic islands should rise on the young plate behind it, with a new basin opening behind the islands.",
  years: 40,
  setup: {
    plates: closing(MARIANAS_RATE),
    // The arc breaking off to follow the trench is one of the plates' own behaviours.
    dynamics: { backArcs: true },
    paint: painted((_x, _n, plate) => seaFloor(plate, plate === 0 ? 150 : 30)),
  },
  window: { x: 0, north: 0, widthKm: 5000 },
  views: ["elevation", "features", "volcanism"],
  judge({ start, end }) {
    const step = stepOf(end);
    const reach = (MARIANAS_RATE / 2) * 10 * end.time;
    const section = profile(end, -reach - 1800, reach + 1800);
    // Whichever plate went under, the rest is measured on the one left on
    // top: distances below run from the boundary into the upper plate.
    const swallowed = swallowedShare(start, end, MARIANAS_RATE * 10, true);
    const side = swallowed >= 0 ? 1 : -1;
    const margin = orElse(boundaryNear(section, -side * reach), -side * reach);
    const upper = section
      .map((s) => ({ ...s, x: (s.x - margin) * side }))
      .sort((a, b) => a.x - b.x);
    const arc = arcOn(upper, 0, step);
    const arcLine = along(end, margin + side * orElse(arc.distance, 200), -2000, 2000);
    const islands = runs(arcLine, (s) => s.land, "north");
    const behind = between(upper, 300, 1200);
    return {
      section,
      marks: [{ x: margin, label: "boundary" }],
      checks: [
        within(
          "The older plate is the one that goes under (share of what was swallowed)",
          swallowed,
          0.85,
          1.1,
          percent,
        ),
        trenchCheck(upper, 0),
        within("Volcanoes sit this far behind the boundary", arc.distance, 100, 350, km),
        // An arc that has broken off closes on its trench faster and loses a
        // cell of its forearc to it, so its line reads a cell wider.
        atMost("The volcanic line is this wide", arc.width, 300, km),
        atLeast("Separate islands along 4,000 km of the arc", islands.length, 3, plain),
        within(
          "Share of the arc that stands above the sea",
          lengthOf(islands, step) / (arcLine.length * step),
          0.03,
          0.6,
          percent,
        ),
        atMost(
          "Volcanic rock on the rest of the upper plate (mean thickness)",
          mean(between(upper, 600, 1500).map((s) => s.volcanic)),
          50,
          metres,
        ),
        atMost(
          "A back-arc basin opens: youngest floor behind the arc",
          minOf(behind, (s) => s.age),
          20,
          myr,
        ),
        atMost(
          "New arc crust stays a narrow strip (share of the planet)",
          totals(end).continent / totals(end).cells,
          0.02,
          percent,
        ),
      ],
    };
  },
};

const COLLISION_RATE = 6;
const collision: FeatureTest = {
  id: "collision",
  title: "Continent meets continent",
  earth: "Himalaya and Tibet, Alps, Zagros",
  about:
    "Two continents 600 km apart are driven together at 6 cm a year, with the plates free to slow down. The sea between them should close, neither should ride through the other, and the crust that no longer fits should pile up as a belt of Himalayan height whose weight slows the plates.",
  years: 40,
  setup: {
    plates: closing(COLLISION_RATE),
    dynamics: { forces: true },
    paint: painted((x, _n, plate) =>
      plate === 0
        ? x < -3800
          ? seaFloor(0)
          : x < -600
            ? lowland(0)
            : seaFloor(0, 80)
        : x <= 3200
          ? lowland(1)
          : seaFloor(1),
    ),
  },
  window: { x: 0, north: 0, widthKm: 5000 },
  views: ["elevation", "stress", "plates"],
  judge({ start, end, sim }) {
    const step = stepOf(end);
    const section = profile(end, -4500, 4500);
    const land = section.filter((s) => s.continent);
    const west = minOf(land, (s) => s.x);
    const east = maxOf(land, (s) => s.x);
    const span = between(section, west, east);
    const seaLeft = widthWhere(span, step, (s) => !s.continent);
    const sutures = boundaries(span);
    const suture = sutures.length ? sutures[Math.floor(sutures.length / 2)] : 0;
    const crest = highest(span, (s) => s.elevation);
    const before = totals(start);
    const after = totals(end);
    let peak = Number.NEGATIVE_INFINITY;
    end.forEachCell((column, direction) => {
      const { x, north } = whereIs(direction);
      if (Math.abs(x) < 2500 && Math.abs(north) < 2500) peak = Math.max(peak, column.elevation);
    });
    const height = crest?.elevation ?? Number.NaN;
    const width = widthWhere(span, step, (s) => s.elevation > 2000);
    const root = maxOf(span, (s) => s.crustKm);
    return {
      section,
      marks: [{ x: suture, label: "join" }],
      metrics: { "belt height": height, "belt width": width, "thickest crust": root },
      checks: [
        atMost("Sea floor left between the continents", seaLeft, end.cellKm, km),
        within("Joins between the two plates across the belt", sutures.length, 1, 1, plain),
        // Erosion carries crust off to the coasts as sediment, so it is the
        // rock that has to be kept, not the crust.
        within(
          "Rock kept, whole planet: crust, sediment and what rivers are still carrying",
          (after.rock + sim.status().inTransit) / before.rock,
          0.97,
          1.03,
          percent,
        ),
        within("Height of the belt (averaged along it)", height, 4000, 6000, metres),
        atMost("Highest single point", peak, 9000, metres),
        within("Width of the belt above 2,000 m", width, 300, 1500, km),
        within("Thickest crust under the belt", root, 55, 80, km),
        atMost(
          "The interiors, 1,500 km and more from the join, stay low",
          mean(span.filter((s) => Math.abs(s.x - suture) > 1500).map((s) => s.elevation)),
          800,
          metres,
        ),
        atMost(
          "The plates slow once the continents meet (closing speed against the start)",
          closingRate(end.spins) / closingRate(start.spins),
          0.6,
          percent,
        ),
        atLeast(
          "Sediment shed from the belt, thickest pile anywhere",
          maxOf(section, (s) => s.sediment),
          1000,
          metres,
        ),
        // The belt's weight bends the crust down beside it, and the trough
        // fills with what the belt sheds.
        atLeast(
          "A foreland basin: sediment on the continent within 500 km of the belt's foot",
          maxOf(
            span.filter((s) => s.elevation < 1500 && Math.abs(s.x - suture) < width / 2 + 500),
            (s) => s.sediment,
          ),
          1000,
          metres,
        ),
      ],
    };
  },
};

const RIFT_RATE = 4;
const rift: FeatureTest = {
  id: "rift",
  title: "Rift and passive margins",
  earth: "Atlantic margins, Red Sea, East African Rift",
  about:
    "One continent is pulled apart down the middle at 4 cm a year for 50 million years. An ocean should open between the halves with its ridge half way, and each new coast should be a quiet margin: stretched, thinned crust under a shallow shelf, then a slope down to the deep floor, with no mountains.",
  years: 50,
  setup: {
    plates: closing(-RIFT_RATE),
    paint: painted((x, _n, plate) => (Math.abs(x) <= 2500 ? lowland(plate) : seaFloor(plate))),
  },
  window: { x: 0, north: 0, widthKm: 4500 },
  views: ["elevation", "age", "crust"],
  judge({ start, end }) {
    const step = stepOf(end);
    const section = profile(end, -3200, 3200);
    const opened = RIFT_RATE * 10 * end.time;
    const westEdge = maxOf(
      section.filter((s) => s.continent && s.x < 0),
      (s) => s.x,
    );
    const eastEdge = minOf(
      section.filter((s) => s.continent && s.x > 0),
      (s) => s.x,
    );
    const basin = across(end, westEdge + step, eastEdge - step).filter((s) => !s.continent);
    const axis = centreOf(basin, (s) => Math.max(0, 8 - s.age));
    // Each margin, walked from the shore out to sea.
    const margin = (side: -1 | 1) => {
      // From the continent's interior towards the new ocean.
      const outward = section
        .filter((s) => (side < 0 ? s.x < 0 : s.x > 0) && Math.abs(s.x) < opened / 2 + 1500)
        .sort((a, b) => (side < 0 ? a.x - b.x : b.x - a.x));
      const shore = outward.findIndex((s) => s.elevation < 0);
      const drop = outward.findIndex((s, k) => k >= shore && s.elevation < -200);
      const deep = outward.findIndex((s, k) => k >= shore && s.elevation < -3000);
      const none = shore < 0;
      return {
        shelf: none || drop < 0 ? Number.NaN : (drop - shore) * step,
        slope: none || drop < 0 || deep < 0 ? Number.NaN : (deep - drop) * step,
        stretched: Math.abs(widthWhere(outward, step, (s) => s.continent && s.crustKm < 30)),
        highest: maxOf(
          outward.filter((s) => s.continent).slice(-Math.round(500 / step)),
          (s) => s.elevation,
        ),
        pile: maxOf(outward.slice(Math.max(shore, 0)), (s) => s.sediment),
      };
    };
    const westMargin = margin(-1);
    const eastMargin = margin(1);
    return {
      section,
      marks: [
        { x: westEdge, label: "margin" },
        { x: eastEdge, label: "margin" },
        ...(Number.isFinite(axis) ? [{ x: axis, label: "ridge" }] : []),
      ],
      checks: [
        within("Width of the new ocean", eastEdge - westEdge, opened * 0.85, opened * 1.15, km),
        atMost(
          "The ridge is this far from half way",
          Math.abs(axis - (westEdge + eastEdge) / 2),
          Math.max(opened * 0.1, end.cellKm),
          km,
        ),
        within(
          "Oldest floor in the new ocean",
          maxOf(basin, (s) => s.age),
          end.time * 0.8,
          end.time * 1.05,
          myr,
        ),
        // Stretched margins are continent drawn out thin, so its area
        // grows by their width: two margins of 50 to 400 km on a continent
        // some 5,000 km across.
        within(
          "Area of continent kept",
          totals(end).continent / totals(start).continent,
          0.97,
          1.12,
          percent,
        ),
        // Hot, thinned crust at a young rift stands high along its edges.
        bothWithin(
          "Rift shoulders: highest ground within 500 km of each coast, above the interior's 300 m",
          westMargin.highest - 300,
          eastMargin.highest - 300,
          300,
          1200,
          metres,
        ),
        {
          name: "No mountains on either new coast (highest ground within 500 km)",
          value: `${metres(westMargin.highest)} and ${metres(eastMargin.highest)}`,
          target: `at most ${metres(1500)} each`,
          pass: westMargin.highest <= 1500 && eastMargin.highest <= 1500,
        },
        bothWithin(
          "Shelf: sea shallower than 200 m off each coast",
          westMargin.shelf,
          eastMargin.shelf,
          30,
          400,
          km,
        ),
        bothWithin(
          "Slope: from the shelf edge down to 3,000 m",
          westMargin.slope,
          eastMargin.slope,
          15,
          200,
          km,
        ),
        bothWithin(
          "Stretched crust, thinner than 30 km, under each margin",
          westMargin.stretched,
          eastMargin.stretched,
          50,
          400,
          km,
        ),
        {
          name: "Sediment piled against each margin, thickest",
          value: `${metres(westMargin.pile)} and ${metres(eastMargin.pile)}`,
          target: `at least ${metres(500)} each`,
          pass: westMargin.pile >= 500 && eastMargin.pile >= 500,
        },
      ],
    };
  },
};

const MARGIN_WEST = 1500;
const MARGIN_EAST = 6500;
/** How far a place is inside the continent of the margin test (negative: out to sea). */
const inlandOf = (x: number) => Math.min(x - MARGIN_WEST, MARGIN_EAST - x);
const margin: FeatureTest = {
  id: "margin",
  title: "Continental shelf, slope and rise",
  earth: "Eastern North America, West Africa, the Siberian shelf",
  about:
    "Nothing moves. A continent with uplands in its middle ends on both sides the way a rift leaves it: 150 km of stretched, thinned crust dropping straight to the deep floor, with no shelf. Over 120 million years its rivers should build one: sediment piled kilometres deep on the thinned crust, a flat shelf under shallow water, a break at about 140 m, a slope of a few degrees, and an apron of sediment on the deep floor beyond.",
  years: 120,
  setup: {
    plates: [{ spin: [0, 0, 0] }, { spin: [0, 0, 0] }],
    paint: painted((x, _n, plate) => {
      const inland = inlandOf(x);
      if (inland < -150) return seaFloor(plate, 150);
      // Stretched crust, thinning seaward from 33 km to 15.
      if (inland < 0) return { plate, crustKm: 33 + (18 * inland) / 150 };
      const rise = Math.min(Math.max((inland - 600) / 900, 0), 1);
      return { plate, height: 200 + 1300 * rise * rise * (3 - 2 * rise) };
    }),
  },
  window: { x: MARGIN_WEST - 300, north: 0, widthKm: 3000 },
  views: ["elevation", "terrain", "crust"],
  judge({ start, end }) {
    const step = stepOf(end);
    const from = MARGIN_WEST - 1500;
    const to = MARGIN_EAST + 1500;
    const first = profile(start, from, to);
    const section = profile(end, from, to);
    const west = section.filter((s) => s.x < MARGIN_WEST + 600).reverse();
    const east = section.filter((s) => s.x > MARGIN_EAST - 600);
    const shapes = [marginShape(west, step), marginShape(east, step)];
    // Sediment, by how far out to sea it lies.
    const offshore = (side: Sample[], near: number, far: number) =>
      side.filter((s) => -inlandOf(s.x) >= near && -inlandOf(s.x) < far);
    const pile = (side: Sample[]) => maxOf(offshore(side, -100, 400), (s) => s.sediment);
    const apron = (side: Sample[]) =>
      mean(offshore(side, 200, 500).map((s) => s.sediment)) /
      Math.max(mean(offshore(side, 1000, 1400).map((s) => s.sediment)), 1);
    // Where the pile is thickest: how far the rock under it has sunk since the start.
    const thickest = highest(
      section.filter((s) => inlandOf(s.x) < 100 && inlandOf(s.x) > -400),
      (s) => s.sediment,
    );
    // What has been laid on the old floor there, as a thickness: the pile,
    // and what of it has since hardened into crust under the pile.
    const before = thickest ? first[section.indexOf(thickest)] : undefined;
    const laid =
      thickest && before
        ? thickest.sediment -
          before.sediment +
          ((thickest.crustKm - before.crustKm) / CRUST_KM_PER_HEIGHT) * SEDIMENT_METRES
        : Number.NaN;
    const sunk =
      thickest && before && laid > 100
        ? 1 - (thickest.elevation - before.elevation) / laid
        : Number.NaN;
    // Cell by cell: what the land has lost, and what the margins have gained.
    const then = rockByCell(start);
    const now = rockByCell(end);
    let worn = 0;
    let gained = 0;
    then.xs.forEach((x, k) => {
      const inland = inlandOf(x);
      if (inland > 50) worn += Math.max(then.rock[k] - now.rock[k], 0);
      else if (inland > -600) gained += now.rock[k] - then.rock[k];
    });
    const kept = now.rock.reduce((a, b) => a + b, 0) / then.rock.reduce((a, b) => a + b, 0);
    let lava = 0;
    for (const s of section) if (Math.abs(inlandOf(s.x)) < 600) lava = Math.max(lava, s.volcanic);
    const strayed = [
      Math.abs(shapes[0].shoreAt - MARGIN_WEST),
      Math.abs(shapes[1].shoreAt - MARGIN_EAST),
    ];
    return {
      section: section.filter((s) => s.x < MARGIN_WEST + 900),
      marks: [
        { x: MARGIN_WEST, label: "old coast" },
        ...(Number.isFinite(shapes[0].shoreAt) ? [{ x: shapes[0].shoreAt, label: "shore" }] : []),
      ],
      metrics: { "shelf width": shapes[0].shelf, "thickest sediment": pile(west) },
      checks: [
        bothWithin("Width of the shelf", shapes[0].shelf, shapes[1].shelf, 30, 400, km),
        bothWithin(
          "Depth of the water at the shelf break",
          shapes[0].breakDepth,
          shapes[1].breakDepth,
          60,
          250,
          metres,
        ),
        bothWithin(
          "Tilt of the shelf",
          shapes[0].shelfAngle,
          shapes[1].shelfAngle,
          0,
          0.5,
          degrees,
        ),
        bothWithin(
          "Tilt of the slope, from the break down to 3,000 m",
          shapes[0].slopeAngle,
          shapes[1].slopeAngle,
          1,
          10,
          degrees,
        ),
        {
          name: "Sediment under the margin, thickest",
          value: `${metres(pile(west))} and ${metres(pile(east))}`,
          target: `at least ${metres(2000)} each`,
          pass: pile(west) >= 2000 && pile(east) >= 2000,
        },
        atLeast(
          "Share of the rock worn off the continent that rests on its margins",
          gained / Math.max(worn, 1e-9),
          0.5,
          percent,
        ),
        within("Rock kept: crust and sediment together", kept, 0.98, 1.02, percent),
        {
          name: "A rise: sediment at the foot of the slope against the open floor",
          value: `${times(apron(west))} and ${times(apron(east))}`,
          target: `at least ${times(2)} each`,
          pass: apron(west) >= 2 && apron(east) >= 2,
        },
        within(
          "The rock under the pile sinks beneath its weight (share of the pile's thickness)",
          sunk,
          0.3,
          0.8,
          percent,
        ),
        {
          name: "The shore has stayed near where it was",
          value: `${km(strayed[0])} and ${km(strayed[1])} away`,
          target: `at most ${km(200)} each`,
          pass: strayed[0] <= 200 && strayed[1] <= 200,
        },
        atMost("A quiet margin: volcanic rock made, thickest", lava, 50, metres),
        notModelled(
          "Shelves drowned and laid bare as the sea rises and falls",
          "Sea level here never changes; on Earth it stood 100 to 120 m lower in the last ice age and most shelves were dry land",
        ),
      ],
    };
  },
};

const HOTSPOT_RATE = 8;
const HOTSPOT_AT = -3000;
const hotspot: FeatureTest = {
  id: "hotspot",
  title: "Hotspot chain",
  earth: "Hawaii and the Emperor seamounts, Louisville, Réunion",
  about:
    "A plate of sea floor rides at 8 cm a year over one fixed plume for 40 million years. The plume should build one volcano after another: an island over the plume, then a narrow line of separate, older, lower volcanoes trailing away in the direction the plate moves, sinking under the sea as they go.",
  years: 40,
  setup: {
    plates: [{ spin: eastward(HOTSPOT_RATE) }, { spin: eastward(HOTSPOT_RATE) }],
    paint: painted((_x, _n, plate) => seaFloor(plate, 80, 0)),
    hotspots: [place(HOTSPOT_AT)],
  },
  window: { x: HOTSPOT_AT + 1500, north: 0, widthKm: 4500 },
  views: ["elevation", "volcanism", "features"],
  judge({ end }) {
    const step = stepOf(end);
    const travelled = HOTSPOT_RATE * 10 * end.time;
    // Along the track, taking the tallest pile within a cell to either side of it.
    const lines = [-1, 0, 1].map((k) =>
      across(end, HOTSPOT_AT - 600, HOTSPOT_AT + travelled + 600, k * end.cellKm),
    );
    const track = lines[1].map((sample, k) =>
      lines.reduce((best, line) => (line[k].volcanic > best.volcanic ? line[k] : best), sample),
    );
    const most = maxOf(track, (s) => s.volcanic);
    const far = (s: Sample) => s.x - HOTSPOT_AT;
    const laid = track.filter((s) => s.volcanic > 100);
    const piles = runs(track, (s) => s.volcanic > most * 0.4);
    const tallest = highest(track, (s) => s.volcanic);
    const crossing = along(end, tallest?.x ?? HOTSPOT_AT, -700, 700);
    const crossMost = maxOf(crossing, (s) => s.volcanic);
    const erupting = track.filter((s) => s.heat > 0.6 && s.volcanic > 200);
    const third = travelled / 3;
    const young = track.filter((s) => far(s) >= 0 && far(s) < third);
    const old = track.filter((s) => far(s) >= 2 * third && far(s) <= travelled);
    return {
      section: track,
      marks: [{ x: HOTSPOT_AT, label: "plume" }],
      checks: [
        within(
          "Length of the track against how far the plate travelled",
          (maxOf(laid, far) - Math.min(minOf(laid, far), 0)) / travelled,
          0.8,
          1.15,
          percent,
        ),
        atLeast("Separate volcanoes along the track", piles.length, 5, plain),
        atMost(
          "Longest unbroken stretch of volcano",
          Math.max(0, ...piles.map(([a, b]) => b - a + step)),
          400,
          km,
        ),
        atMost(
          "Width of the track",
          lengthOf(
            runs(crossing, (s) => s.volcanic > crossMost * 0.25, "north"),
            step,
          ),
          300,
          km,
        ),
        atMost(
          "Eruptions reach no farther from the plume than",
          // A plume between surges erupts nowhere at all.
          orElse(
            maxOf(erupting, (s) => Math.abs(far(s))),
            0,
          ),
          400,
          km,
        ),
        within(
          "Height of the island over the plume",
          maxOf(
            track.filter((s) => Math.abs(far(s)) < 400),
            (s) => s.elevation,
          ),
          500,
          4500,
          metres,
        ),
        atMost(
          "The old end of the chain is lower: pile there against the young end",
          maxOf(old, (s) => s.volcanic) / maxOf(young, (s) => s.volcanic),
          0.8,
          percent,
        ),
        atMost(
          "No island is left more than 1,500 km down the track",
          widthWhere(
            track.filter((s) => far(s) > 1500),
            step,
            (s) => s.land,
          ),
          0,
          km,
        ),
        notModelled(
          "A flood of lava where the plume first arrived",
          "Plumes here have no beginning: no plume head, so no plateau at the old end of a track",
        ),
      ],
    };
  },
};

const PLATEAU_RATE = 4;
const plateau: FeatureTest = {
  id: "plateau",
  title: "A long collision makes a plateau",
  earth: "Tibet, the Altiplano and Puna, the Iranian plateau",
  about:
    "Two continents are driven together from 4 cm a year for 70 million years, long after they meet. Crust can only be stacked so high, so once the chain at the join is as tall as it can stand the belt should grow outward instead: a high, flat plateau hundreds of km across over crust about twice the usual thickness, with steep edges and low ground beyond.",
  years: 70,
  setup: {
    plates: closing(PLATEAU_RATE),
    // The push that thickens crust comes from the forces on the plates.
    dynamics: { forces: true },
    paint: painted((x, _n, plate) =>
      plate === 0
        ? x < -4200
          ? seaFloor(0)
          : x < -300
            ? lowland(0)
            : seaFloor(0, 80)
        : x <= 3900
          ? lowland(1)
          : seaFloor(1),
    ),
  },
  window: { x: 0, north: 0, widthKm: 5000 },
  views: ["elevation", "crust", "stress"],
  judge({ start, end, sim }) {
    const step = stepOf(end);
    const section = profile(end, -4500, 4500);
    const top = section.filter((s) => s.elevation > 4000);
    const heights = top.map((s) => s.elevation);
    const before = totals(start);
    const after = totals(end);
    const edges = runs(section, (s) => s.elevation > 4000);
    // The plateau's edge: how far it is from 4,000 m down to 1,500 m.
    const edge = (from: number, towards: -1 | 1) => {
      const beyond = section
        .filter((s) => (towards < 0 ? s.x < from : s.x > from))
        .sort((a, b) => (towards < 0 ? b.x - a.x : a.x - b.x));
      const low = beyond.find((s) => s.elevation < 1500);
      return low ? Math.abs(low.x - from) : Number.NaN;
    };
    const west = edges.length ? edge(edges[0][0], -1) : Number.NaN;
    const east = edges.length ? edge(edges[edges.length - 1][1], 1) : Number.NaN;
    return {
      section,
      checks: [
        within("Width of the ground above 4,000 m", top.length * step, 400, 1500, km),
        within("Mean height of that ground", mean(heights), 4300, 5500, metres),
        atMost(
          "It is flat: highest above lowest of it",
          heights.length ? Math.max(...heights) - Math.min(...heights) : Number.NaN,
          1500,
          metres,
        ),
        atMost(
          "Highest point of the section",
          maxOf(section, (s) => s.elevation),
          7000,
          metres,
        ),
        within("Crust under the plateau, mean", mean(top.map((s) => s.crustKm)), 60, 75, km),
        bothWithin("Each edge falls from 4,000 m to 1,500 m within", west, east, 40, 500, km),
        atMost(
          "Ground 2,500 km and more from the join stays low",
          mean(section.filter((s) => s.continent && Math.abs(s.x) > 2500).map((s) => s.elevation)),
          800,
          metres,
        ),
        within(
          "Rock kept: crust, sediment and what rivers are still carrying",
          (after.rock + sim.status().inTransit) / before.rock,
          0.97,
          1.03,
          percent,
        ),
        notModelled(
          "Crust flowing out sideways round the ends of the collision",
          "The bench is the same all along the boundary, so there is nowhere for crust to escape to; on Earth much of Tibet's crust leaves eastward",
        ),
      ],
    };
  },
};

const INLAND_RATE = 6;
const OLD_BELT = 2700;
const inland: FeatureTest = {
  id: "inland-range",
  title: "A range far from the boundary",
  earth: "Tien Shan, the Laramide Rockies, the Atlas",
  about:
    "The same collision, but one continent carries the worn-down root of an old belt 1,500 km in from the join: a strip of slightly thicker, weaker crust. The push of a collision reaches far into a continent, and old weak belts give way to it first, so the old belt should rise again while the ground between it and the join stays low.",
  years: 40,
  setup: {
    plates: closing(INLAND_RATE),
    dynamics: { forces: true },
    paint: painted((x, _n, plate) => {
      if (plate === 0) return x < -3800 ? seaFloor(0) : x < -600 ? lowland(0) : seaFloor(0, 80);
      if (x > 4400) return seaFloor(1);
      return Math.abs(x - OLD_BELT) < 150 ? { plate: 1, height: 900 } : lowland(1);
    }),
  },
  window: { x: 700, north: 0, widthKm: 5000 },
  views: ["elevation", "stress", "crust"],
  judge({ end }) {
    const section = profile(end, -2500, 4500);
    // The old belt has ridden in with its plate: it is the thickest crust
    // more than 900 km east of the join.
    const joins = boundaries(section);
    const join = joins.length ? joins[Math.floor(joins.length / 2)] : 0;
    const now =
      highest(
        section.filter((s) => s.x > join + 900 && s.continent),
        (s) => s.crustKm,
      )?.x ?? OLD_BELT;
    const belt = between(section, now - 250, now + 250);
    const gap = between(section, now - 700, now - 350);
    const height = maxOf(belt, (s) => s.elevation);
    return {
      section,
      marks: [{ x: now, label: "old belt" }],
      checks: [
        atLeast("Height of the old belt (it started at 900 m)", height, 1500, metres),
        atLeast(
          "It stands above the ground between it and the join by",
          height - mean(gap.map((s) => s.elevation)),
          800,
          metres,
        ),
        atLeast(
          "Crust under it (it started at 41 km)",
          maxOf(belt, (s) => s.crustKm),
          45,
          km,
        ),
        notModelled(
          "Old belts are weaker than the crust round them",
          "Crust here has no strength of its own: no record of where it has broken before, so nothing for a far-off push to find",
        ),
      ],
    };
  },
};

const OBLIQUE_SLIDE = 4;
const OBLIQUE_CLOSE = 1;
const oblique: FeatureTest = {
  id: "oblique",
  title: "Sliding past with a squeeze",
  earth: "Southern Alps of New Zealand, Transverse Ranges, the Dead Sea fault in Lebanon",
  about:
    "A continent is cut in two and the halves slide past each other at 4 cm a year while also closing at 1. The sliding should make nothing, as on a pure transform; the small closing should raise a narrow, steep range right along the fault, and no volcanoes.",
  years: 30,
  setup: {
    plates: sliding(OBLIQUE_SLIDE).map(({ spin }, k) => ({
      spin: spin.map((value, axis) => value + closing(OBLIQUE_CLOSE)[k].spin[axis]) as V,
    })),
    paint: painted((x, north, plate) =>
      Math.abs(x) <= 2000 && Math.abs(north) <= 1500 ? lowland(plate) : seaFloor(plate),
    ),
  },
  window: { x: 0, north: 0, widthKm: 4500 },
  views: ["elevation", "stress", "features"],
  judge({ start, end, sim }) {
    const step = stepOf(end);
    const reach = 1500 - (OBLIQUE_SLIDE * 10 * end.time) / 2 - 150;
    const section = profile(end, -2200, 2200, Math.max(reach, end.cellKm));
    const crest = highest(section, (s) => s.elevation);
    const before = totals(start);
    const after = totals(end);
    return {
      section,
      marks: [{ x: crest?.x ?? 0, label: "crest" }],
      checks: [
        within(
          "Height of the range along the fault (averaged along it)",
          crest?.elevation ?? Number.NaN,
          1500,
          4000,
          metres,
        ),
        within(
          "Width of the range above 1,000 m",
          widthWhere(section, step, (s) => s.elevation > 1000),
          40,
          350,
          km,
        ),
        atMost("The crest is this far from the fault", Math.abs(crest?.x ?? Number.NaN), 200, km),
        atMost(
          "Ground 800 km and more from the fault stays low",
          mean(section.filter((s) => s.continent && Math.abs(s.x) > 800).map((s) => s.elevation)),
          600,
          metres,
        ),
        atMost(
          "Volcanic rock made, thickest",
          maxOf(section, (s) => s.volcanic),
          50,
          metres,
        ),
        within(
          "Rock kept: crust, sediment and what rivers are still carrying",
          (after.rock + sim.status().inTransit) / before.rock,
          0.97,
          1.03,
          percent,
        ),
      ],
    };
  },
};

const STRETCH_RATE = 1;
const stretching: FeatureTest = {
  id: "stretching",
  title: "A continent stretched without breaking",
  earth: "Basin and Range, the Aegean, the North Sea basin",
  about:
    "A continent is pulled apart at only 1 cm a year for 20 million years: 200 km in all. Crust pulled this slowly does not snap. It should thin over a zone hundreds of km wide, sag into a broad lowland or shallow sea, and make no ocean floor yet.",
  years: 20,
  setup: {
    plates: closing(-STRETCH_RATE),
    paint: painted((x, _n, plate) => (Math.abs(x) <= 2500 ? lowland(plate) : seaFloor(plate))),
  },
  window: { x: 0, north: 0, widthKm: 3000 },
  views: ["elevation", "crust", "age"],
  judge({ start, end }) {
    const step = stepOf(end);
    const section = profile(end, -2000, 2000);
    const middle = between(section, -1200, 1200);
    const usual = mean(between(section, -1900, -1400).map((s) => s.crustKm));
    const before = totals(start);
    const after = totals(end);
    return {
      section,
      checks: [
        atMost(
          "Ocean floor made",
          widthWhere(middle, step, (s) => !s.continent),
          end.cellKm,
          km,
        ),
        within(
          "Width of the zone where the crust has thinned by 3 km or more",
          widthWhere(middle, step, (s) => s.continent && s.crustKm < usual - 3),
          300,
          1200,
          km,
        ),
        within(
          "Thinnest crust in the zone",
          minOf(
            middle.filter((s) => s.continent),
            (s) => s.crustKm,
          ),
          22,
          33,
          km,
        ),
        atMost(
          "The zone has sagged: its lowest ground",
          minOf(middle, (s) => s.elevation),
          100,
          metres,
        ),
        within("Continental crust kept", after.crust / before.crust, 0.98, 1.02, percent),
        notModelled(
          "Tilted blocks: ranges and basins tens of km apart",
          "They are narrower than a cell at every level this runs at",
        ),
      ],
    };
  },
};

const TRANSFORM_RATE = 5;
const transform: FeatureTest = {
  id: "transform",
  title: "Transform boundary",
  earth: "San Andreas Fault, Alpine Fault, North Anatolian Fault",
  about:
    "A continent 3,000 km long is cut down the middle and the halves slide past each other at 5 cm a year for 30 million years. Nothing should be made or destroyed: the halves should end up 1,500 km out of line, with no range, no trench, no volcanoes and no sea between them.",
  years: 30,
  setup: {
    plates: sliding(TRANSFORM_RATE),
    paint: painted((x, north, plate) =>
      Math.abs(x) <= 2000 && Math.abs(north) <= 1500 ? lowland(plate) : seaFloor(plate),
    ),
  },
  window: { x: 0, north: 0, widthKm: 5500 },
  views: ["elevation", "plates", "features"],
  judge({ start, end }) {
    const slip = TRANSFORM_RATE * 10 * end.time;
    const northCoast = (x: number) =>
      maxOf(
        along(end, x, -4000, 4000).filter((s) => s.continent),
        (s) => s.north,
      );
    const before = totals(start);
    const after = totals(end);
    // The stretch of fault that still has continent on both sides.
    const reach = 1500 - slip / 2 - 100;
    const beside = [-1, 1].flatMap((side) => along(end, side * end.cellKm, -reach, reach));
    const crossings: number[] = [];
    let ground = Number.NEGATIVE_INFINITY;
    let lava = 0;
    for (let north = -reach; north <= reach; north += end.cellKm) {
      const line = across(end, -400, 400, north);
      crossings.push(orElse(boundaryNear(line, 0), Number.NaN));
      ground = Math.max(
        ground,
        maxOf(between(line, -300, 300), (s) => s.elevation),
      );
      lava = Math.max(
        lava,
        maxOf(line, (s) => s.volcanic),
      );
    }
    const section = profile(end, -2600, 2600, Math.max(reach, end.cellKm));
    return {
      section,
      marks: [{ x: 0, label: "fault" }],
      checks: [
        within(
          "The two halves are out of line by",
          northCoast(400) - northCoast(-400),
          slip * 0.9,
          slip * 1.1,
          km,
        ),
        within("Area of continent kept", after.continent / before.continent, 0.98, 1.02, percent),
        within("Continental crust kept", after.crust / before.crust, 0.98, 1.02, percent),
        atMost("Highest ground within 300 km of the fault", ground, 1200, metres),
        atMost(
          "Sea let in along the fault",
          beside.filter((s) => !s.continent).length / Math.max(beside.length, 1),
          0.05,
          percent,
        ),
        atMost(
          "The fault strays from its line by",
          Math.max(...crossings.map((x) => Math.abs(x))),
          end.cellKm,
          km,
        ),
        atMost("Volcanic rock made, thickest", lava, 50, metres),
        notModelled(
          "Basins and ranges where the fault bends",
          "A fault here is the edge between cells; it has no bends of its own to pull apart or press together",
        ),
      ],
    };
  },
};

const ACCRETION_RATE = 7;
const accretion: FeatureTest = {
  id: "accretion",
  title: "Island arc meets a continent",
  earth: "Taiwan, Kohistan, the terranes of western North America",
  about:
    "Sea floor carrying a line of volcanic islands goes under the edge of a continent at 7 cm a year. The islands are too thick and light to follow it down: they should be scraped off whole and welded to the continent, which grows seaward, while the sea floor behind them carries on going under. The continent's own volcanoes are switched off here so that every bit of volcanic rock can be traced to the islands.",
  years: 25,
  params: { arcRate: 0 },
  setup: {
    plates: closing(ACCRETION_RATE),
    paint: painted((x, _n, plate) =>
      plate === 0
        ? { ...seaFloor(0, 60), volcanic: x > -700 && x < -500 ? 5200 : 0 }
        : x <= 3500
          ? lowland(1)
          : seaFloor(1),
    ),
  },
  window: { x: -600, north: 0, widthKm: 3500 },
  views: ["elevation", "plates", "volcanism"],
  judge({ start, end, sim }) {
    const expected = -(ACCRETION_RATE / 2) * 10 * end.time;
    const section = profile(end, expected - 1500, expected + 2000);
    const margin = orElse(boundaryNear(section, expected), expected);
    const volcanicOn = (snapshot: Snapshot, plate: number | null) => {
      let sum = 0;
      snapshot.forEachCell((column) => {
        if (plate === null || column.plate === plate) sum += column.volcanic;
      });
      return sum;
    };
    // The continent's edge would be at `expected` had nothing been added to
    // it. What its plate holds seaward of that is new: the islands, welded
    // on and counted as continental crust from then on, with the sediment
    // scraped off against them. (The first cell of it is not: a plate's
    // leading edge is drawn up to a cell further out than it was painted.)
    const step = stepOf(end);
    const added = section.filter((s) => s.plate === 1 && s.x < expected - end.cellKm / 2);
    const shore = minOf(added, (s) => s.x);
    const rockAdded =
      mean(added.map((s) => s.crustKm / CRUST_KM_PER_HEIGHT + s.volcanic / LAND_METRES)) *
      added.length *
      step;
    const first = profile(start, -1500, 500);
    const rockArrived =
      mean(first.map((s) => s.volcanic / LAND_METRES)) * first.length * stepOf(start);
    const arrived = volcanicOn(start, null);
    // The strip that has changed plate was not swallowed: plate 0 lost it
    // and plate 1 gained it, so it is in the difference between them twice.
    let strip = 0;
    end.forEachCell((column, direction) => {
      const { x } = whereIs(direction);
      if (column.plate === 1 && x < expected && x > expected - 2000) strip++;
    });
    const closed = (ACCRETION_RATE * 10 * end.time * 2 * R) / end.cellAreaKm2;
    const before = totals(start);
    const after = totals(end);
    return {
      section,
      marks: [
        { x: margin, label: "boundary" },
        { x: expected, label: "old edge" },
      ],
      checks: [
        within(
          "Island rock that ends up on the continent's plate, as volcanic rock or new crust",
          rockAdded / rockArrived,
          0.5,
          1.3,
          percent,
        ),
        atMost(
          "Island rock still riding the sinking plate",
          volcanicOn(end, 0) / arrived,
          0.1,
          percent,
        ),
        within(
          "Rock kept, whole planet: crust, sediment, volcanic rock and what rivers are carrying",
          (after.rock + after.volcanic + sim.status().inTransit) / (before.rock + before.volcanic),
          0.97,
          1.03,
          percent,
        ),
        within("The continent's plate has grown seaward by", expected - shore, 50, 400, km),
        within(
          "The sea floor behind carries on going under (share of what was swallowed)",
          swallowedShare(start, end, ACCRETION_RATE * 10) - (2 * strip) / closed,
          0.85,
          1.1,
          percent,
        ),
        atLeast(
          "The continent loses no crust of its own",
          after.crust / before.crust,
          0.98,
          percent,
        ),
        atLeast(
          "In time the welded islands count as continent (crust under them)",
          maxOf(added, (s) => s.crustKm),
          15,
          km,
        ),
      ],
    };
  },
};

const RANGE_AT = 1200;
const erosion: FeatureTest = {
  id: "erosion",
  title: "An old range wears down",
  earth: "Appalachians, Urals, Scottish Highlands",
  about:
    "Nothing moves. A range 4,500 m high stands in the middle of a low continent for 60 million years. Rivers should lower it slowly while its deep root floats it back up, so that it lasts; the rock taken off should not vanish but end up as sediment, much of it carried to the sea; and the range should stay a range, not spread into a broad swell.",
  years: 60,
  setup: {
    plates: [{ spin: [0, 0, 0] }, { spin: [0, 0, 0] }],
    paint: painted((x, _n, plate) => {
      if (x < -1300 || x > 3700) return seaFloor(plate);
      const off = Math.abs(x - RANGE_AT) / 300;
      return { plate, height: 300 + (off < 1 ? 4200 * 0.5 * (1 + Math.cos(Math.PI * off)) : 0) };
    }),
  },
  window: { x: RANGE_AT, north: 0, widthKm: 6000 },
  views: ["elevation", "crust", "terrain"],
  judge({ start, end }) {
    const step = stepOf(end);
    const first = profile(start, -2600, 5000);
    const section = profile(end, -2600, 5000);
    const shape = (samples: Sample[]) => {
      const crest = maxOf(samples, (s) => s.elevation);
      const base = 300;
      return {
        crest,
        width: widthWhere(samples, step, (s) => s.elevation > base + (crest - base) / 2),
      };
    };
    const then = shape(first);
    const now = shape(section);
    const before = totals(start);
    const after = totals(end);
    // What has left the continents, against what was worn off them.
    const worn = before.crust - after.crust;
    let atSea = 0;
    end.forEachCell((column) => {
      if (!column.land) atSea += column.sediment / SEDIMENT_METRES;
    });
    let atSeaBefore = 0;
    start.forEachCell((column) => {
      if (!column.land) atSeaBefore += column.sediment / SEDIMENT_METRES;
    });
    const lowlands = section.filter((s) => s.continent && Math.abs(s.x - RANGE_AT) > 600);
    // The range is the same on both sides, so what it sheds should be too.
    const cellsThen = rockByCell(start);
    const cellsNow = rockByCell(end);
    const shed = [0, 0];
    cellsNow.xs.forEach((x, k) => {
      const gain = cellsNow.sediment[k] - cellsThen.sediment[k];
      if (gain > 0 && Math.abs(x - RANGE_AT) < 3600) shed[x < RANGE_AT ? 0 : 1] += gain;
    });
    return {
      section,
      marks: [{ x: RANGE_AT, label: "range" }],
      metrics: {
        "share of height left": now.crest / then.crest,
        "width against the start": now.width / then.width,
      },
      checks: [
        within("Height left after 60 million years", now.crest / then.crest, 0.35, 0.85, percent),
        within(
          "Rock kept: crust and sediment together",
          after.rock / before.rock,
          0.98,
          1.02,
          percent,
        ),
        within(
          "Sediment shed to the west, as a share of all of it (the range is the same both ways)",
          shed[0] / Math.max(shed[0] + shed[1], 1e-9),
          0.4,
          0.6,
          percent,
        ),
        atMost(
          "Width of the range against its width at the start",
          now.width / then.width,
          1.6,
          times,
        ),
        within(
          "Mean height of the lowlands",
          mean(lowlands.map((s) => s.elevation)),
          100,
          700,
          metres,
        ),
        atLeast(
          "Share of the worn rock that reached the sea",
          (atSea - atSeaBefore) / Math.max(worn, 1e-9),
          0.3,
          percent,
        ),
        within(
          "Crust left under the crest",
          maxOf(section, (s) => s.crustKm),
          40,
          65,
          km,
        ),
        notModelled(
          "Valleys cut into the range",
          "A cell has one height; there are no rivers, so no valleys or relief inside the range",
        ),
      ],
    };
  },
};

const levels: FeatureTest = {
  id: "levels",
  title: "The same at every level",
  earth: "A check on the simulation, not a feature",
  about:
    "Two of the tests above are run again one level coarser, with cells twice as wide. A rule written per cell gives a different planet at each level; a rule written per km gives the same one. The headline numbers should agree to within 15%.",
  years: 0,
  window: { x: 0, north: 0, widthKm: 4000 },
  views: [],
  compares: ["andes", "erosion"],
};

const planet: FeatureTest = {
  id: "planet",
  title: "A whole planet",
  earth: "Earth as a whole",
  about:
    "Everything at once: nine plates on a random planet for 200 million years, with every behaviour on. The planet should keep Earth's proportions: two levels, the continents and the deep floor, with not much between; about three tenths land; a little very high ground; shallow seas round the continents; and as much rock at the end as at the start.",
  years: 200,
  window: { x: 0, north: 0, widthKm: 12000 },
  views: ["terrain", "elevation", "features", "plates"],
  judge({ start, end, measured, level }) {
    const heights: number[] = [];
    end.forEachCell((column) => heights.push(column.elevation));
    heights.sort((a, b) => a - b);
    // The two levels: how often each 500 m band of height turns up.
    const bands = new Map<number, number>();
    for (const height of heights) {
      const band = Math.floor(height / 500);
      bands.set(band, (bands.get(band) ?? 0) + 1);
    }
    const tallestBand = (from: number, to: number) => {
      let best = from;
      for (let band = from; band <= to; band++)
        if ((bands.get(band) ?? 0) > (bands.get(best) ?? 0)) best = band;
      return best;
    };
    const deep = tallestBand(-14, -6);
    const high = tallestBand(-1, 2);
    let trough = Number.POSITIVE_INFINITY;
    for (let band = deep + 1; band < high; band++) trough = Math.min(trough, bands.get(band) ?? 0);
    const lower = Math.min(bands.get(deep) ?? 0, bands.get(high) ?? 0);
    const before = totals(start);
    const after = totals(end);
    const checks: Check[] = [
      within("Land", measured.landShare, 0.25, 0.35, percent),
      within("Continental crust, drowned or dry", measured.continentShare, 0.33, 0.45, percent),
      atMost(
        "Two levels: the commonest heights between them are this rare against the two peaks",
        trough / Math.max(lower, 1),
        0.5,
        percent,
      ),
      within("Mean height of the land", measured.landHeight.mean, 600, 1000, metres),
      within("Land above 3,000 m", measured.landAbove3km, 0.005, 0.05, percent),
      // A cell is the mean of ground some 40 km across. Earth's highest by
      // that measure is about 6 km, in the Karakoram; its peaks are far
      // smaller than a cell.
      within("Highest ground, as the mean of a cell", measured.landHeight.max, 5000, 7000, metres),
      within("Mean depth of the sea", measured.seaDepth, 3300, 4100, metres),
      within("Sea shallower than 200 m", measured.shallowSea, 0.04, 0.12, percent),
      within(
        "Continental crust that lies under the sea: the margins",
        measured.drownedContinent,
        0.15,
        0.35,
        percent,
      ),
      within(
        "Rock kept: crust and sediment together",
        after.rock / before.rock,
        0.95,
        1.05,
        percent,
      ),
      // Mountains come in chains, not blobs: the area of high ground over
      // the length of its edge is half the width of a typical range.
      atMost(
        "High ground is in chains: typical half-width of land above 2,000 m",
        halfWidthAbove(end, level, 2000),
        300,
        km,
      ),
      // Continents are neither made nor swallowed wholesale: rifts must not
      // fill with copies of continent, and collisions must not eat it.
      within(
        "Area of continental crust against the start",
        after.continent / before.continent,
        0.85,
        1.05,
        percent,
      ),
      within("Plates", measured.plates, 6, 20, plain),
      within(
        "Median plate speed",
        measured.plateSpeed.median,
        2,
        8,
        (value) => `${value.toFixed(1)} cm/yr`,
      ),
    ];
    checks.push(
      notModelled(
        "New trenches start in old sea floor",
        "A trench here exists only where two plates already meet and close; old floor never founders on its own, so trenches can only be lost",
      ),
      notModelled(
        "Continents drift into one and break up again",
        "Would need runs of 500 million years and more, and a mantle that warms under a supercontinent",
      ),
    );
    return { checks, heights };
  },
};

export const FEATURE_TESTS: FeatureTest[] = [
  ridge,
  andes,
  marianas,
  collision,
  plateau,
  inland,
  rift,
  stretching,
  margin,
  hotspot,
  transform,
  oblique,
  accretion,
  erosion,
  levels,
  planet,
];

/** Hold two runs of the same tests against each other, level against level. */
export function compareLevels(
  runsByLevel: { level: number; id: string; metrics: Record<string, number> }[],
  titles: Record<string, string>,
): Check[] {
  const checks: Check[] = [];
  const ids = [...new Set(runsByLevel.map((run) => run.id))];
  for (const id of ids) {
    const [fine, coarse] = runsByLevel
      .filter((run) => run.id === id)
      .sort((a, b) => b.level - a.level);
    if (!fine || !coarse) continue;
    for (const name of Object.keys(fine.metrics)) {
      const a = fine.metrics[name];
      const b = coarse.metrics[name];
      // Nothing at either level is nothing to compare.
      if (!(Math.abs(a) > 0) && !(Math.abs(b) > 0)) continue;
      const apart = Math.abs(a - b) / Math.max((Math.abs(a) + Math.abs(b)) / 2, 1e-9);
      const show = (value: number) =>
        Math.abs(value) < 10 ? value.toFixed(2) : Math.round(value).toLocaleString("en");
      checks.push({
        name: `${titles[id] ?? id}: ${name}`,
        value: `${show(a)} at level ${fine.level}, ${show(b)} at level ${coarse.level} (${(apart * 100).toFixed(0)}% apart)`,
        target: "within 15%",
        pass: Number.isFinite(apart) && apart <= 0.15,
      });
    }
  }
  return checks;
}
