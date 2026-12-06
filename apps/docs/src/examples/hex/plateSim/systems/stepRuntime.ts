import { Fn, atomicLoad, atomicStore, float, max, storage, uint, uniform } from "three/tsl";
import {
  StorageBufferAttribute,
  type IndirectStorageBufferAttribute,
  type WebGPURenderer,
} from "three/webgpu";
import { requiredExchangeCount } from "../behaviours/exchange";
import {
  COUNTER_MAX_CRUST,
  COUNTER_CONTACTS,
  MAX_CRUST_SCALE,
  PLATE_SIM_MAX_HOTSPOTS,
  PLATE_SIM_MAX_PLATES,
} from "../constants";
import type { World } from "../world";
import { createAgeCrust } from "./ageCrust";
import { createExchangeCrust } from "./exchangeCrust";
import { createHotspotSources } from "./hotspotSources";
import { createMoveCrust } from "./moveCrust";
import { createPlateCensus } from "./plateCensus";
import { createPlateContacts } from "./plateContacts";
import { createPlateRotation } from "./plateRotation";
import { createRiverErosion } from "./riverErosion";
import { createStepSchedule } from "./stepSchedule";

/**
 * Shared GPU physical-step and river sequence. Every batch submits the same
 * commands; clock/CFL/river phase state chooses actual work and completion.
 * The observation is diagnostic. The transitional outer API still waits on it
 * while CPU plate forces and rifting await migration.
 */
export function createStepRuntime(world: World) {
  if (!world.gpuTime) throw new Error("Step runtime requires a world with GPU clock bindings");
  const requestedYears = uniform(0);
  const river = createRiverErosion(world);
  const census = createPlateCensus({
    count: PLATE_SIM_MAX_PLATES,
    counterAttribute: world.counters.attribute,
    enabled: world.clock.readElement(uint(1)).w.equal(3),
    years: world.years,
  });
  const contacts = createPlateContacts({
    count: PLATE_SIM_MAX_PLATES,
    counterAttribute: world.counters.attribute,
    wordOffset: COUNTER_CONTACTS,
    boundaryLengthKm: world.cellKm,
    enabled: world.clock.readElement(uint(1)).w.equal(3),
    years: world.years,
  });
  const schedule = createStepSchedule({
    state: world.clock,
    requestedYears,
    maximumStepYears: float(world.maxStepYears).div(max(world.uniforms.mountainRate, 0).add(2)),
    requiredExchanges: (years) =>
      requiredExchangeCount(
        world,
        years,
        float(atomicLoad(world.counters.node.element(COUNTER_MAX_CRUST))).div(MAX_CRUST_SCALE),
      ),
    clearMaximumCrust: () => atomicStore(world.counters.node.element(COUNTER_MAX_CRUST), uint(0)),
    riverDone: river.complete,
    riverFailed: river.failed,
    workgroups: {
      rotation: Math.ceil(PLATE_SIM_MAX_PLATES / 64),
      move: Math.ceil(world.slotCount / 64),
      exchange: Math.ceil(world.slotCount / 64),
      age: Math.ceil(world.slotCount / 64),
    },
  });
  const rotation = createPlateRotation({
    count: PLATE_SIM_MAX_PLATES,
    rotation: (p) => world.plates.element(p.mul(3)),
    spin: (p) => world.plates.element(p.mul(3).add(1)).xyz,
    active: (p) => world.plates.element(p.mul(3).add(1)).w.greaterThan(0),
    years: world.years,
  });
  const sources = createHotspotSources({
    count: PLATE_SIM_MAX_HOTSPOTS,
    source: world.hotspots.element,
    lit: world.uniforms.hotspotCount,
    time: world.time,
  });
  const move = createMoveCrust(world),
    first = createExchangeCrust(world, 1),
    second = createExchangeCrust(world, 0),
    age = createAgeCrust(world);
  const dispatch = (pass: typeof move, attribute: IndirectStorageBufferAttribute) => {
    (pass as typeof pass & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
      attribute;
  };
  dispatch(rotation.pass, schedule.dispatch.rotation);
  dispatch(sources.pass, schedule.dispatch.rotation);
  dispatch(move, schedule.dispatch.move);
  dispatch(first, schedule.dispatch.exchange1to0);
  dispatch(second, schedule.dispatch.exchange0to1);
  dispatch(age, schedule.dispatch.age);
  const p = schedule.passes;
  const batch = [
    p.begin,
    rotation.pass,
    sources.pass,
    move,
    p.afterMove,
    p.prepareFirst,
    first,
    p.prepareSecond,
    second,
    p.prepareAge,
    age,
    census.passes.sample,
    contacts.passes.sample,
    p.finish,
    ...river.passes,
    p.finishRiver,
  ];
  const observationAttribute = new StorageBufferAttribute(new Float32Array(16), 4);
  const observation = storage(observationAttribute, "vec4", 4);
  const copyClock = Fn(() => {
    for (let row = 0; row < 4; row++)
      observation.element(uint(row)).assign(world.clock.readElement(uint(row)));
  })()
    .compute(1)
    .setName("plateSimObserveClock");
  return {
    bytes: schedule.bytes + river.bytes + census.bytes + contacts.bytes + 64,
    riverBytes: river.bytes,
    census,
    contacts,
    resetAuxiliaryState(renderer: WebGPURenderer) {
      river.reset(renderer);
      renderer.compute(census.passes.reset as never);
      renderer.compute(contacts.passes.reset as never);
    },
    request(renderer: WebGPURenderer, years: number) {
      requestedYears.value = years;
      schedule.request(renderer);
    },
    tick(renderer: WebGPURenderer, batches = 8) {
      for (let i = 0; i < batches; i++) renderer.compute(batch as never);
    },

    async observe(renderer: WebGPURenderer) {
      renderer.compute(copyClock as never);
      return new Float32Array(await renderer.getArrayBufferAsync(observationAttribute));
    },
    dispose() {
      schedule.dispose();
      river.dispose();
      census.dispose();
      contacts.dispose();
      rotation.dispose();
      sources.dispose();
      for (const pass of [move, first, second, age, copyClock]) pass.dispose();
    },
  };
}
