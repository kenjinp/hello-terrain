import { Fn, If, instanceIndex, select, storage, uint, uniform, vec2, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, Vector3, type WebGPURenderer } from "three/webgpu";
import { addFloatPair } from "../behaviours/pairedFloat";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import { createPlateMembraneFlux } from "../systems/plateMembraneFlux";
import { createPlateMembraneAdvection } from "../systems/plateMembraneAdvection";

/** Prescribed-flow transport checks. Readbacks observe fixed experiments only;
 * positivity intervals, publication and elapsed time remain GPU decisions. */
export async function checkPlateMembraneAdvection(
  renderer: WebGPURenderer,
  level = 3,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const mesh = createPlateTriangleMesh(level),
    n = 2 ** level,
    cellCount = 4 * n * n + 2,
    area = (4 * Math.PI) / cellCount,
    kind = uniform(0, "int"),
    amplitude = uniform(0),
    rotation = uniform(new Vector3(0, 0, 0.5)),
    requested = uniform(0.01),
    areaScale = uniform(1),
    areaProfile = uniform(0, "int"),
    areaValues = Float32Array.from(
      { length: mesh.slots },
      (_, slot) => area * (0.5 + (slot % 3) * 0.5),
    ),
    areaAttribute = new StorageBufferAttribute(areaValues, 1),
    areas = storage(areaAttribute, "float", mesh.slots).toReadOnly(),
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 8), 4),
    field = storage(attribute, "vec4", mesh.slots * 2),
    clockAttribute = new StorageBufferAttribute(new Float32Array(2), 2),
    clock = storage(clockAttribute, "vec2", 1),
    flux = createPlateMembraneFlux({
      mesh,
      rotation,
      velocity: (slot) => {
        const p = mesh.position(slot),
          er = vec3(p.x, p.y.negate(), 0);
        return er.sub(p.mul(er.dot(p).div(p.dot(p)))).mul(amplitude);
      },
    }),
    transport = createPlateMembraneAdvection({
      flux,
      column: (slot) => field.element(slot.mul(2)),
      columnRemainder: (slot) => field.element(slot.mul(2).add(1)),
      area: (slot) => areaScale.mul(select(areaProfile.equal(1), areas.element(slot), area)),
      requested,
    }),
    resetClock = Fn(() => {
      clock.element(0).assign(vec2(0));
    })()
      .compute(1)
      .setName("plateSimLocalAdvectionFixtureReset"),
    seed = Fn(() => {
      const slot = uint(instanceIndex);
      field.element(slot.mul(2)).assign(vec4(0));
      field.element(slot.mul(2).add(1)).assign(vec4(0));
      If(mesh.active(slot), () => {
        const p = mesh.position(slot).toVar(),
          column = vec4(2, 1, 0.5, 0.3).toVar();
        If(kind.equal(1), () => {
          const c = p.x.mul(p.y).mul(0.5).add(2);
          column.assign(vec4(c, p.x.mul(p.x).mul(0.25).add(1), p.z.mul(0.1).add(0.5), c.mul(0.2)));
        });
        If(kind.equal(2), () => {
          column.assign(
            vec4(
              p.x.greaterThan(0.2).select(2, 0),
              p.y.lessThan(-0.1).select(3, 0),
              p.z.greaterThan(0).select(0.5, 0),
              p.x.greaterThan(0.2).and(p.y.greaterThan(0)).select(0.7, 0),
            ),
          );
        });
        If(kind.equal(3).and(slot.equal(n * (2 * n + 1) + n)), () => {
          column.x.assign(-1);
        });
        field.element(slot.mul(2)).assign(column);
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimLocalAdvectionFixtureSeed"),
    publish = Fn(() => {
      const slot = uint(instanceIndex);
      If(transport.complete, () => {
        field.element(slot.mul(2)).assign(transport.column(slot));
        field.element(slot.mul(2).add(1)).assign(transport.remainder(slot));
        If(slot.equal(0), () => {
          clock.element(0).assign(addFloatPair(clock.element(0), vec2(transport.duration, 0)));
        });
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimLocalAdvectionFixturePublish"),
    step = [...transport.passes, publish];
  const cases: Record<string, unknown>[] = [],
    timings: unknown[] = [];
  const observe = async () => {
    const [raw, status, elapsed, interval] = await Promise.all([
        renderer.getArrayBufferAsync(attribute),
        renderer.getArrayBufferAsync(transport.controlAttribute),
        renderer.getArrayBufferAsync(clockAttribute),
        renderer.getArrayBufferAsync(transport.intervalAttribute),
      ]),
      words = new Float32Array(raw),
      values = Float64Array.from({ length: mesh.slots * 4 }, (_, index) => {
        const at = Math.floor(index / 4) * 8 + (index % 4);
        return words[at] + words[at + 4];
      }),
      flags = Array.from(new Uint32Array(status)),
      time = new Float32Array(elapsed),
      dt = new Float32Array(interval),
      sum = [0, 0, 0, 0];
    let minimum = Infinity,
      tracerExcess = 0;
    for (let slot = 0; slot < mesh.slots; slot++) {
      for (let k = 0; k < 4; k++) {
        sum[k] +=
          values[slot * 4 + k] * (areaProfile.value === 1 ? areaValues[slot] : Math.fround(area));
        minimum = Math.min(minimum, values[slot * 4 + k]);
      }
      tracerExcess = Math.max(tracerExcess, values[slot * 4 + 3] - values[slot * 4]);
    }
    return {
      values,
      flags,
      time: time[0] + time[1],
      dt: Array.from(dt),
      sum,
      minimum,
      tracerExcess,
    };
  };
  const configure = (mode: number, profile = 0) => {
    kind.value = mode;
    areaScale.value = 1;
    areaProfile.value = profile;
    renderer.compute(resetClock);
    renderer.compute(seed);
  };
  const advance = (steps: number) => {
    for (let k = 0; k < steps; k++) renderer.compute(step as never);
  };
  const massError = (a: number[], b: number[]) =>
    Math.max(...a.map((v, k) => Math.abs(b[k] - v) / Math.max(Math.abs(v), 1)));
  try {
    renderer.compute(mesh.passes as never);
    renderer.compute(transport.reset);
    configure(0);
    const before = await observe();
    advance(1);
    const unprepared = await observe();
    cases.push({
      name: "unprepared flux cannot publish columns or time",
      pass:
        unprepared.flags[1] !== 0 &&
        unprepared.time === 0 &&
        unprepared.values.every((v, i) => v === before.values[i]),
    });
    renderer.compute(flux.passes as never);
    configure(0);
    advance(64);
    const uniform = await observe();
    cases.push({
      name: "rigid rotation preserves uniform columns exactly",
      flags: uniform.flags,
      elapsed: uniform.time,
      pass:
        uniform.flags[0] === 1 &&
        uniform.flags[1] === 0 &&
        uniform.time > 0 &&
        uniform.values.every((v, i) => v === before.values[i]),
    });
    amplitude.value = 0.4;
    requested.value = 1;
    renderer.compute(flux.passes as never);
    configure(2);
    const patch = await observe();
    advance(32);
    const moved = await observe(),
      patchMassError = massError(patch.sum, moved.sum);
    cases.push({
      name: "GPU interval keeps sharp mixed columns positive and conservative",
      flags: moved.flags,
      minimum: moved.minimum,
      tracerExcess: moved.tracerExcess,
      massError: patchMassError,
      interval: moved.dt,
      pass:
        moved.flags[0] === 1 &&
        moved.flags[1] === 0 &&
        moved.minimum >= 0 &&
        moved.tracerExcess < 1e-6 &&
        patchMassError < 2e-6 &&
        moved.dt[0] > 0 &&
        moved.dt[0] < 1,
    });
    configure(2, 1);
    const variedStart = await observe();
    advance(32);
    const variedEnd = await observe(),
      variedMassError = massError(variedStart.sum, variedEnd.sum);
    cases.push({
      name: "unequal control areas conserve the same exchanged volumes",
      massError: variedMassError,
      minimum: variedEnd.minimum,
      pass: variedEnd.flags[1] === 0 && variedEnd.minimum >= 0 && variedMassError < 2e-6,
    });
    configure(2);
    requested.value = 0;
    const stationary = await observe();
    advance(1);
    const same = await observe();
    cases.push({
      name: "zero requested interval leaves material and clock unchanged",
      pass:
        same.flags[0] === 1 &&
        same.time === 0 &&
        same.values.every((v, i) => v === stationary.values[i]),
    });
    requested.value = 0.01;
    configure(3);
    const invalid = await observe();
    advance(1);
    const rejected = await observe();
    cases.push({
      name: "negative source column rejects the entire publication",
      flags: rejected.flags,
      pass:
        rejected.flags[1] !== 0 &&
        rejected.time === 0 &&
        rejected.values.every((v, i) => v === invalid.values[i]),
    });
    configure(2);
    areaScale.value = 0;
    const badArea = await observe();
    advance(1);
    const noArea = await observe();
    cases.push({
      name: "invalid control area cannot advance",
      pass:
        noArea.flags[1] !== 0 &&
        noArea.time === 0 &&
        noArea.values.every((v, i) => v === badArea.values[i]),
    });
    configure(2);
    requested.value = Number.NaN;
    const badTime = await observe();
    advance(1);
    const noTime = await observe();
    cases.push({
      name: "nonfinite requested interval cannot advance",
      pass:
        noTime.flags[1] !== 0 &&
        noTime.time === 0 &&
        noTime.values.every((v, i) => v === badTime.values[i]),
    });
    configure(2);
    requested.value = 1;
    advance(32);
    const recovered = await observe();
    cases.push({
      name: "explicit reset exactly recovers the valid trajectory",
      pass:
        recovered.flags[1] === 0 &&
        recovered.time === moved.time &&
        recovered.values.every((v, i) => v === moved.values[i]),
    });
    amplitude.value = 0;
    requested.value = 0.25 / (2 * n);
    renderer.compute(flux.passes as never);
    configure(1);
    const start = await observe();
    if (timed) timings.push(await timed(() => advance(2 * n)));
    else advance(2 * n);
    const rotated = await observe(),
      geometry = new Float32Array(await renderer.getArrayBufferAsync(mesh.attribute)),
      angle = 0.5 * rotated.time,
      c = Math.cos(angle),
      s = Math.sin(angle);
    let error = 0,
      norm = 0;
    for (let slot = 0; slot < mesh.slots; slot++)
      if (geometry[slot * 16 + 3] === 1) {
        const x = geometry[slot * 16],
          y = geometry[slot * 16 + 1],
          x0 = c * x + s * y,
          y0 = -s * x + c * y,
          expected = 0.5 * x0 * y0,
          actual = rotated.values[slot * 4] - 2;
        error += (actual - expected) ** 2;
        norm += expected * expected;
      }
    const relativeError = Math.sqrt(error / norm),
      rotationMassError = massError(start.sum, rotated.sum);
    cases.push({
      name: "smooth column follows the analytic rigid rotation",
      elapsed: rotated.time,
      relativeError,
      massError: rotationMassError,
      pass:
        rotated.flags[1] === 0 &&
        Math.abs(rotated.time - 0.25) < 1e-7 &&
        relativeError < 3 / n + 1e-4 &&
        rotationMassError < 2e-6,
    });
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      fluxBytes: flux.bytes,
      transportBytes: transport.bytes,
      steps: 2 * n,
      timings,
    };
  } finally {
    for (const pass of [seed, publish, resetClock]) pass.dispose();
    transport.dispose();
    flux.dispose();
    mesh.dispose();
  }
}
