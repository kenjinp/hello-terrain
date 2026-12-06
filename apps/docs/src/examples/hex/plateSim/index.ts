import { Vector3, type WebGPURenderer } from "three/webgpu";
import { createStepRuntime } from "./systems/stepRuntime";
import { pulseHotspots } from "./behaviours/hotspots";
import { COUNTERS_PER_PLATE, PLANET_RADIUS_KM, PLATE_SIM_MAX_PLATES } from "./constants";
import { layOutPlanet, layOutScenario } from "./initialState";
import { describeTile, pickCell } from "./inspect";
import { reorganisePlates } from "./plates/reorganise";
import { mulberry32 } from "./random";
import { createProbe } from "./systems/probe";
import { createSplitPlate } from "./systems/splitPlate";
import {
  type Clock,
  DEFAULT_PARAMS,
  type Dice,
  PLATE_SIM_VIEWS,
  type Plate,
  type PlateSim,
  type PlateSimParams,
} from "./types";
import { measurePlanet } from "./measure";
import { takeSnapshot } from "./snapshot";
import type { Spreads } from "./world";
import { createColorNode } from "./views/colorNode";
import { sampleCrust } from "./views/crustSampler";
import { createWorld } from "./world";

export { PLATE_SIM_MAX_HOTSPOTS, PLATE_SIM_MAX_PLATES, PLATE_SIM_MAX_RATE } from "./constants";
export { DEFAULT_PARAMS, PLATE_SIM_FEATURES, PLATE_SIM_VIEWS } from "./types";
export { LAND_METRES, PLAINS, SEA_METRES } from "./constants";
export { MERCATOR_MAX_LATITUDE, mercatorDirection } from "./views/colorNode";
export type {
  Column,
  CrustSample,
  Dynamics,
  Measurements,
  ScenarioColumn,
  ScenarioSetup,
  Snapshot,
  PlateSim,
  PlateSimOptions,
  PlateSimParams,
  PlateSimStatus,
  PlateSimView,
  TileInfo,
} from "./types";

/**
 * Plate tectonics that keeps running: plates turn, crust rides on them, sea
 * floor is made where plates part and destroyed where they meet, and
 * continents that run into each other pile up into mountains.
 *
 * How the code is laid out:
 *
 * - `world.ts` is the shared state: the grid, the GPU buffers, the uniforms.
 *   `crust.ts` says how a parcel of crust is packed into those buffers.
 * - `systems/` contains movement, exchange and aging passes. A step moves
 *   once, exchanges as often as stability needs, then ages once;
 *   `splitPlate` runs when a plate rifts.
 * - `behaviours/` are the rules, one per file, that the two step passes are
 *   assembled from: arrivals, subduction, docking, spreading; squeeze,
 *   hotspots, relief, mountains, islands, sea floor.
 * - `systems/plateRotation` and `hotspotSources` advance GPU poses and source
 *   strengths. `plateReactions` solves GPU force balance and `mantleForcing`
 *   projects a prescribed-buoyancy Stokes flow. `plates/` still contains
 *   the CPU diagnostic census and fracture selection pending migration.
 * - `views/` turns the state into colours; `inspect.ts` and `systems/probe.ts`
 *   read one tile back for the pointer.
 * - `initialState.ts` lays out a new planet.
 *
 * This file only wires them together.
 */
