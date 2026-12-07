import { Fn, float, instanceIndex, storage, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { isostaticColumn } from "../behaviours/isostaticColumn";

/** Independent mass balance and density integration at two compensation planes.
 * Piecewise Gaussian quadrature integrates actual layers and triangular density
 * anomalies; bisection finds the surface whose total column mass equals the
 * reference. It does not use the GPU's depth-cancelled moment formula. */
export async function checkIsostaticColumn(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  referenceDatums = false,
) {
  type Sample = {
    name: string;
    h: number[];
    ref: number[];
    density: number[];
    anomaly: number[];
    referenceAnomaly: number[];
    offset: number;
    referenceOffset: number;
    referenceElevation: number;
    mantle: number;
    water: number;
    gravity: number;
    scale: number;
    valid: boolean;
    weak?: boolean;
  };
  const samples: Sample[] = [],
    triangle = (height: number, amplitude: number, offset: number) => [
      (amplitude * height) / 2,
      ((amplitude * height) / 2) * (offset + height / 3),
    ];
  const sample = (name: string, changes: Partial<Sample> = {}): Sample => ({
    name,
    h: [0, 0, 40, 0],
    ref: [0, 0, 35, 0],
    density: [2200, 2800, 2800, 2900],
    anomaly: [0, 0],
    referenceAnomaly: [0, 0],
    offset: 0,
    referenceOffset: 0,
    referenceElevation: 0,
    mantle: 3300,
    water: 1000,
    gravity: 9.81,
    scale: 1,
    valid: true,
    ...changes,
  });
  for (const c of [0, 15, 35, 55])
    for (const cover of [0, 1, 8])
      samples.push(
        sample(`layered C=${c}, cover=${cover}`, {
          h: [cover, cover / 2, c, c === 0 ? 7 : 0],
          anomaly: triangle(90, 120, 20),
          referenceAnomaly: triangle(120, 80, 35),
          offset: 20,
          referenceOffset: 35,
        }),
      );
  for (const amplitude of [-40, 0, 150])
    samples.push(
      sample(`signed density anomaly ${amplitude}`, {
        h: [2, 3, 20, 7],
        anomaly: triangle(100, amplitude, 32),
        offset: 32,
      }),
    );
  samples.push(sample("identical columns", { h: [0, 0, 35, 0] }));
  for (const c of [35.000004, 35.00004, 35.0004])
    samples.push(
      sample(`weak continental thickening ${c - 35} km`, {
        h: [0, 0, c, 0],
        weak: true,
      }),
    );
  const scalingStart = samples.length;
  for (const scale of [0.01, 1, 100])
    samples.push(
      sample(`length scaling ${scale}`, {
        scale,
        h: [2, 3, 40, 7].map((v) => v * scale),
        ref: [0, 0, 35 * scale, 0],
        anomaly: triangle(90 * scale, 100, 52 * scale),
        offset: 52 * scale,
        referenceAnomaly: triangle(120 * scale, 80, 35 * scale),
        referenceOffset: 35 * scale,
      }),
    );
  let seed = 719;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let k = 0; k < 128; k++) {
    const h = [10 * random(), 10 * random(), 70 * random(), 10 * random()],
      offset = h.reduce((s, v) => s + v, 0),
      height = 20 + 150 * random();
    samples.push(
      sample(`mixed column ${k}`, {
        h,
        offset,
        anomaly: triangle(height, -40 + 180 * random(), offset),
        referenceAnomaly: triangle(100, 80, 35),
        referenceOffset: 35,
      }),
    );
  }
  for (const [name, changes] of [
    ["negative layer", { h: [-1, 0, 35, 0] }],
    ["NaN layer", { h: [0, 0, NaN, 0] }],
    ["infinite density", { density: [2200, Infinity, 2800, 2900] }],
    ["NaN density moment", { anomaly: [NaN, 0] }],
    ["water equals mantle", { water: 3300 }],
    ["negative water density", { water: -1 }],
    ["zero gravity", { gravity: 0 }],
    ["infinite reference moment", { referenceAnomaly: [0, Infinity] }],
    ["overflowing layer moment", { h: [1e30, 0, 35, 0] }],
  ] as [string, Partial<Sample>][])
    samples.push(sample(name, { ...changes, valid: false }));
  let gaugeStart = 0;
  if (referenceDatums) {
    const original = samples.filter((s) => s.valid && !s.weak);
    for (const elevation of [-2.6, 0.4])
      for (const s of original)
        samples.push({
          ...s,
          name: `${s.name}; reference elevation ${elevation} km`,
          referenceElevation: elevation * s.scale,
        });
    for (const elevation of [-12, -2.6, -1e-6, 0, 1e-6, 0.4, 8]) {
      samples.push(
        sample(`identical columns at elevation ${elevation} km`, {
          h: [0, 0, 35, 0],
          referenceElevation: elevation,
        }),
      );
      for (const c of [0, 20, 35, 55, 80])
        samples.push(
          sample(`sea-level crossing C=${c}, reference elevation ${elevation} km`, {
            h: [0, 0, c, 0],
            referenceElevation: elevation,
          }),
        );
    }
    gaugeStart = samples.length;
    // Both reference columns have exactly the same mass above the compensation
    // plane, but different elevations and pressure integrals. Changing between
    // them may only add a spatially constant pressure offset.
    for (const [c, elevation] of [
      [35, 0.5],
      [25, -1],
    ])
      for (const current of [40, 15])
        samples.push(
          sample(`reference gauge C=${c}, current C=${current}`, {
            h: [0, 0, current, 0],
            ref: [0, 0, c, 0],
            mantle: 3200,
            water: 800,
            referenceElevation: elevation,
          }),
        );
    for (const elevation of [NaN, Infinity, 1e30, -1e30])
      samples.push(
        sample(`invalid reference elevation ${elevation}`, {
          referenceElevation: elevation,
          valid: false,
        }),
      );
  }
  const data = new Float32Array(
      samples.flatMap((s) => [
        ...s.h,
        ...s.density,
        ...s.anomaly,
        s.mantle,
        s.water,
        ...s.ref,
        ...s.referenceAnomaly,
        s.gravity,
        s.referenceElevation,
      ]),
    ),
    sourceAttribute = new StorageBufferAttribute(data, 4),
    source = storage(sourceAttribute, "vec4", samples.length * 5).toReadOnly(),
    attribute = new StorageBufferAttribute(new Float32Array(samples.length * 4), 4),
    output = storage(attribute, "vec4", samples.length);
  const pass = Fn(() => {
    const at = instanceIndex.mul(5),
      column = source.element(at).toVar(),
      density = source.element(at.add(1)).toVar(),
      thermal = source.element(at.add(2)).toVar(),
      ref = source.element(at.add(3)).toVar(),
      refThermal = source.element(at.add(4)).toVar();
    const result = isostaticColumn({
      thickness: column,
      density,
      anomaly: thermal.xy,
      referenceThickness: ref,
      referenceAnomaly: refThermal.xy,
      referenceElevationKm: referenceDatums ? refThermal.w : undefined,
      mantleDensity: thermal.z,
      waterDensity: thermal.w,
      gravity: refThermal.z,
    });
    output
      .element(instanceIndex)
      .assign(vec4(result.elevationKm, result.pressureTN, float(result.valid), 0));
  })()
    .compute(samples.length)
    .setName("plateSimIsostaticColumnCheck");
  const run = () => renderer.compute(pass as never),
    read = async () => new Float32Array(await renderer.getArrayBufferAsync(attribute));
  const reference = (s: Sample, depth: number) => {
    const integrate = (h: number[], moment: number[], offset: number, e: number) => {
      const edges = [0];
      for (const v of h) edges.push(edges[edges.length - 1] + v);
      // Recover the triangular profile from the actual uploaded moments.
      const height = moment[0] === 0 ? 0 : 3 * (moment[1] / moment[0] - offset),
        amplitude = height === 0 ? 0 : (2 * moment[0]) / height;
      const cuts = [-depth, 0, e, ...edges.map((z) => e - z), e - offset, e - offset - height]
        .filter((y) => y >= -depth && y <= Math.max(e, 0))
        .sort((a, b) => a - b);
      let mass = 0,
        first = 0;
      for (let i = 1; i < cuts.length; i++) {
        const half = (cuts[i] - cuts[i - 1]) / 2,
          middle = (cuts[i] + cuts[i - 1]) / 2;
        for (const [x, w] of [
          [-Math.sqrt(3 / 5), 5 / 9],
          [0, 8 / 9],
          [Math.sqrt(3 / 5), 5 / 9],
        ]) {
          const y = middle + half * x,
            z = e - y;
          let density = y > e ? s.water : s.mantle;
          if (y <= e) {
            for (let k = 0; k < 4; k++)
              if (z >= edges[k] && z < edges[k + 1]) density = s.density[k];
            if (z >= offset && z <= offset + height && height > 0)
              density += amplitude * (1 - (z - offset) / height);
          }
          mass += density * half * w;
          first += density * (depth + y) * half * w;
        }
      }
      return [mass, first];
    };
    const ref = integrate(s.ref, s.referenceAnomaly, s.referenceOffset, s.referenceElevation);
    let low = -50 * s.scale,
      high = 50 * s.scale;
    for (let k = 0; k < 64; k++) {
      const middle = (low + high) / 2;
      if (integrate(s.h, s.anomaly, s.offset, middle)[0] > ref[0]) high = middle;
      else low = middle;
    }
    const e = (low + high) / 2;
    return [e, (integrate(s.h, s.anomaly, s.offset, e)[1] - ref[1]) * s.gravity * 1e-6];
  };
  try {
    run();
    const actual = await read(),
      cases = samples.map((s, i) => {
        const start = i * 20,
          values = Array.from(data.subarray(start, start + 20)),
          uploaded = {
            ...s,
            h: values.slice(0, 4),
            density: values.slice(4, 8),
            anomaly: values.slice(8, 10),
            mantle: values[10],
            water: values[11],
            ref: values.slice(12, 16),
            referenceAnomaly: values.slice(16, 18),
            gravity: values[18],
            referenceElevation: values[19],
          },
          observed = Array.from(actual.subarray(i * 4, i * 4 + 2)),
          expected = s.valid ? reference(uploaded, 400 * s.scale) : [0, 0],
          deeper = s.valid ? reference(uploaded, 800 * s.scale) : [0, 0],
          error = Math.max(
            ...observed.map(
              (v, k) =>
                Math.abs(v - expected[k]) / Math.max(s.scale ** (k + 1), Math.abs(expected[k])),
            ),
          ),
          gaugeError = Math.max(
            ...deeper.map(
              (v, k) =>
                Math.abs(v - expected[k]) / Math.max(s.scale ** (k + 1), Math.abs(expected[k])),
            ),
          );
        let weakError = 0;
        if (s.weak) {
          const c = uploaded.h[2],
            c0 = uploaded.ref[2],
            exact =
              ((uploaded.gravity *
                1e-6 *
                0.5 *
                (uploaded.mantle - uploaded.density[2]) *
                uploaded.density[2]) /
                uploaded.mantle) *
              (c - c0) *
              (c + c0);
          weakError = Math.abs(observed[1] / exact - 1);
        }
        return {
          name: s.name,
          observed,
          expected,
          error,
          gaugeError,
          weakError,
          pass:
            actual[i * 4 + 2] === Number(s.valid) &&
            error < 3e-6 &&
            gaugeError < 1e-8 &&
            weakError < 2e-6,
        };
      });
    const scalingError = Math.max(
      ...[0, 2].flatMap((i) =>
        [0, 1].map((k) => {
          const value = actual[(scalingStart + i) * 4 + k],
            baseline = actual[(scalingStart + 1) * 4 + k];
          return Math.abs(value / baseline / samples[scalingStart + i].scale ** (k + 1) - 1);
        }),
      ),
    );
    cases.push({
      name: "length scaling of elevation and pressure",
      observed: [scalingError],
      expected: [0],
      error: scalingError,
      gaugeError: 0,
      weakError: 0,
      pass: scalingError < 2e-6,
    });
    if (referenceDatums) {
      const first = gaugeStart * 4,
        elevationError = Math.max(
          Math.abs(actual[first] - actual[first + 8]),
          Math.abs(actual[first + 4] - actual[first + 12]),
        ),
        pressureDifference = actual[first + 1] - actual[first + 5],
        alternateDifference = actual[first + 9] - actual[first + 13],
        error = Math.max(
          elevationError,
          Math.abs(pressureDifference - alternateDifference) / Math.abs(pressureDifference),
        );
      cases.push({
        name: "equal-mass reference changes only the pressure gauge",
        observed: [elevationError, pressureDifference, alternateDifference],
        expected: [0, pressureDifference, pressureDifference],
        error,
        gaugeError: 0,
        weakError: 0,
        pass: error < 2e-6,
      });
    }
    run();
    const repeated = await read();
    cases.push({
      name: "exact repeated column evaluation",
      observed: [],
      expected: [],
      error: 0,
      gaugeError: 0,
      weakError: 0,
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
      bytes: data.byteLength + attribute.array.byteLength,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pass.dispose();
  }
}
