import type { WebGPURenderer } from "three/webgpu";
import { SEDIMENT_SOLID_FRACTION } from "../behaviours/rockColumns";
import { createPlateSim, DEFAULT_PARAMS } from "../index";
import type { ScenarioSetup, Snapshot } from "../types";

/** A bounded public submission must preserve an unfinished physical river and
 * force solve across frames. All variants submit the same total requested time;
 * no observation chooses how many batches to execute. */
export async function checkRiverSubmission(
  renderer: WebGPURenderer,
  level = 8,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const sim = createPlateSim(level, { sediment: 0, collapse: 0, creep: 0 });
  const setup: ScenarioSetup = {
    plates: [{ spin: [0, 0, 0.001] }],
    paint: ([, , z]) => ({ plate: 0, age: 200, crustKm: Math.max(0, 35 + 26.4 * (z - 0.25)) }),
    dynamics: { forces: true, mantle: true, rifting: false },
  };
  const pack = (snapshot: Snapshot) => {
    const values: number[] = [];
    let solid = 0;
    snapshot.forEachCell((c) => {
      values.push(c.crustKm, c.sediment, c.volcanic, c.age, c.squeeze);
      solid += c.crustKm + (c.sediment / 1000) * SEDIMENT_SOLID_FRACTION + c.volcanic / 1000;
    });
    return { values: new Float64Array(values), solid, spins: snapshot.spins };
  };
  const cases: Array<{ name: string; pass: boolean; [key: string]: unknown }> = [];
  const readback = renderer.getArrayBufferAsync;
  let reads = 0;
  renderer.getArrayBufferAsync = function (...args) {
    reads++;
    return readback.apply(this, args);
  };
  try {
    sim.setParams({ ...DEFAULT_PARAMS, mountainRate: 0, arcRate: 0, hotspotRate: 0, hotspots: 0 });
    sim.resetScenario(setup);
    const initial = pack(await sim.snapshot(renderer));
    await sim.advanceTo(renderer, 1.125);
    const reference = pack(await sim.snapshot(renderer));
    const referenceStatus = sim.status();
    let eroded = 0;
    for (let i = 0; i < initial.values.length; i += 5)
      eroded += initial.values[i] - reference.values[i];
    cases.push({
      name: "reference crosses an active river and GPU force barrier",
      eroded,
      inventoryError: Math.abs(reference.solid / initial.solid - 1),
      pass:
        referenceStatus.time === 1.125 &&
        referenceStatus.rivers.runs === 1 &&
        eroded > 0 &&
        Math.abs(reference.solid / initial.solid - 1) < 2e-6,
    });
    const totalBatches = 2 ** level + 1536;
    for (const batches of [1, 8]) {
      sim.resetScenario(setup);
      const beforeReads = reads;
      const submit = () => {
        sim.submit(renderer, 1.125, batches);
        for (let tick = batches; tick < totalBatches; tick += batches)
          sim.submit(renderer, 0, batches);
      };
      const timing = timed ? await timed(submit) : (submit(), undefined);
      const submissionReads = reads - beforeReads;
      await sim.observe(renderer);
      const status = sim.status();
      const actual = pack(await sim.snapshot(renderer));
      let changed = 0,
        maximum = 0;
      for (let i = 0; i < actual.values.length; i++) {
        if (actual.values[i] !== reference.values[i]) changed++;
        maximum = Math.max(maximum, Math.abs(actual.values[i] - reference.values[i]));
      }
      cases.push({
        name: `${batches}-batch river/force submissions reproduce every material value`,
        batches,
        totalBatches,
        submissionReads,
        changed,
        maximum,
        time: status.time,
        steps: status.steps,
        rivers: status.rivers.runs,
        pending: status.work.pendingYears,
        timing,
        pass:
          submissionReads === 0 &&
          changed === 0 &&
          JSON.stringify(actual.spins) === JSON.stringify(reference.spins) &&
          status.time === referenceStatus.time &&
          status.steps === referenceStatus.steps &&
          status.exchangeSteps === referenceStatus.exchangeSteps &&
          status.rivers.runs === 1 &&
          status.work.pendingYears === 0 &&
          status.work.phase === 0,
      });
    }
  } finally {
    renderer.getArrayBufferAsync = readback;
    sim.dispose();
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