export function createPlateSim(
  level: number,
  spreads: Partial<Spreads> = {},
  diagnostics: { trackInitialVolcanic?: boolean } = {},
): PlateSim {
  const world = createWorld(level, spreads, diagnostics.trackInitialVolcanic, true);
  const stepping = createStepRuntime(world);
  const splitPass = createSplitPlate(world);
  const probe = createProbe(world);
  const colorNode = createColorNode(world);
  const mapColorNode = createColorNode(world, "mercator");
  const windowColorNode = createColorNode(world, "window");

  const params: PlateSimParams = { ...DEFAULT_PARAMS };
  const plates: Plate[] = [];
  const dice: Dice = { next: mulberry32(1) };
  const clock: Clock = {
    time: 0,
    steps: 0,
    exchangeSteps: 0,
    lastExchangeSubsteps: 0,
    landShare: 0,
    nextSplit: 0,
    lastCounters: new Float64Array(PLATE_SIM_MAX_PLATES * COUNTERS_PER_PLATE),
    lastBalance: 0,
    owed: 0,
    repaying: 0,
    stepsAtLastRead: 0,
    dynamics: { forces: true, mantle: true, rifting: true },
  };
  let generation = 0;
  let advanceTail = Promise.resolve();
  let pendingAdvances = 0;
  let observationTail: Promise<unknown> = Promise.resolve();
  let pendingSystemReset = true;
  let riverRuns = 0;
  let pendingYears = 0;
  let phase = 0;
  let schedulerError = 0;

  const prepare = (renderer: WebGPURenderer) => {
    if (!pendingSystemReset) return;
    stepping.resetAuxiliaryState(renderer);
    pendingSystemReset = false;
  };
  const tick = (renderer: WebGPURenderer, batches: number) => {
    stepping.tick(renderer, batches);
    for (const buffer of [world.rest, world.crust, world.tag]) buffer.cpuCurrent = false;
    if (world.provenance) world.provenance.cpuCurrent = false;
    world.plates.attribute.clearUpdateRanges();
  };
  const observe = (renderer: WebGPURenderer) => {
    const requestedGeneration = generation;
    // Serialize copies of the reusable observation buffer. Submission never
    // awaits this tail; observations can report a past GPU queue position.
    const pending = observationTail.then(async () => {
      if (requestedGeneration !== generation) return;
      prepare(renderer);
      const observed = await stepping.observe(renderer);
      if (requestedGeneration !== generation) return;
      clock.time = observed[0] + observed[1];
      clock.steps = observed[10];
      clock.exchangeSteps = observed[12];
      clock.lastExchangeSubsteps = observed[11];
      pendingYears = observed[2] + observed[3];
      phase = observed[7];
      schedulerError = observed[14];
      riverRuns = observed[13];
      for (let p = 0; p < plates.length; p++) {
        const offset = 16 + p * 8;
        plates[p].active = observed[offset + 3] > 0;
        plates[p].spin = [observed[offset], observed[offset + 1], observed[offset + 2]];
        plates[p].load = [observed[offset + 4], observed[offset + 5], observed[offset + 6]];
      }
      if (schedulerError !== 0)
        throw new Error(`GPU physical-step scheduler error ${schedulerError}`);
      return observed;
    });
    observationTail = pending.catch(() => {});
    return pending;
  };

  const queueAdvance = (renderer: WebGPURenderer, span: number, absolute = false) => {
    const requestedGeneration = generation;
    pendingAdvances++;
    const pending = advanceTail
      .then(async () => {
        if (requestedGeneration !== generation) return;
        prepare(renderer);
        // Transitional request limit while fracture still uses the CPU
        // bridge. Bounded, retained-time interactive submission remains open.
        stepping.request(
          renderer,
          absolute ? span : Math.min(span, world.maxStepYears * 12),
          absolute,
        );
        for (;;) {
          tick(renderer, 8);
          const observed = await observe(renderer);
          if (requestedGeneration !== generation || !observed) return;
          if (observed[7] === 0 && observed[2] + observed[3] <= 0) break;
        }
      })
      .finally(() => {
        if (requestedGeneration === generation) pendingAdvances--;
      });
    // Serialize callers while still returning each operation's own error.
    advanceTail = pending.catch(() => {});
    return pending;
  };

  return {
    level,
    bytes:
      world.slotCount * 16 * 6 +
      world.plates.attribute.array.byteLength +
      world.plateFlow.attribute.array.byteLength +
      world.counters.data.byteLength +
      stepping.bytes,
    colorNode,
    mapColorNode,
    windowColorNode,
    setWindow(center, up, widthKm) {
      const { windowCenter, windowRight, windowUp, windowTan } = world.uniforms;
      const c = new Vector3(...center).normalize();
      // East is up-cross-centre for a viewer outside the planet; then true up.
      const right = new Vector3(...up).cross(c).normalize();
      windowCenter.value.copy(c);
      windowRight.value.copy(right);
      windowUp.value.copy(c.clone().cross(right).normalize());
      windowTan.value = Math.tan(widthKm / 2 / PLANET_RADIUS_KM);
    },
    cellAngle: world.cellAngle,
    sampleCrust: (direction) => sampleCrust(world, direction),
    setView(name) {
      world.uniforms.view.value = PLATE_SIM_VIEWS.indexOf(name);
    },
    setJitter(on) {
      world.uniforms.jitter.value = on ? 1 : 0;
    },
    setParams(next) {
      Object.assign(params, next);
      const { uniforms } = world;
      uniforms.mountainRate.value = params.mountainRate;
      uniforms.arcRate.value = params.arcRate;
      uniforms.erosionRate.value = params.erosionRate;
      uniforms.hotspotRate.value = params.hotspotRate;
      uniforms.hotspotCount.value = params.hotspots;
      uniforms.slabPull.value = params.slabPull;
      uniforms.collisionGrip.value = params.collisionGrip;
      uniforms.shelfDrop.value = world.shelfStep(params.shelfWidthKm);
      uniforms.landCarry.value = world.landCarryFor(params.crumpleDepthKm);
      pulseHotspots(world, params.hotspots, clock.time);
    },
    reset(options) {
      generation++;
      pendingAdvances = 0;
      pendingSystemReset = true;
      riverRuns = 0;
      pendingYears = phase = schedulerError = 0;
      layOutPlanet(world, options, params, plates, clock, dice);
    },
    resetScenario(setup) {
      generation++;
      pendingAdvances = 0;
      pendingSystemReset = true;
      riverRuns = 0;
      pendingYears = phase = schedulerError = 0;
      params.hotspots = layOutScenario(world, setup, plates, clock, dice);
      world.uniforms.hotspotCount.value = params.hotspots;
      pulseHotspots(world, params.hotspots, clock.time);
    },
    snapshot: (renderer) => takeSnapshot(world, renderer, plates, clock),
    submit(renderer, years, batches = 1) {
      if (pendingAdvances > 0)
        throw new Error("Cannot submit while diagnostic advancement is pending");
      if (!Number.isFinite(years) || years < 0 || !Number.isFinite(Math.fround(years)))
        throw new Error("Requested time must be finite, nonnegative and representable");
      if (!Number.isInteger(batches) || batches < 1 || batches > 8)
        throw new Error("Submission must contain one to eight GPU batches");
      prepare(renderer);
      if (years > 0) stepping.request(renderer, years);
      tick(renderer, batches);
    },
    observe: async (renderer) => {
      await observe(renderer);
    },
    advance: (renderer, span) => queueAdvance(renderer, span),
    advanceTo: (renderer, time) => queueAdvance(renderer, time, true),
    reorganise: (renderer) => reorganisePlates(world, renderer, splitPass, plates, clock, dice),
    pick: (direction) => pickCell(world, direction, world.uniforms.jitter.value > 0.5),
    setHover(cell) {
      world.uniforms.hoverSlot.value = cell ? cell.slot : -1;
    },
    inspect: async (renderer, cell) =>
      describeTile(world, plates, cell, await probe.read(renderer, cell.slot)),
    measure: (renderer) => measurePlanet(world, renderer, plates, clock),
    status: () => ({
      time: clock.time,
      plates: plates.filter((plate) => plate.active).length,
      steps: clock.steps,
      exchangeSteps: clock.exchangeSteps,
      lastExchangeSubsteps: clock.lastExchangeSubsteps,
      rivers: { runs: riverRuns, bytes: stepping.riverBytes },
      work: { pendingYears, phase, error: schedulerError },
      land: clock.landShare,
      owed: clock.owed,
      repaying: clock.repaying,
      plateSpeedsCmPerYear: plates
        .filter((plate) => plate.active)
        .map((plate) => Math.hypot(...plate.spin) * PLANET_RADIUS_KM * 0.1),
    }),
    dispose() {
      generation++;
      splitPass.dispose();
      stepping.dispose();
      probe.dispose();
    },
  };
}
