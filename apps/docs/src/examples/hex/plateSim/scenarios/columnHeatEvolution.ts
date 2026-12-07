import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  float,
  floatBitsToUint,
  instanceIndex,
  storage,
  uint,
  uniform,
  vec2,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { columnHeat } from "../behaviours/columnHeat";
import { addFloatPair, divideFloatPairs, multiplyFloatPairs } from "../behaviours/pairedFloat";

/** Evolve an independent Dirichlet diffusion eigenmode. With columns>1 this
 * also measures full horizontal batches, without downloading their fields.
 * Every column is checked on GPU after the timed run. Coefficients are spatially
 * uniform in this benchmark; it is not a live scene or variable-material cost. */
export async function checkColumnHeatEvolution(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  cellCount = 24,
  columns = 1,
) {
  if (
    !Number.isInteger(cellCount) ||
    cellCount < 2 ||
    cellCount % 2 ||
    !Number.isInteger(columns) ||
    columns < 1
  )
    throw new Error("Heat evolution requires an even depth count and positive column count");
  const half = cellCount / 2,
    pair = (value: number) => vec2(Math.fround(value), value - Math.fround(value)),
    // Each half of the L9/24-cell state fits the portable128MiB binding limit.
    attributes = [0, 1].map(
      () => new StorageBufferAttribute(new Float32Array(columns * half * 2), 2),
    ),
    fields = attributes.map((a) => storage(a, "vec2", columns * half)),
    controls = new StorageBufferAttribute(new Uint32Array(4), 1),
    control = storage(controls, "uint", 4).toAtomic(),
    probeAttribute = new StorageBufferAttribute(new Float32Array(4), 4),
    probe = storage(probeAttribute, "vec4", 1),
    seconds = uniform(0),
    expectedHigh = uniform(0),
    expectedLow = uniform(0),
    h = Math.fround(95000 / cellCount),
    conductivity = 3,
    capacity = 3e6,
    lambda = ((4 * conductivity) / capacity / h ** 2) * Math.sin(Math.PI / (2 * cellCount)) ** 2,
    continuumLambda = (conductivity / capacity) * (Math.PI / (h * cellCount)) ** 2,
    element = (i: number, slot: Node = instanceIndex) =>
      fields[i < half ? 0 : 1].element(slot.mul(half).add(i % half));
  const reset = Fn(() => {
    for (let i = 0; i < 4; i++) atomicStore(control.element(i), uint(0));
  })()
    .compute(1)
    .setName("plateSimColumnHeatAuditReset");
  const seed = Fn(() => {
    for (let i = 0; i < cellCount; i++)
      element(i).assign(pair(300 + 100 * Math.sin((Math.PI * (i + 0.5)) / cellCount)));
  })()
    .compute(columns)
    .setName(`plateSimColumnHeatSeed${cellCount}`);
  const advance = Fn(() => {
    const result = columnHeat({
      temperature: Array.from({ length: cellCount }, (_, i) => element(i).toVar()),
      thickness: Array.from({ length: cellCount }, () => float(h)),
      capacity: Array.from({ length: cellCount }, () => float(capacity)),
      conductivity: Array.from({ length: cellCount }, () => float(conductivity)),
      heating: Array.from({ length: cellCount }, () => float(0)),
      seconds,
      top: { temperature: float(300) },
      bottom: { temperature: float(300) },
    });
    If(result.valid, () => {
      for (let i = 0; i < cellCount; i++) element(i).assign(result.temperature[i]);
      const error = addFloatPair(result.energyChange, result.boundaryEnergy.negate()).toVar(),
        relative = error.x
          .add(error.y)
          .abs()
          .div(result.energyChange.x.add(result.energyChange.y).abs().max(1));
      atomicMax(control.element(1), floatBitsToUint(relative));
    }).Else(() => {
      atomicMax(control.element(0), uint(1));
    });
  })()
    .compute(columns)
    .setName(`plateSimColumnHeatAdvance${cellCount}`);
  const audit = Fn(() => {
    const maximum = float(0).toVar();
    for (let i = 0; i < cellCount; i++) {
      const value = element(i).toVar(),
        expected = addFloatPair(
          pair(300),
          // The exact discrete amplification is supplied only to this observer.
          // It never affects the physical state or the heat timestep.
          multiplyFloatPairs(
            vec2(expectedHigh, expectedLow),
            pair(Math.sin((Math.PI * (i + 0.5)) / cellCount) * 100),
          ),
        ),
        difference = addFloatPair(value, expected.negate()).toVar();
      maximum.assign(maximum.max(difference.x.add(difference.y).abs().div(100)));
      If(value.x.add(value.y).lessThan(0), () => {
        atomicMax(control.element(3), uint(1));
      });
    }
    atomicMax(control.element(2), floatBitsToUint(maximum));
    If(instanceIndex.equal(0), () => {
      const i = Math.floor(cellCount / 2),
        value = element(i).toVar(),
        amplitude = divideFloatPairs(
          addFloatPair(value, pair(-300)),
          pair(100 * Math.sin((Math.PI * (i + 0.5)) / cellCount)),
        );
      probe.element(0).assign(vec4(value, amplitude));
    });
  })()
    .compute(columns)
    .setName(`plateSimColumnHeatAudit${cellCount}`);
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    runs: {
      steps: number;
      seconds: number;
      amplitude: number;
      exactDiscrete: number;
      temporalError: number;
      rateError: number;
    }[] = [],
    timings: unknown[] = [];
  const series = columns === 1 ? [16, 32, 64] : [1, 1, 1],
    duration = (columns === 1 ? 10 : 1) * 31557600000000;
  try {
    for (const steps of series) {
      seconds.value = Math.fround(duration / steps);
      const dt = seconds.value,
        exact = (1 + lambda * dt) ** -steps;
      expectedHigh.value = Math.fround(exact);
      expectedLow.value = exact - expectedHigh.value;
      renderer.compute(reset as never);
      renderer.compute(seed as never);
      const run = () => {
        for (let i = 0; i < steps; i++) renderer.compute(advance as never);
      };
      if (timed) timings.push(await timed(run));
      else run();
      renderer.compute(audit as never);
      const [rawControl, rawProbe] = await Promise.all([
          renderer.getArrayBufferAsync(controls),
          renderer.getArrayBufferAsync(probeAttribute),
        ]),
        status = new Uint32Array(rawControl),
        errors = new Float32Array(rawControl),
        values = new Float32Array(rawProbe),
        amplitude = values[2] + values[3],
        amplitudeError = Math.abs(amplitude / exact - 1),
        temporalError = Math.abs(amplitude - Math.exp(-lambda * dt * steps)),
        observedRate = (amplitude ** (-1 / steps) - 1) / dt,
        rateError = Math.abs(observedRate / continuumLambda - 1);
      runs.push({ steps, seconds: dt, amplitude, exactDiscrete: exact, temporalError, rateError });
      cases.push({
        name: `all ${columns} columns; ${steps} physical steps`,
        amplitude,
        exactDiscrete: exact,
        amplitudeError,
        maximumProfileError: errors[2],
        maximumHeatBudgetError: errors[1],
        temporalError,
        rateError,
        pass:
          status[0] === 0 &&
          status[3] === 0 &&
          amplitudeError < 2e-7 &&
          errors[2] < 2e-7 &&
          errors[1] < 2e-9,
      });
    }
    if (columns === 1) {
      const ratios = [
        runs[0].temporalError / runs[1].temporalError,
        runs[1].temporalError / runs[2].temporalError,
      ];
      cases.push({
        name: "first-order temporal convergence",
        ratios,
        pass: ratios.every((r) => r > 1.9 && r < 2.1),
      });
    }
    return {
      cellCount,
      columns,
      cases,
      runs,
      timings,
      bytes:
        attributes.reduce((s, a) => s + a.array.byteLength, 0) +
        controls.array.byteLength +
        probeAttribute.array.byteLength,
      largestBindingBytes: attributes[0].array.byteLength,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    for (const pass of [seed, advance, audit, reset]) pass.dispose();
  }
}
