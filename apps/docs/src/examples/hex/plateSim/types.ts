import type { Node, WebGPURenderer } from "three/webgpu";

export type PlateSimParams = {
  /** Stress-driven shortening mobility relative to the maximum plate speed. */
  mountainRate: number;
  /** How far inland the squeeze reaches before it has faded by about two thirds, in km. */
  crumpleDepthKm: number;
  /** Arc melt supply multiplier (0.06 is the reference mantle-melt yield). */
  arcRate: number;
  /** River erodibility and sediment transport control (0.004 is the reference rate). */
  erosionRate: number;
  /** Width of the shallow shelf sediment builds off a quiet coast, in km. 0 for none. */
  shelfWidthKm: number;
  /** Number of hotspots, 0 to 12. */
  hotspots: number;
  /** Height gained per million years over a vent, with the plume at its usual strength. */
  hotspotRate: number;
  /** How hard sinking sea floor pulls its plate along; 1 is the tuned strength, 0 none. */
  slabPull: number;
  /** How hard colliding continents hold each other back; 1 is the tuned strength. */
  collisionGrip: number;
};

export const DEFAULT_PARAMS: PlateSimParams = {
  mountainRate: 0.05,
  crumpleDepthKm: 900,
  arcRate: 0.06,
  erosionRate: 0.004,
  shelfWidthKm: 300,
  hotspots: 5,
  // A vent must build kilometres of basalt during its few Myr over a plume.
  // One column unit/Myr is 6.5 km/Myr before the footprint and pulse.
  hotspotRate: 1,
  slabPull: 1,
  collisionGrip: 1,
};

export const PLATE_SIM_VIEWS = [
  "crust",
  "terrain",
  "plates",
  "age",
  "elevation",
  "stress",
  "features",
  "land",
  "volcanism",
] as const;
export type PlateSimView = (typeof PLATE_SIM_VIEWS)[number];

/** Colours of the features view, for drawing a legend. */
export const PLATE_SIM_FEATURES = [
  { name: "spreading ridge", color: "#ff3b1f", note: "sea floor less than 6 million years old" },
  { name: "subduction front", color: "#b04cff", note: "where sea floor is going under right now" },
  { name: "continental arc", color: "#ff9d2e", note: "sea floor sinking under a continent" },
  { name: "island arc", color: "#ffe14a", note: "sea floor sinking under sea floor" },
  { name: "collision belt", color: "#ffffff", note: "continent pressed into continent" },
  { name: "hotspot", color: "#22e3d0", note: "fixed plume under the plates" },
  { name: "volcanic islands", color: "#2f9e8f", note: "built by a hotspot or an arc" },
  { name: "transform boundary", color: "#4ddb6a", note: "plates sliding past each other" },
  {
    name: "other plate boundary",
    color: "#8a8f98",
    note: "plates barely moving against each other",
  },
  { name: "old volcano", color: "#8d6aa8", note: "volcanic rock no longer being added to" },
  { name: "active volcano", color: "#ff5fb0", note: "volcanic rock piling up right now" },
] as const;

export type PlateSimOptions = {
  plates: number;
  /** Share of the surface that starts as continent, 0 to 1. */
  land: number;
  seed: number;
};

type Direction = [number, number, number];

/** Which of the plates' own behaviours are switched on. All are, on a planet laid out by `reset`. */
export type Dynamics = {
  /** Plate speeds follow from the forces on them; off, each plate keeps the spin it was given. */
  forces: boolean;
  /** Basal forcing comes from the GPU buoyancy-driven spherical-shell flow. */
  mantle: boolean;
  /** Strained plates rift. */
  rifting: boolean;
};

/** Initial physical columns: crust in solid km, sediment in bulk metres, lava in solid metres. */
export type ScenarioColumn = {
  /** Index into the scenario's `plates`. */
  plate: number;
  /** Continental crust standing this far above sea level (negative: under water). Leave out for sea floor. */
  height?: number;
  /** Or continental crust of this thickness in km, to stand wherever that floats it (35 km is sea level). */
  crustKm?: number;
  /** Age of the sea floor, in million years. */
  age?: number;
  sediment?: number;
  volcanic?: number;
};

/**
 * A planet set up by hand, to look at one thing in isolation: which plate
 * and what crust is where, how each plate turns, and where the hotspots are.
 */
export type ScenarioSetup = {
  /** Each plate's angular velocity, in radians per million years. */
  plates: { spin: Direction }[];
  paint: (direction: Direction) => ScenarioColumn;
  hotspots?: Direction[];
  /** Anything left out is off: a scenario is as still as it can be unless it asks otherwise. */
  dynamics?: Partial<Dynamics>;
};

