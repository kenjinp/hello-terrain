import type { WebGPURenderer } from "three/webgpu";
import { createPlateSim, DEFAULT_PARAMS } from "../index";
import type { ScenarioSetup, Snapshot } from "../types";

/** Fixed submission never uses observations to choose physical work. The
 * diagnostic completion API is the independent lifecycle reference here. */
export async function checkSubmission(renderer: WebGPURenderer, level = 8) {
  const sim = createPlateSim(level, { erosion: 0, sediment: 0, collapse: 0, creep: 0 });
  const setup: ScenarioSetup = {
    plates: [{ spin: [0.001, -0.002, 0.0015] }],
    paint: ([x, y, z]) => ({
      plate: 0,
      crustKm: 35 + 5 * x * y,
      sediment: 200 + 50 * z,
      age: 80,
    }),
  };
  const cases: Array<{ name: string; pass: boolean; [key: string]: unknown }> = [];
  const readback = renderer.getArrayBufferAsync;
  const compute = renderer.compute;
  let reads = 0,
    submits = 0;
  renderer.getArrayBufferAsync = function (...args) {
    reads++;
    return readback.apply(this, args);
  };
  renderer.compute = function (...args) {
    submits++;
    return compute.apply(this, args);
  };
  const packed = (snapshot: Snapshot) => {
    const values: number[] = [];
    snapshot.forEachCell((c) => values.push(c.crustKm, c.sediment, c.volcanic, c.age, c.squeeze));
    return new Float64Array(values);
  };
  const difference = (a: Float64Array, b: Float64Array) => {
    let changed = 0,
      maximum = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) changed++;
      maximum = Math.max(maximum, Math.abs(a[i] - b[i]));
    }
    return { changed, maximum };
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
    await sim.advanceTo(renderer, 0.375);
    const reference = packed(await sim.snapshot(renderer));
    const referenceStatus = sim.status();
    for (const batches of [1, 4, 8]) {
      sim.resetScenario(setup);
      const before = reads;
      sim.submit(renderer, 0.375, batches);
      for (let ticks = batches; ticks < 96; ticks += batches) sim.submit(renderer, 0, batches);
      const submittedReads = reads - before;
      await sim.observe(renderer);
      const status = sim.status();
      const delta = difference(reference, packed(await sim.snapshot(renderer)));
      cases.push({
        name: `${batches}-batch submissions match diagnostic completion exactly`,
        ...delta,
        submittedReads,
        time: status.time,
        steps: status.steps,
        pass:
          submittedReads === 0 &&
          delta.changed === 0 &&
          status.time === 0.375 &&
          status.steps === referenceStatus.steps &&
          status.exchangeSteps === referenceStatus.exchangeSteps &&
          status.work.pendingYears === 0 &&
          status.work.phase === 0,
      });
    }
    sim.resetScenario(setup);
    sim.submit(renderer, 10);
    await sim.observe(renderer);
    const retained = sim.status();
    const counts = { reads, submits };
    await sim.observe(renderer);
    const repeated = sim.status();
    cases.push({
      name: "one batch retains the full request; observation never advances it",
      time: retained.time,
      pending: retained.work.pendingYears,
      steps: retained.steps,
      observationComputes: submits - counts.submits,
      pass:
        retained.steps <= 1 &&
        retained.work.pendingYears > 9 &&
        Math.abs(retained.time + retained.work.pendingYears - 10) < 1e-12 &&
        JSON.stringify(repeated) === JSON.stringify(retained) &&
        submits - counts.submits === 1,
    });

    // New requests arrive between fixed batches, without inspecting GPU phase.
    sim.resetScenario(setup);
    const before = reads;
    for (let i = 0; i < 32; i++) sim.submit(renderer, 0.03125);
    for (let i = 0; i < 224; i++) sim.submit(renderer, 0);
    const submittedReads = reads - before;
    await sim.observe(renderer);
    const extended = sim.status();
    cases.push({
      name: "interleaved requests retain time and complete the exact river barrier",
      submittedReads,
      time: extended.time,
      rivers: extended.rivers.runs,
      pass:
        submittedReads === 0 &&
        extended.time === 1 &&
        extended.rivers.runs === 1 &&
        extended.work.pendingYears === 0 &&
        extended.work.phase === 0,
    });

    sim.resetScenario(setup);
    sim.submit(renderer, 10);
    const observation = sim.observe(renderer);
    await Promise.resolve();
    sim.resetScenario(setup);
    sim.submit(renderer, 0.375, 8);
    for (let i = 0; i < 11; i++) sim.submit(renderer, 0, 8);
    await observation;
    await sim.observe(renderer);
    const resetDelta = difference(reference, packed(await sim.snapshot(renderer)));
    cases.push({
      name: "reset cancels submitted work and an unfinished diagnostic readback",
      ...resetDelta,
      time: sim.status().time,
      pass:
        resetDelta.changed === 0 &&
        sim.status().time === 0.375 &&
        sim.status().work.pendingYears === 0,
    });

    sim.resetScenario(setup);
    const pending = sim.advanceTo(renderer, 0.375);
    let rejected = false;
    try {
      sim.submit(renderer, 1);
    } catch {
      rejected = true;
    }
    await pending;
    sim.submit(renderer, 0);
    await sim.observe(renderer);
    cases.push({
      name: "diagnostic completion excludes overlapping submissions and releases its guard",
      pass: rejected && sim.status().time === 0.375 && sim.status().work.pendingYears === 0,
    });

    sim.resetScenario(setup);
    const oldDrain = sim.advanceTo(renderer, 10);
    await Promise.resolve();
    sim.resetScenario(setup);
    sim.submit(renderer, 0.375, 8);
    for (let i = 0; i < 11; i++) sim.submit(renderer, 0, 8);
    await oldDrain;
    await sim.observe(renderer);
    const cancelledDelta = difference(reference, packed(await sim.snapshot(renderer)));
    cases.push({
      name: "reset releases an old diagnostic drain for new bounded work",
      ...cancelledDelta,
      pass:
        cancelledDelta.changed === 0 &&
        sim.status().time === 0.375 &&
        sim.status().work.pendingYears === 0,
    });

    const invalidBefore = { reads, submits };
    let invalidRejected = 0;
    for (const [years, batches] of [
      [-1, 1],
      [NaN, 1],
      [Infinity, 1],
      [1e300, 1],
      [1, 0],
      [1, 9],
      [1, 1.5],
      [1, NaN],
    ]) {
      try {
        sim.submit(renderer, years, batches);
      } catch {
        invalidRejected++;
      }
    }
    cases.push({
      name: "invalid requests fail before any GPU operation",
      invalidRejected,
      pass:
        invalidRejected === 8 && reads === invalidBefore.reads && submits === invalidBefore.submits,
    });
  } finally {
    renderer.getArrayBufferAsync = readback;
    renderer.compute = compute;
    sim.dispose();
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
