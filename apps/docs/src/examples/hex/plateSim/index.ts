import { Vector3 } from "three/webgpu";
import { pulseHotspots } from "./behaviours/hotspots";
import { exchangeSubsteps } from "./behaviours/exchange";
import {
  COUNTERS_PER_PLATE,
  COUNTER_MAX_CRUST,
  MAX_CRUST_SCALE,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_PLATES,
} from "./constants";
import { layOutPlanet, layOutScenario } from "./initialState";
import { describeTile, pickCell } from "./inspect";
import { turnPlates, uploadPlates } from "./plates/motion";
import { reorganisePlates } from "./plates/reorganise";
import { mulberry32 } from "./random";
import { createAgeCrust } from "./systems/ageCrust";
import { createExchangeCrust } from "./systems/exchangeCrust";
import { createMoveCrust } from "./systems/moveCrust";
import { createProbe } from "./systems/probe";
import { createRiverErosion } from "./systems/riverErosion";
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
 * - `plates/` is what the plates themselves do, on the CPU: motion, census,
 *   forces (what sets each plate's speed), mantle (the flow beneath),
 *   rifting.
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
  const world = createWorld(level, spreads, diagnostics.trackInitialVolcanic);
  const movePass = createMoveCrust(world);
  const agePass = createAgeCrust(world);
  const exchangePasses = [createExchangeCrust(world, 1), createExchangeCrust(world, 0)];
  const splitPass = createSplitPlate(world);
  const probe = createProbe(world);
  const rivers = createRiverErosion(world);
  const colorNode = createColorNode(world);
  const mapColorNode = createColorNode(world, "mercator");
  const windowColorNode = createColorNode(world, "window");

  const params: PlateSimParams = { ...DEFAULT_PARAMS };
  const tuning = { slabPull: params.slabPull, collisionGrip: params.collisionGrip };
  const plates: Plate[] = [];
  const dice: Dice = { next: mulberry32(1) };
  const clock: Clock = {
    time: 0,
    steps: 0,
    exchangeSteps: 0,
    lastExchangeSubsteps: 0,
    landShare: 0,
    nextSplit: 0,
    nextTurn: 0,
    lastCounters: new Float64Array(PLATE_SIM_MAX_PLATES * COUNTERS_PER_PLATE),
    lastBalance: 0,
    owed: 0,
    repaying: 0,
    stepsAtLastRead: 0,
    dynamics: { forces: true, mantle: true, rifting: true },
  };
  let generation = 0;
  let advanceTail = Promise.resolve();
  let lastRiverTime = 0;
  // A fixed physical cadence gives both grids the same implicit erosion
  // solve, independently of rendering and plate-reorganisation frequency.
  const riverInterval = 1;

  return {
    level,
    bytes: world.slotCount * 16 * 6 + (world.provenance?.bytes ?? 0),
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
      tuning.slabPull = params.slabPull;
      tuning.collisionGrip = params.collisionGrip;
      uniforms.shelfDrop.value = world.shelfStep(params.shelfWidthKm);
      uniforms.landCarry.value = world.landCarryFor(params.crumpleDepthKm);
      pulseHotspots(world, params.hotspots, clock.time);
    },
    reset(options) {
      generation++;
      lastRiverTime = 0;
      rivers.reset();
      layOutPlanet(world, options, params, plates, clock, dice);
    },
    resetScenario(setup) {
      generation++;
      lastRiverTime = 0;
      rivers.reset();
      params.hotspots = layOutScenario(world, setup, plates, clock, dice);
      pulseHotspots(world, params.hotspots, clock.time);
    },
    snapshot: (renderer) => takeSnapshot(world, renderer, plates, clock),
    advance(renderer, span) {
      const requestedGeneration = generation;
      const pending = advanceTail.then(async () => {
        if (requestedGeneration !== generation) return;
        // A long pause must not turn into one enormous catch-up.
        let left = Math.min(span, world.maxStepYears * 12);
        while (left > 1e-9) {
          // Include deformation in the transport Courant bound as well as
          // rigid rotation, including when the shortening control is raised.
          const maximumStep = world.maxStepYears / (2 + Math.max(params.mountainRate, 0));
          const dt = Math.min(left, maximumStep, lastRiverTime + riverInterval - clock.time);
          left -= dt;
          turnPlates(plates, dt);
          uploadPlates(world, plates);
          pulseHotspots(world, params.hotspots, clock.time);
          world.uniforms.years.value = dt;
          renderer.compute(movePass as never);
          for (const buffer of [world.rest, world.crust, world.tag]) buffer.cpuCurrent = false;
          if (world.provenance) world.provenance.cpuCurrent = false;
          const counters = new Uint32Array(
            await renderer.getArrayBufferAsync(world.counters.attribute),
          );
          // Reset or disposal can happen while a readback is in flight.
          if (requestedGeneration !== generation) return;
          // Three uploads the entire array when creating a storage buffer,
          // but only later updates consume its ranges. Clear the initial
          // ranges after the move finishes so a second upload cannot restore
          // the CPU's reset-time provenance over the GPU's advanced state.
          world.plates.attribute.clearUpdateRanges();
          const maximumCrust = counters[COUNTER_MAX_CRUST] / MAX_CRUST_SCALE;
          const exchanges = exchangeSubsteps(world, dt, maximumCrust, params.erosionRate);
          counters[COUNTER_MAX_CRUST] = 0;
          world.counters.data.set(counters);
          world.counters.attribute.needsUpdate = true;
          world.uniforms.exchangeYears.value = dt / exchanges;
          for (let step = 0; step < exchanges - 1; step++) {
            renderer.compute(exchangePasses[step % 2] as never);
          }
          renderer.compute(agePass as never);
          clock.time += dt;
          clock.steps++;
          clock.exchangeSteps += exchanges;
          clock.lastExchangeSubsteps = exchanges;
          if (clock.time >= lastRiverTime + riverInterval - 1e-9) {
            await rivers.run(
              renderer,
              riverInterval,
              params.erosionRate,
              () => requestedGeneration === generation,
            );
            if (requestedGeneration !== generation) return;
            lastRiverTime += riverInterval;
          }
        }
      });
      // Serialize callers while still returning each operation's own error.
      advanceTail = pending.catch(() => {});
      return pending;
    },
    reorganise: (renderer) =>
      reorganisePlates(world, renderer, splitPass, plates, clock, dice, tuning),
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
      rivers: rivers.status(),
      land: clock.landShare,
      owed: clock.owed,
      repaying: clock.repaying,
      plateSpeedsCmPerYear: plates
        .filter((plate) => plate.active)
        .map((plate) => Math.hypot(...plate.spin) * PLANET_RADIUS_KM * 0.1),
    }),
    dispose() {
      generation++;
      for (const pass of [movePass, agePass, ...exchangePasses, splitPass]) pass.dispose();
      probe.dispose();
    },
  };
}