export type PlateSimStatus = {
  /** Last diagnostic observation, which may lag submitted GPU work. */
  work: { pendingYears: number; phase: number; error: number };
  /** Simulated time, in millions of years. */
  time: number;
  plates: number;
  steps: number;
  /** Total exchanges, and the number used by the latest physical step. */
  exchangeSteps: number;
  lastExchangeSubsteps: number;
  /** Completed GPU river barriers and persistent solver storage. */
  rivers: {
    runs: number;
    bytes: number;
  };
  /** Share of the surface that is continental crust, 0 to 1 (updated now and then). */
  land: number;
  /**
   * Move-pass rock deficit awaiting repayment, in summed cell-column units.
   * Negative means movement created rock. Updated by `reorganise`; the
   * counters are quantised, so this is a diagnostic rather than an exact volume.
   */
  owed: number;
  /** Rock repaid per step per fully squeezed collision-belt cell, in column units. */
  repaying: number;
  /** How fast each plate is turning, as the speed of its fastest point on an Earth-sized planet. */
  plateSpeedsCmPerYear: number[];
};

/**
 * The planet in numbers, for checking that a change did what it was meant
 * to. Volumes are in millions of cubic km.
 */
export type Measurements = {
  /** Million years since the planet was laid out. */
  time: number;
  /** Share of the surface that is continental crust, and that stands above the sea. */
  continentShare: number;
  landShare: number;
  /** Solid continental volume, bulk sediment volume and solid volcanic volume. */
  crustVolume: number;
  sedimentVolume: number;
  volcanicVolume: number;
  /** Height of land above sea level in metres: mean, median, 90th and 99th percentile, highest. */
  landHeight: { mean: number; median: number; p90: number; p99: number; max: number };
  /** Share of land standing above 3000 m. */
  landAbove3km: number;
  /** Mean depth of the sea in metres. */
  seaDepth: number;
  /** Continent standing under water, as a share of all continent: the shelves. */
  drownedContinent: number;
  /** Share of the sea that is shallower than 200 m. */
  shallowSea: number;
  plates: number;
  /** Plate speeds in cm per year: slowest, median, fastest. */
  plateSpeed: { min: number; median: number; max: number };
};

/** One cell's column of crust, in plain units. */
export type Column = {
  /** Plate number, from 0; -1 where there is no cell. */
  plate: number;
  continent: boolean;
  land: boolean;
  /** Height above sea level in metres (negative under water). */
  elevation: number;
  /** Continental crust, in km. */
  crustKm: number;
  /** Sediment bulk thickness and volcanic solid thickness, in physical metres. */
  sediment: number;
  volcanic: number;
  /** Optional initial-volcanic provenance, in solid-equivalent km per reservoir. */
  initialVolcanic?: { continental: number; sediment: number; volcanic: number };
  /** Million years since the plate underneath formed. */
  age: number;
  squeeze: number;
  heat: number;
};

/** The whole planet at one moment, read back from the GPU. */
export type Snapshot = {
  time: number;
  /** Width of a cell in km, and its area in square km. */
  cellKm: number;
  cellAreaKm2: number;
  /** Each plate's angular velocity, radians per million years, by plate number. */
  spins: Direction[];
  at: (direction: Direction) => Column;
  forEachCell: (visit: (column: Column, direction: Direction) => void) => void;
};

/** The crust at a point, blended between cells. All are shader nodes. */
export type CrustSample = {
  /** The simulation's elevation: sea level is 0, untouched continent about 0.1, high ranges near 1. */
  elevation: Node;
  /** 1 on land, 0 at sea, in between across a coast. */
  land: Node;
  /** How hard the crust is being squeezed, 0..1. */
  squeeze: Node;
  /** Million years since the crust formed. */
  age: Node;
};

export type TileCause =
  | "continent pressed into continent"
  | "sea floor sinking under continent"
  | "sea floor sinking under sea floor";

/** The labels of the features view that apply to a whole tile. */
export type TileFeature =
  | "hotspot"
  | "spreading ridge"
  | "subduction front"
  | "island arc"
  | "continental arc"
  | "collision belt"
  | "volcanic islands"
  | "old volcano"
  | "active volcano";

/** One tile's state, unpacked and in Earth's units. */
export type TileInfo = {
  cell: { i: number; j: number; level: number };
  /** Plate number, from 1. */
  plate: number;
  /** How fast its plate carries it, as on an Earth-sized planet. */
  plateSpeedCmPerYear: number;
  kind: "sea floor" | "continent" | "island";
  /** Above sea level, or negative for depth; on the elevation view's scale. */
  elevationMetres: number;
  /** Thermal cooling age. Continents start at 500; ocean cooling starts at breakup. */
  ageMillionYears: number;
  /** 1 when new or freshly built on, fading to 0. */
  heat: number;
  /** How hard it is being squeezed, 0..1. */
  squeeze: number;
  /** What is squeezing it, if anything. */
  cause: TileCause | null;
  /** Its label in the features view, if it has one. */
  feature: TileFeature | null;
  hotspot: boolean;
  /** Volcanic rock piled on the tile, as height in metres. */
  volcanicPileMetres: number;
  /** Whether that pile is being added to right now. */
  erupting: boolean;
  /** Thickness of continental crust under the tile, in km (0 under open ocean). */
  crustKm: number;
  /** Sediment lying on the tile, as height in metres. */
  sedimentMetres: number;
};

