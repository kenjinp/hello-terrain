import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import { atomicLoad, atomicStore, float, uint } from "three/tsl";
import type { WebGPURenderer } from "three/webgpu";
import { requiredExchangeCount } from "../behaviours/exchange";
import {
  COUNTER_MAX_CRUST,
  CRUST_KM_PER_HEIGHT,
  MAX_CRUST_SCALE,
  PLANET_RADIUS_KM,
  PLATE_SIM_MAX_PLATES,
} from "../constants";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { uploadPlates } from "../plates/motion";
import { createAgeCrust } from "../systems/ageCrust";
import { createExchangeCrust } from "../systems/exchangeCrust";
import { createMoveCrust } from "../systems/moveCrust";
import { createPlateRotation } from "../systems/plateRotation";
import { createPlateCensus } from "../systems/plateCensus";
import { createStepSchedule } from "../systems/stepSchedule";
import { createWorld } from "../world";

/**
 * Actual motion/exchange/age builders, sharing the clock's source binding.
 * The stationary P4 spherical mode has an analytic diffusion decay. Total time
 * stays below the first river barrier, isolating this integration from rivers.
 */
export async function checkSharedClock(renderer: WebGPURenderer, level = 5) {
  const results = [];
  for (const tracked of [false, true]) {
    const diffusivity = 1e6,
      duration = 0.5,
      dt = 1 / 32;
    const world = createWorld(
      level,
      { erosion: 0, sediment: 0, collapse: 0, creep: diffusivity },
      tracked,
      true,
    );
    const { n, width, slotCount } = world;
    const harmonic = (z: number) => (35 * z ** 4 - 30 * z * z + 3) / 8;
    const canonical = [0, 0],
      center = [0, 0, 0];
    const valid: number[] = [],
      shape: number[] = [];
    let initialCrust = 0;
    for (let slot = 0; slot < slotCount; slot++) {
      const i = (slot % width) - n,
        j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      hexCenter(i, j, level, center);
      const h = harmonic(center[2]);
      const c = Math.fround((40 + 3 * h) / CRUST_KM_PER_HEIGHT);
      world.rest.data.set([...packDirectionCpu(center[0], center[1], center[2]), 0, 1], slot * 4);
      world.crust.data.set([c, 0, materialWordCpu(1, 0), 80], slot * 4);
      if (world.provenance) world.provenance.data[slot * 4] = c * 0.5;
      valid.push(slot);
      shape.push(h);
      initialCrust += c;
    }
    uploadPlates(
      world,
      [
        {
          active: true,
          rotation: [0, 0, 0, 1],
          spin: [0, 0, 0],
          load: [0, 0, 0],
          flow: [0, 0, 0],
          flowTarget: [0, 0, 0],
          strain: 0,
          anchor: [0, 0, 1],
        },
      ],
      "all",
    );
    // Poison the legacy host timing inputs: every real behavior must read GPU time.
    world.uniforms.years.value = -999;
    world.uniforms.exchangeYears.value = 0;
    world.uniforms.erosionRate.value = 0;
    world.uniforms.hotspotRate.value = 0;
    world.uniforms.arcRate.value = 0;
    world.uniforms.mountainRate.value = 0;
    const rotation = createPlateRotation({
      count: PLATE_SIM_MAX_PLATES,
      rotation: (p) => world.plates.element(p.mul(3)),
      spin: (p) => world.plates.element(p.mul(3).add(1)).xyz,
      active: (p) => world.plates.element(p.mul(3).add(1)).w.greaterThan(0),
      years: world.years,
    });
    const move = createMoveCrust(world),
      first = createExchangeCrust(world, 1),
      second = createExchangeCrust(world, 0),
      age = createAgeCrust(world);
    const schedule = createStepSchedule({
      state: world.clock,
      requestedYears: float(duration),
      maximumStepYears: float(dt),
      requiredExchanges: (years) =>
        requiredExchangeCount(
          world,
          years,
          float(atomicLoad(world.counters.node.element(COUNTER_MAX_CRUST))).div(MAX_CRUST_SCALE),
        ),
      clearMaximumCrust: () => atomicStore(world.counters.node.element(COUNTER_MAX_CRUST), uint(0)),
      riverDone: float(0).greaterThan(1),
      workgroups: {
        rotation: Math.ceil(PLATE_SIM_MAX_PLATES / 64),
        move: Math.ceil(slotCount / 64),
        exchange: Math.ceil(slotCount / 64),
        age: Math.ceil(slotCount / 64),
      },
    });
    const census = createPlateCensus({
      count: PLATE_SIM_MAX_PLATES,
      counterAttribute: world.counters.attribute,
      enabled: world.clock.readElement(uint(1)).w.equal(3),
      years: world.years,
    });
    const batches = Math.ceil((duration * 6 * diffusivity * world.sharePerSpread) / 0.9 / 2) + 64;
    const began = performance.now();
    try {
      schedule.reset(renderer);
      renderer.compute(census.passes.reset as never);
      schedule.request(renderer);
      for (let i = 0; i < batches; i++) {
        schedule.begin(renderer);
        renderer.compute(rotation.pass as never, schedule.dispatch.rotation);
        renderer.compute(move as never, schedule.dispatch.move);
        schedule.afterMove(renderer);
        schedule.prepareExchange1to0(renderer);
        renderer.compute(first as never, schedule.dispatch.exchange1to0);
        schedule.prepareExchange0to1(renderer);
        renderer.compute(second as never, schedule.dispatch.exchange0to1);
        schedule.prepareAge(renderer);
        renderer.compute(age as never, schedule.dispatch.age);
        renderer.compute(census.passes.sample as never);
        schedule.finish(renderer);
        schedule.finishRiver(renderer);
      }
      const [sourceBuffer, crustBuffer, censusBuffer] = await Promise.all([
        renderer.getArrayBufferAsync(world.plates.attribute),
        renderer.getArrayBufferAsync(world.crust.attributes[0]),
        renderer.getArrayBufferAsync(census.attribute),
      ]);
      const source = new Float32Array(sourceBuffer),
        crust = new Float32Array(crustBuffer);
      const clock = Array.from(source.subarray(world.clock.offset, world.clock.offset + 16));
      let sum = 0,
        weighted = 0,
        squared = 0,
        ageError = 0,
        markerError = 0,
        min = Infinity,
        max = -Infinity;
      valid.forEach((slot, i) => {
        const c = crust[slot * 4],
          km = c * CRUST_KM_PER_HEIGHT;
        sum += c;
        weighted += (km - 40) * shape[i];
        squared += shape[i] ** 2;
        ageError = Math.max(ageError, Math.abs(crust[slot * 4 + 3] - (80 + duration)));
        min = Math.min(min, km);
        max = Math.max(max, km);
        if (world.provenance)
          markerError = Math.max(
            markerError,
            Math.abs(source[world.provenance.offset + slot * 4] - c * 0.5),
          );
      });
      const amplitude = weighted / squared,
        expectedAmplitude = 3 * Math.exp((-20 * diffusivity * duration) / PLANET_RADIUS_KM ** 2),
        inventoryError = Math.abs(sum / initialCrust - 1);
      const moments = new Float32Array(censusBuffer);
      let integratedArea = 0,
        integratedContinent = 0,
        censusDurationError = 0,
        censusStepError = 0;
      for (let plate = 0; plate < PLATE_SIM_MAX_PLATES; plate++) {
        integratedArea += moments[plate * 20 + 1];
        integratedContinent += moments[plate * 20 + 2];
        censusDurationError = Math.max(
          censusDurationError,
          Math.abs(moments[plate * 20 + 16] - duration),
        );
        censusStepError = Math.max(censusStepError, Math.abs(moments[plate * 20 + 18] - clock[10]));
      }
      const censusAreaError = Math.max(
        Math.abs(integratedArea / (world.cellCount * duration) - 1),
        Math.abs(integratedContinent / (world.cellCount * duration) - 1),
      );
      const pass =
        censusAreaError < 1e-6 &&
        censusDurationError < 1e-7 &&
        censusStepError === 0 &&
        clock[0] + clock[1] === duration &&
        Math.abs(clock[2] + clock[3]) < 1e-9 &&
        clock[7] === 0 &&
        clock[10] === duration / dt &&
        clock[14] === 0 &&
        ageError < 1e-4 &&
        inventoryError < 1e-5 &&
        Math.abs(amplitude / expectedAmplitude - 1) < 0.02 &&
        min >= 40 - 9 / 7 - 1e-4 &&
        max <= 43 + 1e-4 &&
        markerError < 2e-6;
      results.push({
        tracked,
        censusAreaError,
        censusDurationError,
        censusStepError,
        clock,
        batches,
        amplitude,
        expectedAmplitude,
        inventoryError,
        ageError,
        markerError,
        min,
        max,
        milliseconds: performance.now() - began,
        pass,
      });
    } finally {
      schedule.dispose();
      census.dispose();
      rotation.dispose();
      for (const pass of [move, first, second, age]) pass.dispose();
    }
  }
  return { level, cases: results, pass: results.every((r) => r.pass) };
}
