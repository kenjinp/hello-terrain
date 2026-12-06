import {
  Fn,
  If,
  Loop,
  atomicLoad,
  atomicStore,
  float,
  max,
  select,
  storage,
  uint,
  uniform,
  vec4,
} from "three/tsl";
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
  PLATE_SIM_MAX_RATE,
} from "../constants";
import type { World } from "../world";
import { createAgeCrust } from "./ageCrust";
import { createExchangeCrust } from "./exchangeCrust";
import { createHotspotSources } from "./hotspotSources";
import { createMoveCrust } from "./moveCrust";
import { createPlateCensus } from "./plateCensus";
import { createPlateContacts } from "./plateContacts";
import { createPlateReactions } from "./plateReactions";
import { createMantleForcing } from "./mantleForcing";
import { createComputeGate } from "./computeGate";
import { createPlateRotation } from "./plateRotation";
import { createRiverErosion } from "./riverErosion";
import { createStepSchedule } from "./stepSchedule";
import { createSurfaceSpeed } from "./surfaceSpeed";

/**
 * Shared GPU physical-step and river sequence. Every batch submits the same
 * commands; clock/CFL/river phase state chooses actual work and completion.
 * The observation is diagnostic. The transitional outer API still waits on it
 * while CPU fracture selection awaits migration.
 */
export function createStepRuntime(world: World) {
  if (!world.gpuTime) throw new Error("Step runtime requires a world with GPU clock bindings");
  const requestedYears = uniform(0);
  const requestedYearsLow = uniform(0);
  const requestedAbsolute = uniform(false);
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
    boundaryLengthKm: 2 * world.cellKm,
    enabled: world.clock.readElement(uint(1)).w.equal(3),
    years: world.years,
  });
  const mantle = createMantleForcing(world);
  const surface = createSurfaceSpeed(world);
  const reactions = createPlateReactions({
    count: PLATE_SIM_MAX_PLATES,
    request: world.clock.readElement(uint(1)).w.equal(6).and(mantle.failed.not()),
    sequence: world.clock.readElement(uint(2)).z,
    cellAreaKm2: world.cellKm * world.cellKm,
    cellWidthKm: world.cellKm,
    slabPull: world.uniforms.slabPull,
    collisionGrip: world.uniforms.collisionGrip,
    active: (p) => world.plates.element(p.mul(3).add(1)).w.greaterThan(0),
    flow: (p) => world.plateFlow.element(p).xyz,
    basal: mantle.basal,
    statistics: (p) => {
      const stats = census.mean(p, 0).toVar();
      const front = float(0).toVar();
      Loop(PLATE_SIM_MAX_PLATES, ({ i }) => {
        const other = uint(i);
        If(other.notEqual(p), () => {
          const rows = contacts.rows(p, other);
          front.addAssign(rows[0].x.add(rows[1].y).add(rows[2].z));
        });
      });
      return vec4(front.div(world.cellKm), stats.yzw);
    },
    pull: (p) => census.mean(p, 1).xyz,
    resistance: (p) => census.mean(p, 3).xyz,
    contact: contacts.rows,
    write: (p, spin, load, active) => {
      world.plates.element(p.mul(3).add(1)).assign(vec4(spin, float(active)));
      world.plates.element(p.mul(3).add(2)).assign(vec4(load, 0));
    },
  });
  const maximumStepYears = Fn(() => {
    // Keep the existing conservative dt when all speeds are below the old
    // reference maximum, and shorten it on GPU if a solved plate is faster.
    const speed = max(PLATE_SIM_MAX_RATE, surface.maximum).toVar();
    const step = float(world.maxStepYears).div(max(world.uniforms.mountainRate, 0).add(2)).toVar();
    // Do not evaluate rate/rate on the unchanged path: hardware reciprocal
    // approximations need not round that redundant division to exactly one.
    If(speed.greaterThan(PLATE_SIM_MAX_RATE), () => {
      step.mulAssign(float(PLATE_SIM_MAX_RATE).div(speed));
    });
    return select(surface.failed, float(0), step);
  })();
  const schedule = createStepSchedule({
    state: world.clock,
    requestedYears,
    requestedYearsLow,
    requestedAbsolute,
    maximumStepYears,
    requiredExchanges: (years) =>
      requiredExchangeCount(
        world,
        years,
        float(atomicLoad(world.counters.node.element(COUNTER_MAX_CRUST))).div(MAX_CRUST_SCALE),
      ),
    clearMaximumCrust: () => atomicStore(world.counters.node.element(COUNTER_MAX_CRUST), uint(0)),
    riverDone: river.complete,
    riverFailed: river.failed,
    reaction: {
      required: world.uniforms.forcesEnabled,
      complete: reactions.complete,
      failed: reactions.failed.or(mantle.failed),
    },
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
  const reactionGate = createComputeGate();
  const clearObservations = reactionGate.group(
    world.clock.readElement(uint(1)).w.equal(6).and(reactions.complete),
    [census.passes.clearWindow, contacts.passes.clearWindow],
    "plateSimReactionObservationClearGate",
  );
  const batch = [
    ...surface.passes,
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
    ...mantle.passes,
    census.passes.sample,
    contacts.passes.sample,
    p.finish,
    ...reactions.passes,
    ...clearObservations,
    p.finishReaction,
    ...river.passes,
    p.finishRiver,
  ];
  const observationAttribute = new StorageBufferAttribute(
    new Float32Array(16 + PLATE_SIM_MAX_PLATES * 8),
    4,
  );
  const observation = storage(observationAttribute, "vec4", 4 + PLATE_SIM_MAX_PLATES * 2);
  const copyClock = Fn(() => {
    for (let row = 0; row < 4; row++)
      observation.element(uint(row)).assign(world.clock.readElement(uint(row)));
    Loop(PLATE_SIM_MAX_PLATES, ({ i }) => {
      const plate = uint(i);
      observation.element(plate.mul(2).add(4)).assign(world.plates.element(plate.mul(3).add(1)));
      observation.element(plate.mul(2).add(5)).assign(world.plates.element(plate.mul(3).add(2)));
    });
  })()
    .compute(1)
    .setName("plateSimObserveClock");
  return {
    bytes:
      schedule.bytes +
      river.bytes +
      census.bytes +
      contacts.bytes +
      reactions.bytes +
      mantle.bytes +
      surface.bytes +
      reactionGate.bytes +
      observationAttribute.array.byteLength,
    riverBytes: river.bytes,
    census,
    contacts,
    reactions,
    surface,
    resetAuxiliaryState(renderer: WebGPURenderer) {
      schedule.resetEndpoint(renderer);
      river.reset(renderer);
      renderer.compute(census.passes.reset as never);
      renderer.compute(contacts.passes.reset as never);
      reactions.reset(renderer);
      mantle.reset();
      surface.reset(renderer);
    },
    request(renderer: WebGPURenderer, years: number, absolute = false) {
      if (!Number.isFinite(years) || years < 0 || !Number.isFinite(Math.fround(years)))
        throw new Error("Requested time must be finite, nonnegative and representable");
      requestedYears.value = Math.fround(years);
      requestedYearsLow.value = years - requestedYears.value;
      requestedAbsolute.value = absolute;
      schedule.request(renderer);
    },
    tick(renderer: WebGPURenderer, batches = 8) {
      world.plates.cpuCurrent = false;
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
      reactions.dispose();
      mantle.dispose();
      surface.dispose();
      reactionGate.dispose();
      rotation.dispose();
      sources.dispose();
      for (const pass of [move, first, second, age, copyClock]) pass.dispose();
    },
  };
}