export type PlateSim = {
  level: number;
  bytes: number;
  /** The planet's colour for a unit sphere at the origin. */
  colorNode: Node;
  /** The same for a square in the Mercator projection (see `mercatorDirection`). */
  mapColorNode: Node;
  /** Angle between neighbouring cell centres, in radians (on average). */
  cellAngle: number;
  /**
   * The crust at a unit direction, for use in other shaders (see
   * `views/crustSampler.ts`). It reads the live state: whatever is built from
   * it shows the planet as it is when that shader runs.
   */
  sampleCrust: (direction: Node) => CrustSample;
  setView: (view: PlateSimView) => void;
  setJitter: (on: boolean) => void;
  /** Change how the crust responds. Takes effect from the next step. */
  setParams: (params: Partial<PlateSimParams>) => void;
  reset: (options: PlateSimOptions) => void;
  /** Lay out a planet by hand instead (see `ScenarioSetup`). */
  resetScenario: (setup: ScenarioSetup) => void;
  /** The planet's colour for a square looking straight down on one place (see `setWindow`). */
  windowColorNode: Node;
  /** Aim that square: what is at its middle, which way is up, and how many km it is across. */
  setWindow: (center: Direction, up: Direction, widthKm: number) => void;
  /** Read the whole state back, to look things up in on the CPU. Slow. */
  snapshot: (renderer: WebGPURenderer) => Promise<Snapshot>;
  /** Retain an entire interval and submit one to eight fixed GPU batches (one
   * by default), without readback or waiting for completion. Zero years pumps
   * pending work. Cannot overlap advance/advanceTo; reset cancels old work.
   * Do not call the transitional CPU reorganise bridge until advanceTo has
   * drained this work; submit alone does not migrate fracture to the GPU. */
  submit: (renderer: WebGPURenderer, years: number, batches?: number) => void;
  /** Refresh diagnostic status only; does not advance physical work or wait
   * for all requested time. Status can lag subsequent submissions. */
  observe: (renderer: WebGPURenderer) => Promise<void>;
  /** Request an interval in Myr. The transitional CPU fracture bridge caps it
   * at twelve reference steps; await completion before reorganising. */
  advance: (renderer: WebGPURenderer, years: number) => Promise<void>;
  /** Complete work through an absolute diagnostic endpoint in Myr, including
   * any due river/reaction barrier. Earlier endpoints never discard queued work. */
  advanceTo: (renderer: WebGPURenderer, time: number) => Promise<void>;
  /**
   * Read the plate statistics back and let plates react: weld when their
   * continents collide, pick new headings, split, retire. Resolves when
   * done; call it every so often, one call at a time.
   */
  reorganise: (renderer: WebGPURenderer) => Promise<void>;
  /** The tile drawn under a unit direction. */
  pick: (direction: [number, number, number]) => { i: number; j: number; slot: number };
  /** Outline a tile, or none. */
  setHover: (cell: { slot: number } | null) => void;
  /** Read one tile's state back from the GPU. Takes a frame or so. */
  inspect: (
    renderer: WebGPURenderer,
    cell: { i: number; j: number; slot: number },
  ) => Promise<TileInfo>;
  status: () => PlateSimStatus;
  /** Read the whole state back and measure it. Slow: for checking, not for every frame. */
  measure: (renderer: WebGPURenderer) => Promise<Measurements>;
  dispose: () => void;
};

/** Initial plate inputs and the remaining CPU force/rift state during migration. */
export type Plate = {
  active: boolean;
  /** Initial/sampled pose; the authoritative evolving rotation lives on GPU. */
  rotation: [number, number, number, number];
  /** Angular velocity, radians per million years. Worked out from the forces on the plate. */
  spin: [number, number, number];
  /**
   * The load it puts on its collisions: the force driving it that its motion
   * is not using up, as a turning force per 1000 km of contact.
   */
  load: [number, number, number];
  /** The mantle's flow beneath the plate, as an angular velocity: where it would drift left alone. */
  flow: [number, number, number];
  /** The flow the mantle beneath is easing towards. */
  flowTarget: [number, number, number];
  /** How close the plate is to tearing: it rifts at 1. */
  strain: number;
  /** A rest position somewhere inside the plate, used to aim splits. */
  anchor: [number, number, number];
};

/** The simulation's bookkeeping between steps. */
export type Clock = {
  /** Simulated time, in millions of years. */
  time: number;
  steps: number;
  exchangeSteps: number;
  lastExchangeSubsteps: number;
  landShare: number;
  /** The earliest the legacy fracture selector may attempt another rift. */
  nextSplit: number;
  /** Per-plate counter totals at the last readback, and the step it was taken at. */
  lastCounters: Float64Array;
  /** When the forces on the plates were last balanced, in million years. */
  lastBalance: number;
  /** Move-pass rock deficit not yet handed back; negative means rock was created. */
  owed: number;
  /** What is being handed back per step to a cell of collision belt at full squeeze. */
  repaying: number;
  stepsAtLastRead: number;
  dynamics: Dynamics;
};

/** A random number source that `reset` can reseed in place. */
export type Dice = { next: () => number };
