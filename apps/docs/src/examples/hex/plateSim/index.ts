import { PLATE_SIM_MAX_HOTSPOTS, PLATE_SIM_MAX_PLATES } from "./constants";
import { layOutPlanet } from "./initialState";
import { turnPlates, uploadPlates } from "./plates/motion";
import { reorganisePlates } from "./plates/reorganise";
import { mulberry32 } from "./random";
import { createAgeCrust } from "./systems/ageCrust";
import { createMoveCrust } from "./systems/moveCrust";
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
import { createColorNode } from "./views/colorNode";
import { createWorld } from "./world";

export { PLATE_SIM_MAX_HOTSPOTS, PLATE_SIM_MAX_PLATES, PLATE_SIM_MAX_RATE } from "./constants";
export { DEFAULT_PARAMS, PLATE_SIM_FEATURES, PLATE_SIM_VIEWS } from "./types";
export type {
  PlateSim,
  PlateSimOptions,
  PlateSimParams,
  PlateSimStatus,
  PlateSimView,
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
 * - `systems/` are the three compute passes. A step is `moveCrust` then
 *   `ageCrust`; `splitPlate` runs when a plate rifts.
 * - `behaviours/` are the rules, one per file, that the two step passes are
 *   assembled from: arrivals, subduction, docking, spreading; squeeze,
 *   hotspots, relief, mountains, islands, sea floor.
 * - `plates/` is what the plates themselves do, on the CPU: motion, census,
 *   welding, wandering, rifting.
 * - `views/` turns the state into colours.
 * - `initialState.ts` lays out a new planet.
 *
 * This file only wires them together.
 */
export function createPlateSim(level: number): PlateSim {
  const world = createWorld(level);
  const movePass = createMoveCrust(world);
  const agePass = createAgeCrust(world);
  const splitPass = createSplitPlate(world);
  const colorNode = createColorNode(world);

  const params: PlateSimParams = { ...DEFAULT_PARAMS };
  const plates: Plate[] = [];
  const dice: Dice = { next: mulberry32(1) };
  const clock: Clock = {
    time: 0,
    steps: 0,
    landShare: 0,
    nextSplit: 0,
    nextTurn: 0,
    lastCounters: new Float64Array(PLATE_SIM_MAX_PLATES * 3),
    stepsAtLastRead: 0,
  };

  return {
    level,
    bytes: world.slotCount * 16 * 6,
    colorNode,
    setView(name) {
      world.uniforms.view.value = PLATE_SIM_VIEWS.indexOf(name);
    },
    setJitter(on) {
      world.uniforms.jitter.value = on ? 1 : 0;
    },
    setParams(next) {
      Object.assign(params, next);
      const { uniforms, hotspots } = world;
      uniforms.mountainRate.value = params.mountainRate;
      uniforms.arcRate.value = params.arcRate;
      uniforms.erosionRate.value = params.erosionRate;
      uniforms.hotspotRate.value = params.hotspotRate;
      uniforms.shelfDrop.value = world.shelfStep(params.shelfWidthKm);
      uniforms.landCarry.value = world.landCarryFor(params.crumpleDepthKm);
      for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++)
        hotspots.data[h * 4 + 3] = h < params.hotspots ? 1 : 0;
      hotspots.attribute.needsUpdate = true;
    },
    reset(options) {
      layOutPlanet(world, options, params, plates, clock, dice);
    },
    advance(renderer, span) {
      // A long pause must not turn into one enormous catch-up.
      let left = Math.min(span, world.maxStepYears * 12);
      while (left > 1e-9) {
        const dt = Math.min(left, world.maxStepYears);
        left -= dt;
        turnPlates(plates, dt);
        uploadPlates(world, plates);
        world.uniforms.years.value = dt;
        renderer.compute(movePass as never);
        renderer.compute(agePass as never);
        clock.time += dt;
        clock.steps++;
      }
    },
    reorganise: (renderer) => reorganisePlates(world, renderer, splitPass, plates, clock, dice),
    status: () => ({
      time: clock.time,
      plates: plates.filter((plate) => plate.active).length,
      steps: clock.steps,
      land: clock.landShare,
    }),
    dispose() {
      for (const pass of [movePass, agePass, splitPass]) pass.dispose();
    },
  };
}
