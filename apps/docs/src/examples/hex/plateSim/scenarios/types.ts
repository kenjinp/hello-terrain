import type {
  Measurements,
  PlateSim,
  PlateSimParams,
  PlateSimView,
  ScenarioSetup,
  Snapshot,
} from "../types";
import type { Sample } from "./geometry";

/** One thing a test checks: what was measured, what it should be, and whether it is. */
export type Check = {
  name: string;
  value: string;
  target: string;
  /** `null`: the simulation keeps nothing this could be measured from. */
  pass: boolean | null;
};

/** What a test has to work from once its run has finished. */
export type Outcome = {
  level: number;
  start: Snapshot;
  end: Snapshot;
  measured: Measurements;
  sim: PlateSim;
};

/** What a test makes of that. */
export type Verdict = {
  checks: Check[];
  /** Numbers other tests may compare (see the level-agreement test). */
  metrics?: Record<string, number>;
  /** The line the cross-section is drawn along, and places to mark on it. */
  section?: Sample[];
  marks?: { x: number; label: string }[];
  /** For the whole-planet test: every cell's height in metres, sorted, for the area curve. */
  heights?: number[];
};

/**
 * A feature test: one of Earth's tectonic features, set up on its own on the
 * bench (see `geometry.ts`), run for a while, and held against what the real
 * thing looks like.
 */
export type FeatureTest = {
  id: string;
  title: string;
  /** The places on Earth it stands for. */
  earth: string;
  /** What is set up and what should come of it. */
  about: string;
  years: number;
  /** Left out, the test runs on an ordinary random planet. */
  setup?: ScenarioSetup;
  /** The square looked through: its middle on the bench, and its width in km. */
  window: { x: number; north: number; widthKm: number };
  views: PlateSimView[];
  /** Settings that differ from the simulation's usual ones. */
  params?: Partial<PlateSimParams>;
  judge?: (outcome: Outcome) => Verdict;
  /**
   * Instead of a run of its own: other tests are run again one level
   * coarser, and their metrics compared with the ones they gave here.
   */
  compares?: string[];
};
