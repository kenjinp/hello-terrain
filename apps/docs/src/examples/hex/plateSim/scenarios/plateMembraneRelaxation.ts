import { Fn, If, float, instanceIndex, storage, uint, uniform, vec2, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { isostaticColumn } from "../behaviours/isostaticColumn";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { SEDIMENT_BULK_DENSITY, WATER_DENSITY } from "../behaviours/rockColumns";
import { CRUST_DENSITY, MANTLE_DENSITY, NORMAL_CRUST_KM, PLANET_RADIUS_KM } from "../constants";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import { plateTangentFrame } from "../systems/plateMembranePairedOperator";
import { createPlateMembranePressure } from "../systems/plateMembranePressure";
import { createPlateMembraneBalance } from "../systems/plateMembraneBalance";
import { createPlateMembraneFlux } from "../systems/plateMembraneFlux";
import { createPlateMembraneAdvection } from "../systems/plateMembraneAdvection";

/** The closed continental experiment from membraneRelaxation, now using the
 * local field operator rather than the eight-mode restriction. Sources freeze
 * during each solve. GPU gates own publication, positivity interval and clock;
 * fixed host budgets never depend on observed convergence. This homogeneous,
 * dry experiment does not choose ocean thermal or multi-plate fault physics. */
export async function checkPlateMembraneRelaxation(
  renderer: WebGPURenderer,
  level = 5,
  timed?: (run: () => void) => Promise<unknown>,
  normalizeLoad = true,
  reuseCoefficients = false,
  initialGuess = false,
) {
  const mesh = createPlateTriangleMesh(level),
    n = 2 ** level,
    area = (4 * Math.PI) / (4 * n * n + 2),
    secondsPerMyr = 365.25 * 24 * 60 * 60 * 1e6,
    basalDrag = 1e20 / 200000,
    viscosity = 1e23,
    layerMetres = 100000,
    radius = PLANET_RADIUS_KM * 1000,
    etaH = (viscosity * layerMetres) / (basalDrag * radius * radius),
    pressureScale = (1e12 * secondsPerMyr) / (basalDrag * radius * radius),
    referenceColumn = 40,
    duration = 10,
    requested = uniform(1),
    invalid = uniform(0, "int"),
    nonfinite = uniform(Number.NaN),
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 8), 4),
    field = storage(attribute, "vec4", mesh.slots * 2),
    velocityAttribute = initialGuess
      ? new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4)
      : undefined,
    velocity = velocityAttribute ? storage(velocityAttribute, "vec4", mesh.slots) : undefined,
    pressureAttribute = new StorageBufferAttribute(new Float32Array(mesh.slots), 1),
    pressureField = storage(pressureAttribute, "float", mesh.slots),
    loadAttribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    load = storage(loadAttribute, "vec4", mesh.slots),
    clockAttribute = new StorageBufferAttribute(new Float32Array(2), 2),
    clock = storage(clockAttribute, "vec2", 1);
  const reset = Fn(() => {
    clock.element(0).assign(vec2(0));
  })()
    .compute(1)
    .setName("plateSimLocalRelaxationReset");
  const seed = Fn(() => {
    const slot = uint(instanceIndex);
    field.element(slot.mul(2)).assign(vec4(0));
    field.element(slot.mul(2).add(1)).assign(vec4(0));
    velocity?.element(slot).assign(vec4(0));
    If(mesh.active(slot), () => {
      const z = mesh.position(slot).z,
        c = z
          .mul(z)
          .sub(1 / 3)
          .add(referenceColumn)
          .toVar();
      If(invalid.equal(1).and(slot.equal(n * (2 * n + 1) + n)), () => {
        c.assign(-1);
      });
      field.element(slot.mul(2)).assign(vec4(c, 0, 0, 0));
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalRelaxationSeed");
  const column = (c: Node) =>
    isostaticColumn({
      thickness: vec4(0, 0, c, 0),
      density: vec4(SEDIMENT_BULK_DENSITY, CRUST_DENSITY, CRUST_DENSITY, CRUST_DENSITY),
      anomaly: vec2(0),
      referenceThickness: vec4(0, 0, NORMAL_CRUST_KM, 0),
      referenceAnomaly: vec2(0),
      mantleDensity: float(MANTLE_DENSITY),
      waterDensity: float(WATER_DENSITY),
      gravity: float(9.81),
    });
  const prepare = Fn(() => {
    const slot = uint(instanceIndex);
    pressureField.element(slot).assign(0);
    If(mesh.active(slot), () => {
      const c = field.element(slot.mul(2)).x.add(field.element(slot.mul(2).add(1)).x),
        current = column(c),
        reference = column(float(referenceColumn)),
        difference = addFloatPair(current.pressurePair, reference.pressurePair.negate()).toVar();
      // Subtract a common pressure gauge in paired arithmetic before rounding.
      // The physical reference column/elevation stays NORMAL_CRUST_KM.
      pressureField
        .element(slot)
        .assign(current.valid.select(difference.x.add(difference.y).mul(pressureScale), nonfinite));
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalRelaxationPressure");
  const pressure = createPlateMembranePressure({
    mesh,
    pressure: (slot) => pressureField.element(slot),
    velocity: () => vec3(0),
  });
  const pairDot = (v: Node, direction: Node) =>
    (["x", "y", "z"] as const).reduce<Node>(
      (sum, axis) => addFloatPair(sum, multiplyFloatPair(vec2(v[axis], 0), direction[axis])),
      vec2(0),
    );
  const prepareLoad = Fn(() => {
    const slot = uint(instanceIndex);
    load.element(slot).assign(vec4(0));
    If(mesh.active(slot), () => {
      const { t, u } = plateTangentFrame(mesh.position(slot)),
        f = pressure.force(slot);
      load
        .element(slot)
        .assign(pressure.complete.select(vec4(pairDot(f, t), pairDot(f, u)), vec4(nonfinite)));
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalRelaxationLoad");
  const solver = createPlateMembraneBalance({
    mesh,
    etaH: () => float(etaH),
    basal: () => float(1),
    multilevel: true,
    cacheMatrix: true,
    normalizeLoad,
    coefficientRevision: reuseCoefficients ? uint(0) : undefined,
    initialVelocity: velocity ? (slot) => velocity.element(slot) : undefined,
    drive: (slot) => load.element(slot),
  });
  const flux = createPlateMembraneFlux({
    mesh,
    velocity: (slot) => {
      const { t, u } = plateTangentFrame(mesh.position(slot)),
        v = solver.solution(slot);
      return solver.complete.select(t.mul(v.x.add(v.y)).add(u.mul(v.z.add(v.w))), vec3(0));
    },
  });
  const transport = createPlateMembraneAdvection({
    flux,
    column: (slot) => field.element(slot.mul(2)),
    columnRemainder: (slot) => field.element(slot.mul(2).add(1)),
    area: () => float(area),
    requested,
  });
  const publish = Fn(() => {
    const slot = uint(instanceIndex);
    If(solver.complete.and(transport.complete), () => {
      field.element(slot.mul(2)).assign(transport.column(slot));
      field.element(slot.mul(2).add(1)).assign(transport.remainder(slot));
      If(slot.equal(0), () => {
        clock.element(0).assign(addFloatPair(clock.element(0), vec2(transport.duration, 0)));
      });
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalRelaxationPublish");
  const rememberVelocity = Fn(() => {
    if (velocity)
      If(solver.complete.and(transport.complete), () => {
        velocity.element(instanceIndex).assign(solver.solution(uint(instanceIndex)));
      });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalRelaxationRememberVelocity");
  const afterSolve = [
      ...flux.passes,
      ...transport.passes,
      publish,
      ...(velocity ? [rememberVelocity] : []),
    ],
    budget = 512,
    derivative =
      ((9.81e-6 * (MANTLE_DENSITY - CRUST_DENSITY) * CRUST_DENSITY) / MANTLE_DENSITY) *
      referenceColumn,
    // Independent SI work balance; etaH above is eta*H/(beta*R²), whereas the
    // old global projection's parameter is TWICE this value.
    lambda =
      (6 * referenceColumn * derivative * 1e12 * secondsPerMyr) /
      (basalDrag * radius * radius + 22 * viscosity * layerMetres),
    cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    timings: unknown[] = [],
    warmTimings: unknown[] = [];
  const configure = () => {
    renderer.compute(reset);
    renderer.compute(seed);
  };
  const step = () => {
    renderer.compute([prepare, ...pressure.passes, prepareLoad] as never);
    solver.initialize(renderer);
    solver.tick(renderer, budget);
    renderer.compute(afterSolve as never);
  };
  try {
    renderer.compute(mesh.passes as never);
    const geometry = new Float32Array(await renderer.getArrayBufferAsync(mesh.attribute)),
      slots: number[] = [],
      shape = new Float64Array(mesh.slots);
    for (let slot = 0; slot < mesh.slots; slot++)
      if (geometry[slot * 16 + 3] === 1) {
        slots.push(slot);
        shape[slot] = geometry[slot * 16 + 2] ** 2 - 1 / 3;
      }
    const mean = slots.reduce((sum, slot) => sum + shape[slot], 0) / slots.length;
    for (const slot of slots) shape[slot] -= mean;
    const norm = slots.reduce((sum, slot) => sum + shape[slot] ** 2, 0);
    const measure = async () => {
      const raw = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      let total = 0,
        moment = 0,
        minimum = Infinity,
        maximum = -Infinity;
      for (const slot of slots) {
        const c = raw[slot * 8] + raw[slot * 8 + 4];
        total += c;
        moment += c * shape[slot];
        minimum = Math.min(minimum, c);
        maximum = Math.max(maximum, c);
      }
      return { total, amplitude: moment / norm, minimum, maximum };
    };
    const observe = async () => {
      const material = await measure(),
        flags = Array.from(
          new Uint32Array(await renderer.getArrayBufferAsync(solver.controlAttribute)),
        ),
        diagnostics = Array.from(
          new Float32Array(await renderer.getArrayBufferAsync(solver.statsAttribute)),
        ),
        transportFlags = Array.from(
          new Uint32Array(await renderer.getArrayBufferAsync(transport.controlAttribute)),
        ),
        elapsed = new Float32Array(await renderer.getArrayBufferAsync(clockAttribute));
      return { ...material, time: elapsed[0] + elapsed[1], flags, diagnostics, transportFlags };
    };
    for (const interval of [2, 1, 0.5]) {
      configure();
      requested.value = interval;
      const initial = await measure();
      if (timed) timings.push(await timed(step));
      else step();
      for (let k = 1; k < duration / interval; k++) {
        if (initialGuess && timed && k === 1) warmTimings.push(await timed(step));
        else step();
      }
      const result = await observe(),
        expected = initial.amplitude * Math.exp(-lambda * duration),
        relativeError = Math.abs(result.amplitude / expected - 1),
        rate = -Math.log(result.amplitude / initial.amplitude) / duration,
        inventoryError = Math.abs(result.total / initial.total - 1);
      cases.push({
        name: `local physical pressure relaxation, requested interval ${interval} Myr`,
        initial,
        result,
        expected,
        relativeError,
        rate,
        rateError: Math.abs(rate / lambda - 1),
        inventoryError,
        pass:
          result.flags[0] === 3 &&
          result.flags[2] === 0 &&
          result.transportFlags[1] === 0 &&
          result.time === duration &&
          result.minimum > 0 &&
          inventoryError < 2e-6 &&
          Math.abs(rate / lambda - 1) < 0.04 &&
          relativeError < 0.004,
      });
    }
    const amplitudes = cases.map((c) => (c.result as { amplitude: number }).amplitude),
      differences = [amplitudes[1] - amplitudes[0], amplitudes[2] - amplitudes[1]],
      refinementRatio = differences[0] / differences[1];
    cases.push({
      name: "first-order temporal self-convergence",
      differences,
      refinementRatio,
      pass:
        differences[0] > 0 && differences[1] > 0 && refinementRatio > 1.5 && refinementRatio < 2.5,
    });
    invalid.value = 1;
    configure();
    const before = new Uint32Array(await renderer.getArrayBufferAsync(attribute));
    step();
    const rejected = await observe(),
      after = new Uint32Array(await renderer.getArrayBufferAsync(attribute));
    cases.push({
      name: "invalid column rejects local pressure before material and time publication",
      result: rejected,
      pass:
        rejected.flags[0] === 4 &&
        rejected.flags[2] !== 0 &&
        rejected.time === 0 &&
        before.every((v, i) => v === after[i]),
    });
    invalid.value = 0;
    requested.value = 1;
    configure();
    step();
    const recovered = await observe();
    cases.push({
      name: "explicit reset after an invalid column recovers",
      result: recovered,
      pass:
        recovered.flags[0] === 3 &&
        recovered.flags[2] === 0 &&
        recovered.time === 1 &&
        recovered.minimum > 0,
    });
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      lambda,
      etaH,
      pressureScale,
      normalizeLoad,
      reuseCoefficients,
      initialGuess,
      budget,
      timings,
      warmTimings,
      bytes:
        mesh.bytes +
        solver.bytes +
        pressure.bytes +
        flux.bytes +
        transport.bytes +
        attribute.array.byteLength +
        (velocityAttribute?.array.byteLength ?? 0) +
        pressureAttribute.array.byteLength +
        loadAttribute.array.byteLength +
        clockAttribute.array.byteLength,
    };
  } finally {
    for (const pass of [reset, seed, prepare, prepareLoad, publish, rememberVelocity])
      pass.dispose();
    transport.dispose();
    flux.dispose();
    solver.dispose();
    pressure.dispose();
    mesh.dispose();
  }
}
