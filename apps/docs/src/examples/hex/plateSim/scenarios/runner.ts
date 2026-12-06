import {
  Mesh,
  MeshBasicNodeMaterial,
  OrthographicCamera,
  PlaneGeometry,
  RenderTarget,
  Scene,
  type WebGPURenderer,
} from "three/webgpu";
import { DEFAULT_PARAMS, createPlateSim } from "../index";
import type { PlateSim, PlateSimView } from "../types";
import { NORTH, place } from "./geometry";
import { FEATURE_TESTS, compareLevels } from "./tests";
import type { FeatureTest, Verdict } from "./types";

/** A picture of the bench in one of the simulation's views. */
export type MapImage = { view: PlateSimView; pixels: Uint8ClampedArray; size: number };

export type TestResult = {
  id: string;
  level: number;
  verdict: Verdict;
  maps: MapImage[];
  seconds: number;
  steps: number;
};

const MAP_SIZE = 384;
/** The planet the whole-planet test runs on. */
const PLANET = { plates: 9, land: 0.3, seed: 4 };

/**
 * Runner: carries out feature tests on a renderer. A simulation is built
 * once for each level asked for and laid out afresh for every test.
 */
export function createRunner(renderer: WebGPURenderer) {
  type Bench = { sim: PlateSim; window: MeshBasicNodeMaterial; map: MeshBasicNodeMaterial };
  const benches = new Map<string, Bench>();
  const scene = new Scene();
  const square = new Mesh(new PlaneGeometry(2, 2));
  scene.add(square);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  camera.position.z = 1;
  const target = new RenderTarget(MAP_SIZE, MAP_SIZE);

  const benchFor = (level: number, trackInitialVolcanic: boolean): Bench => {
    const key = `${level}:${trackInitialVolcanic}`;
    let bench = benches.get(key);
    if (!bench) {
      const sim = createPlateSim(level, {}, { trackInitialVolcanic });
      const window = new MeshBasicNodeMaterial();
      window.colorNode = sim.windowColorNode;
      const map = new MeshBasicNodeMaterial();
      map.colorNode = sim.mapColorNode;
      bench = { sim, window, map };
      benches.set(key, bench);
    }
    return bench;
  };

  const photograph = async (bench: Bench, test: FeatureTest): Promise<MapImage[]> => {
    const { sim } = bench;
    square.material = test.setup ? bench.window : bench.map;
    sim.setWindow(place(test.window.x, test.window.north), NORTH, test.window.widthKm);
    const maps: MapImage[] = [];
    for (const view of test.views) {
      sim.setView(view);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      const read = await renderer.readRenderTargetPixelsAsync(target, 0, 0, MAP_SIZE, MAP_SIZE);
      const pixels = new Uint8ClampedArray(read.length);
      for (let k = 0; k < read.length; k++) pixels[k] = k % 4 === 3 ? 255 : read[k];
      maps.push({ view, pixels, size: MAP_SIZE });
    }
    return maps;
  };

  /** Set a test up, run it for its years and judge what came of it. */
  async function run(
    test: FeatureTest,
    level: number,
    onProgress: (share: number) => void = () => {},
  ): Promise<TestResult> {
    if (!test.judge) throw new Error(`${test.id} has no run of its own`);
    const began = performance.now();
    const bench = benchFor(level, test.id === "accretion");
    const { sim } = bench;
    sim.setParams({ ...DEFAULT_PARAMS, ...test.params });
    if (test.setup) sim.resetScenario(test.setup);
    else sim.reset(PLANET);
    const start = await sim.snapshot(renderer);
    let calls = 0;
    while (sim.status().time < test.years - 1e-6) {
      if (test.years - sim.status().time <= 2) await sim.advanceTo(renderer, test.years);
      else await sim.advance(renderer, 2);
      if (++calls % 3 === 0) {
        await sim.reorganise(renderer);
        onProgress(sim.status().time / test.years);
      }
    }
    // The progress loop's tolerance must not omit a river at an integer-Myr
    // endpoint. Submit the absolute endpoint to the compensated GPU clock.
    await sim.advanceTo(renderer, test.years);
    const targetHigh = Math.fround(test.years),
      targetTime = targetHigh + Math.fround(test.years - targetHigh);
    const finalClock = sim.status();
    if (finalClock.time !== targetTime || finalClock.rivers.runs !== Math.floor(test.years))
      throw new Error(`${test.id}: requested endpoint or final river barrier was not completed`);
    await sim.reorganise(renderer);
    const end = await sim.snapshot(renderer);
    const measured = await sim.measure(renderer);
    if (test.years > 0 && measured.plates === 0)
      throw new Error(`${test.id}: no live plates after the run; check GPU execution`);
    const verdict = test.judge({ level, start, end, measured, sim });
    const maps = await photograph(bench, test);
    onProgress(1);
    return {
      id: test.id,
      level,
      verdict,
      maps,
      seconds: (performance.now() - began) / 1000,
      steps: sim.status().steps,
    };
  }

  /**
   * A test that compares others across levels: run each of them again one
   * level coarser and hold the numbers side by side. `known` are results
   * already to hand at the finer level; any that are missing are run.
   */
  async function compare(
    test: FeatureTest,
    level: number,
    known: Map<string, TestResult>,
    onProgress: (share: number) => void = () => {},
  ): Promise<TestResult> {
    const began = performance.now();
    const ids = test.compares ?? [];
    const runsByLevel: { level: number; id: string; metrics: Record<string, number> }[] = [];
    const titles: Record<string, string> = {};
    let steps = 0;
    for (const [k, id] of ids.entries()) {
      const other = FEATURE_TESTS.find((candidate) => candidate.id === id);
      if (!other) continue;
      titles[id] = other.title;
      const share = (part: number) => onProgress((k + part) / ids.length);
      const fine =
        known.get(id)?.level === level
          ? (known.get(id) as TestResult)
          : await run(other, level, (s) => share(s * 0.6));
      const coarse = await run(other, level - 1, (s) => share(0.6 + s * 0.4));
      steps += coarse.steps;
      for (const result of [fine, coarse])
        runsByLevel.push({ level: result.level, id, metrics: result.verdict.metrics ?? {} });
    }
    onProgress(1);
    return {
      id: test.id,
      level,
      verdict: { checks: compareLevels(runsByLevel, titles) },
      maps: [],
      seconds: (performance.now() - began) / 1000,
      steps,
    };
  }

  return {
    run,
    compare,
    dispose() {
      for (const bench of benches.values()) {
        bench.sim.dispose();
        bench.window.dispose();
        bench.map.dispose();
      }
      benches.clear();
      square.geometry.dispose();
      target.dispose();
    },
  };
}

export type Runner = ReturnType<typeof createRunner>;
