import { Fn, If, float, instanceIndex, storage, uint, uniform } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { bareRockElevationKm, SEDIMENT_SOLID_FRACTION } from "../behaviours/rockColumns";
import { createRiverEvolution } from "../systems/riverEvolution";
import { createStepSchedule } from "../systems/stepSchedule";

/** Coupled GPU clock/river barriers, without host convergence or stage decisions. */
export async function checkRiverSchedule(renderer: WebGPURenderer) {
  const clockAttribute = new StorageBufferAttribute(new Float32Array(16), 4);
  const clock = storage(clockAttribute, "vec4", 4);
  const columnsAttribute = new StorageBufferAttribute(
    new Float32Array([35, 0, 0, 0, 40, 0, 0, 0, 45, 0, 0, 0, 50, 0, 0, 0]),
    4,
  );
  const columns = storage(columnsAttribute, "vec4", 4);
  const appliedAttribute = new StorageBufferAttribute(new Uint32Array(4), 1);
  const applied = storage(appliedAttribute, "uint", 4);
  const requestedYears = uniform(2.5);
  const river = createRiverEvolution({
    count: 4,
    cellAreaKm2: 100,
    request: {
      active: clock.element(1).w.equal(4),
      sequence: clock.element(2).x,
      interval: float(1),
      rate: float(20),
    },
    valid: () => float(1).greaterThan(0),
    columns: (slot) => columns.element(slot).xyz,
    bareHeightKm: (_slot, stock) => bareRockElevationKm(stock.x, stock.z, float(-5.6)),
    neighbours(slot, visit) {
      If(slot.greaterThan(0), () => {
        visit(slot.sub(uint(1)), float(10));
      });
      If(slot.lessThan(3), () => {
        visit(slot.add(uint(1)), float(10));
      });
    },
    write(slot, stock) {
      columns.element(slot).xyz.assign(stock);
      applied.element(slot).addAssign(uint(1));
    },
  });
  const schedule = createStepSchedule({
    state: {
      attribute: clockAttribute,
      offset: 0,
      element: (row) => clock.element(row),
      readElement: (row) => clock.element(row),
    },
    requestedYears,
    maximumStepYears: float(0.25),
    requiredExchanges: () => float(1),
    clearMaximumCrust() {},
    riverDone: river.complete,
    workgroups: { rotation: 1, move: 1, exchange: 1, age: 1 },
  });
  // Lightweight witnesses stand in for physical passes: the independently tested
  // movement/exchange/age builders are exercised by sharedClock.ts. Here the
  // actual clock and actual material river pipeline are the subjects under test.
  const witness = Fn(() => {
    const slot = uint(instanceIndex);
    If(clock.element(1).w.equal(3), () => {
      columns.element(slot).w.addAssign(clock.element(1).x);
    });
  })()
    .compute(4)
    .setName("plateSimRiverClockWitness");
  const p = schedule.passes;
  const passes = [
    p.begin,
    p.afterMove,
    p.prepareFirst,
    p.prepareSecond,
    p.prepareAge,
    witness,
    p.finish,
    ...river.passes,
    p.finishRiver,
  ];
  const tick = (count: number) => {
    for (let i = 0; i < count; i++) renderer.compute(passes as never);
  };
  const observe = async () => ({
    clock: Array.from(new Float32Array(await renderer.getArrayBufferAsync(clockAttribute))),
    river: Array.from(new Float32Array(await renderer.getArrayBufferAsync(river.controlAttribute))),
    columns: Array.from(new Float32Array(await renderer.getArrayBufferAsync(columnsAttribute))),
    applications: Array.from(new Uint32Array(await renderer.getArrayBufferAsync(appliedAttribute))),
  });
  try {
    schedule.reset(renderer);
    schedule.request(renderer);
    tick(128);
    const first = await observe();
    tick(32);
    const idle = await observe();
    requestedYears.value = 0.5;
    schedule.request(renderer);
    tick(128);
    const next = await observe();
    const checks = [first, next].map((r, index) => {
      const time = index === 0 ? 2.5 : 3,
        rivers = index === 0 ? 2 : 3;
      let solid = 0,
        minimum = Infinity,
        ageError = 0;
      for (let slot = 0; slot < 4; slot++) {
        solid +=
          r.columns[slot * 4] +
          r.columns[slot * 4 + 1] * SEDIMENT_SOLID_FRACTION +
          r.columns[slot * 4 + 2];
        minimum = Math.min(minimum, ...r.columns.slice(slot * 4, slot * 4 + 3));
        ageError = Math.max(ageError, Math.abs(r.columns[slot * 4 + 3] - time));
      }
      const inventoryError = Math.abs(solid / 170 - 1);
      const pass =
        r.clock[0] + r.clock[1] === time &&
        Math.abs(r.clock[2] + r.clock[3]) < 1e-9 &&
        r.clock[7] === 0 &&
        r.clock[10] === time / 0.25 &&
        r.clock[13] === rivers &&
        r.clock[14] === 0 &&
        r.river[0] === 8 &&
        r.river[1] === rivers &&
        r.applications.every((n) => n === rivers) &&
        inventoryError < 2e-6 &&
        minimum >= 0 &&
        ageError < 1e-6;
      return { ...r, inventoryError, minimum, ageError, pass };
    });
    const idleUnchanged = JSON.stringify(first) === JSON.stringify(idle);
    return { cases: checks, idleUnchanged, pass: idleUnchanged && checks.every((c) => c.pass) };
  } finally {
    river.dispose();
    schedule.dispose();
    witness.dispose();
  }
}
