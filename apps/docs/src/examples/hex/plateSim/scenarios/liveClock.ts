import type { WebGPURenderer } from "three/webgpu";
import { createPlateSim, DEFAULT_PARAMS } from "../index";
import type { ScenarioSetup } from "../types";

/** Public runtime: serialized requests, river barriers and reset generations. */
export async function checkLiveClock(renderer: WebGPURenderer, level = 5) {
  const sim = createPlateSim(level, { erosion: 0, sediment: 0, collapse: 0, creep: 0 });
  const setup: ScenarioSetup = {
    plates: [{ spin: [0, 0, 0] }],
    paint: () => ({ plate: 0, crustKm: 40, age: 80 }),
  };
  const cases: Array<{
    name: string;
    time: number;
    expectedTime: number;
    ageError: number;
    columnError: number;
    steps: number;
    rivers: number;
    pass: boolean;
  }> = [];
  const inspect = async (
    name: string,
    expectedTime: number,
    expectedRivers?: number,
    expectedSteps?: number,
    precision = 2e-7,
  ) => {
    const snapshot = await sim.snapshot(renderer);
    let ageError = 0,
      columnError = 0;
    snapshot.forEachCell((column) => {
      ageError = Math.max(ageError, Math.abs(column.age - (80 + expectedTime)));
      columnError = Math.max(columnError, Math.abs(column.crustKm - 40));
    });
    const status = sim.status();
    cases.push({
      name,
      time: status.time,
      expectedTime,
      ageError,
      columnError,
      steps: status.steps,
      rivers: status.rivers.runs,
      pass:
        Math.abs(status.time - expectedTime) < precision &&
        ageError < 2e-3 &&
        columnError < 1e-4 &&
        (expectedRivers === undefined || status.rivers.runs === expectedRivers) &&
        (expectedSteps === undefined || status.steps === expectedSteps),
    });
  };
  try {
    sim.setParams({
      ...DEFAULT_PARAMS,
      mountainRate: 0,
      erosionRate: 0,
      hotspotRate: 0,
      arcRate: 0,
      hotspots: 0,
    });
    sim.resetScenario(setup);
    await Promise.all([sim.advance(renderer, 0.1), sim.advance(renderer, 0.2)]);
    await inspect(
      "serialized requests retain both intervals including low components",
      0.3,
      0,
      undefined,
      1e-14,
    );
    while (sim.status().time < 2.25 - 1e-7)
      await sim.advance(renderer, Math.min(0.2, 2.25 - sim.status().time));
    await inspect("cross two physical river barriers", 2.25, 2);
    await sim.advanceTo(renderer, 3);
    await inspect("absolute integer endpoint includes its final river", 3, 3, undefined, 1e-14);
    const completedSteps = sim.status().steps;
    await sim.advanceTo(renderer, 3);
    await sim.advanceTo(renderer, 2);
    await inspect("equal and earlier absolute endpoints are inert", 3, 3, completedSteps, 1e-14);
    sim.resetScenario(setup);
    await sim.advance(renderer, 0.125);
    await inspect("reset clears GPU time and pending work", 0.125);
    const old = sim.advance(renderer, 0.25);
    sim.resetScenario(setup);
    await old;
    await inspect("queued request from previous generation is cancelled", 0);
    await sim.advance(renderer, 0.125);
    await inspect("new generation advances normally", 0.125);
    const submitted = sim.advanceTo(renderer, 10);
    // Allow the first GPU batch to be submitted, then reset while its diagnostic
    // readback is unresolved. The retained target must not leak into the reset.
    await Promise.resolve();
    sim.resetScenario(setup);
    await submitted;
    await sim.advanceTo(renderer, 0.25);
    await inspect("reset cancels a submitted absolute endpoint", 0.25, 0, undefined, 1e-14);
  } finally {
    sim.dispose();
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
