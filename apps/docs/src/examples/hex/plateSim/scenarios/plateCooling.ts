import { Fn, instanceIndex, storage, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { plateCoolingMoments } from "../behaviours/plateCooling";

/** Independent image-solution temperature quadrature, not the GPU's integrated
 * Fourier formula. Nested Gaussian quadrature evaluates erfc directly. */
export async function checkPlateCooling(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  partial = false,
) {
  const gauss = (n: number) =>
    Array.from({ length: n }, (_, k) => {
      let x = Math.cos((Math.PI * (k + 0.75)) / (n + 0.5)),
        derivative = 0;
      for (let j = 0; j < 12; j++) {
        let previous = 1,
          current = x;
        for (let m = 2; m <= n; m++)
          [previous, current] = [current, ((2 * m - 1) * x * current - (m - 1) * previous) / m];
        derivative = (n * (x * current - previous)) / (x * x - 1);
        x -= current / derivative;
      }
      return { x, weight: 2 / ((1 - x * x) * derivative * derivative) };
    });
  const inner = gauss(32),
    outer = gauss(64);
  const erfc = (x: number) => {
    if (x >= 8) return 0;
    const half = (8 - x) / 2,
      middle = (8 + x) / 2;
    return (
      (2 / Math.sqrt(Math.PI)) *
      half *
      inner.reduce((s, g) => s + g.weight * Math.exp(-((middle + half * g.x) ** 2)), 0)
    );
  };
  const reference = (age: number, h: number, kappa: number, depth = h) => {
    if (age === 0 || depth === 0) return [0, 0];
    const f = (kappa * age) / h ** 2,
      root = 2 * Math.sqrt(f),
      extent = Math.min(depth / h, 12 * Math.sqrt(f)),
      pairs = Math.ceil(8 * Math.sqrt(f)) + 2;
    let mass = 0,
      moment = 0;
    for (const g of outer) {
      const z = ((g.x + 1) * extent) / 2;
      let deficit = 0;
      for (let k = 0; k < pairs; k++)
        deficit += erfc((2 * k + z) / root) - erfc((2 * k + 2 - z) / root);
      mass += g.weight * deficit;
      moment += g.weight * z * deficit;
    }
    return [(mass * extent * h) / 2, (moment * extent * h * h) / 2];
  };
  const samples: {
      name: string;
      age: number;
      h: number;
      kappa: number;
      depth?: number;
      valid: boolean;
    }[] = [],
    kappa = (0.0000008 * 31557600000000) / 1000000;
  for (const h of [25, 95, 200])
    for (const f of [
      0, 1e-14, 1e-8, 0.0001, 0.009999, 0.01, 0.010001, 0.02, 0.1, 0.5, 1, 4, 16, 1000,
    ])
      for (const fraction of partial ? [0, 1e-8, 1e-5, 0.001, 0.05, 0.2, 0.5, 0.999999, 1] : [1])
        samples.push({
          name: `plate ${h} km, Fourier number ${f}${partial ? `, depth ${fraction} H` : ""}`,
          age: (f * h * h) / kappa,
          h,
          kappa,
          depth: fraction * h,
          valid: true,
        });
  if (partial)
    for (const q of [0.499999, 0.5, 0.500001, 0.8, 1.5, 3, 7.99999, 8, 8.00001])
      samples.push({
        name: `half-space evaluation switch q=${q}`,
        age: 0.25 / kappa,
        h: 95,
        kappa,
        depth: q,
        valid: true,
      });
  const scalingStart = samples.length;
  for (const scale of [1, 10])
    samples.push({
      name: `length units ${scale}`,
      age: 17,
      h: 95 * scale,
      kappa: kappa * scale * scale,
      depth: (partial ? 17 : 95) * scale,
      valid: true,
    });
  samples.push({
    name: "time units 1000",
    age: 0.017,
    h: 95,
    kappa: kappa * 1000,
    depth: partial ? 17 : 95,
    valid: true,
  });
  for (const [name, age, h, diffusivity] of [
    ["negative age", -1, 95, kappa],
    ["zero thickness", 10, 0, kappa],
    ["negative thickness", 10, -95, kappa],
    ["zero diffusivity", 10, 95, 0],
    ["negative diffusivity", 10, 95, -kappa],
    ["NaN age", NaN, 95, kappa],
    ["infinite age", Infinity, 95, kappa],
    ["NaN thickness", 10, NaN, kappa],
    ["infinite thickness", 10, Infinity, kappa],
    ["NaN diffusivity", 10, 95, NaN],
    ["infinite diffusivity", 10, 95, Infinity],
  ] as [string, number, number, number][])
    samples.push({ name, age, h, kappa: diffusivity, valid: false });
  if (partial)
    for (const depth of [-1, 96, NaN, Infinity])
      samples.push({
        name: `invalid layer depth ${depth}`,
        age: 10,
        h: 95,
        kappa,
        depth,
        valid: false,
      });
  const data = new Float32Array(samples.flatMap((s) => [s.age, s.h, s.kappa, s.depth ?? s.h])),
    inputAttribute = new StorageBufferAttribute(data, 4),
    input = storage(inputAttribute, "vec4", samples.length).toReadOnly(),
    attribute = new StorageBufferAttribute(new Float32Array(samples.length * 4), 4),
    output = storage(attribute, "vec4", samples.length);
  const pass = Fn(() => {
    const field = input.element(instanceIndex).toVar(),
      moments = plateCoolingMoments(field.x, field.y, field.z, partial ? field.w : undefined);
    output
      .element(instanceIndex)
      .assign(vec4(moments.massDepth, moments.firstMoment, moments.valid.select(1, 0), 0));
  })()
    .compute(samples.length)
    .setName(partial ? "plateSimCoolingLayerMomentsCheck" : "plateSimCoolingMomentsCheck");
  const run = () => renderer.compute(pass as never),
    read = async () => new Float32Array(await renderer.getArrayBufferAsync(attribute));
  try {
    run();
    const actual = await read(),
      cases = samples.map((s, i) => {
        const observed = Array.from(actual.subarray(i * 4, i * 4 + 2)),
          values = Array.from(data.subarray(i * 4, i * 4 + 4)),
          expected = s.valid
            ? reference(values[0], values[1], values[2], partial ? values[3] : undefined)
            : [0, 0],
          error = Math.max(
            ...observed.map(
              (v, k) => Math.abs(v - expected[k]) / Math.max(Math.abs(expected[k]), 1e-30),
            ),
          );
        return {
          name: s.name,
          observed,
          expected,
          error,
          pass:
            actual[i * 4 + 2] === Number(s.valid) &&
            error < 3e-6 &&
            observed[0] >= 0 &&
            observed[1] >= 0,
        };
      });
    const scaleError = Math.max(
        ...[0, 1].map((k) =>
          Math.abs(
            actual[(scalingStart + 1) * 4 + k] / actual[scalingStart * 4 + k] / 10 ** (k + 1) - 1,
          ),
        ),
      ),
      timeError = Math.max(
        ...[0, 1].map((k) =>
          Math.abs(actual[(scalingStart + 2) * 4 + k] / actual[scalingStart * 4 + k] - 1),
        ),
      );
    cases.push({
      name: "spatial and time unit covariance",
      observed: [scaleError, timeError],
      expected: [0, 0],
      error: Math.max(scaleError, timeError),
      pass: scaleError < 1e-6 && timeError < 1e-6,
    });
    run();
    const repeated = await read();
    cases.push({
      name: "exact repeated constitutive evaluation",
      observed: [],
      expected: [],
      error: 0,
      pass: new Uint32Array(actual.buffer).every(
        (v, k) => v === new Uint32Array(repeated.buffer)[k],
      ),
    });
    const timings: unknown[] = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) run();
          }),
        );
    return {
      cases,
      timings,
      bytes: inputAttribute.array.byteLength + attribute.array.byteLength,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pass.dispose();
  }
}
