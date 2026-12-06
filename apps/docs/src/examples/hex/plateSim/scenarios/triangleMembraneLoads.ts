import { Fn, instanceIndex, storage, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { triangleMembraneLoads } from "../behaviours/triangleMembraneLoads";

/** Independent frame-gradient and barycentric dual-segment references. */
export async function checkTriangleMembraneLoads(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  type V = [number, number, number];
  type Sample = {
    name: string;
    position: V[];
    velocity: V[];
    pressure: V;
    basal: V;
    valid: boolean;
  };
  const add = (a: V, b: V) => a.map((v, k) => v + b[k]) as V,
    sub = (a: V, b: V) => a.map((v, k) => v - b[k]) as V,
    mul = (a: V, k: number) => a.map((v) => v * k) as V,
    dot = (a: V, b: V) => a.reduce((sum, v, k) => sum + v * b[k], 0),
    cross = (a: V, b: V): V => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    norm = (a: V) => Math.hypot(...a),
    unit = (a: V) => mul(a, 1 / norm(a));
  let randomState = 971;
  const random = () => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 4294967296;
    },
    vector = (): V => [random() - 0.5, random() - 0.5, random() - 0.5];
  const samples: Sample[] = [];
  for (let k = 0; k < 96; k++) {
    const t = unit(vector()),
      u = unit(cross(t, vector())),
      length = 10 ** ((k % 7) - 3),
      origin = mul(vector(), length);
    samples.push({
      name: `rotated element ${k}`,
      position: [
        origin,
        add(origin, mul(t, length)),
        add(origin, mul(add(mul(t, 0.1 + random()), mul(u, 0.2 + random())), length)),
      ],
      velocity: [vector(), vector(), vector()].map((v) => mul(v, 10 ** ((k % 5) - 2))),
      pressure: mul(vector(), 10 ** ((k % 9) - 4)),
      basal: [random() * 2, random() * 2, random() * 2],
      valid: true,
    });
  }
  const base: Sample = {
    name: "base",
    position: [
      [0, 0, 0],
      [1, 0, 0],
      [0.25, 1, 0],
    ],
    velocity: [
      [0.2, -0.4, 0],
      [-0.3, 0.5, 0],
      [0.7, 0.8, 0],
    ],
    pressure: [1, 3, -2],
    basal: [1, 2, 3],
    valid: true,
  };
  const gaugeStart = samples.length;
  samples.push(
    base,
    {
      ...base,
      name: "exact uniform pressure gauge",
      pressure: base.pressure.map((p) => p + 2 ** 20) as V,
    },
    { ...base, name: "constant pressure", pressure: [2 ** 20, 2 ** 20, 2 ** 20] },
    {
      ...base,
      name: "one-ulp pressure differences",
      pressure: [2 ** 20, 2 ** 20 + 0.125, 2 ** 20 - 0.25],
    },
    { ...base, name: "no basal drag", basal: [0, 0, 0] },
    {
      ...base,
      name: "zero velocity",
      velocity: [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
    },
  );
  for (const [name, changes] of [
    ["negative drag", { basal: [1, -1, 1] }],
    ["nonfinite drag", { basal: [1, Infinity, 1] }],
    ["nonfinite pressure", { pressure: [0, NaN, 0] }],
    [
      "nonfinite velocity",
      {
        velocity: [
          [0, 0, 0],
          [NaN, 0, 0],
          [0, 0, 0],
        ],
      },
    ],
    [
      "nonfinite position",
      {
        position: [
          [0, 0, 0],
          [Infinity, 0, 0],
          [0, 1, 0],
        ],
      },
    ],
    [
      "zero area",
      {
        position: [
          [0, 0, 0],
          [1, 0, 0],
          [2, 0, 0],
        ],
      },
    ],
    [
      "overflowing basal load",
      {
        basal: [1e30, 1e30, 1e30],
        velocity: [
          [1e30, 0, 0],
          [0, 1e30, 0],
          [0, 0, 1e30],
        ],
      },
    ],
    ["overflowing pressure difference", { pressure: [-3e38, 3e38, 0] }],
  ] as [string, Partial<Sample>][])
    samples.push({ ...base, ...changes, name, valid: false });
  const inputData = new Float32Array(samples.length * 32),
    outputData = new Float32Array(samples.length * 24);
  for (let k = 0; k < samples.length; k++) {
    const s = samples[k];
    [...s.position, ...s.velocity, s.pressure, s.basal].forEach((v, j) =>
      inputData.set(v, k * 32 + j * 4),
    );
    s.position = s.position.map((v) => v.map(Math.fround) as V);
    s.velocity = s.velocity.map((v) => v.map(Math.fround) as V);
    s.pressure = s.pressure.map(Math.fround) as V;
    s.basal = s.basal.map(Math.fround) as V;
  }
  const inputAttribute = new StorageBufferAttribute(inputData, 4),
    outputAttribute = new StorageBufferAttribute(outputData, 4),
    input = storage(inputAttribute, "vec4", samples.length * 8).toReadOnly(),
    output = storage(outputAttribute, "vec4", samples.length * 6);
  const evaluate = Fn(() => {
    const at = instanceIndex.mul(8),
      out = instanceIndex.mul(6),
      p = [0, 1, 2].map((k) => input.element(at.add(k)).xyz),
      v = [3, 4, 5].map((k) => input.element(at.add(k)).xyz),
      r = triangleMembraneLoads(
        [p[0], p[1], p[2]],
        [v[0], v[1], v[2]],
        input.element(at.add(6)).xyz,
        input.element(at.add(7)).xyz,
      );
    output.element(out).assign(vec4(r.pressureAction, r.area));
    for (let k = 0; k < 3; k++) output.element(out.add(k + 1)).assign(vec4(r.basalAction[k], 0));
    output.element(out.add(4)).assign(vec4(r.flux, r.valid));
    output.element(out.add(5)).assign(vec4(r.basalPower, 0, 0, 0));
  })()
    .compute(samples.length)
    .setName("plateSimTriangleLoadsFixture");
  try {
    renderer.compute(evaluate);
    const first = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    const cases = [];
    for (let k = 0; k < samples.length; k++) {
      const s = samples[k],
        b = k * 24,
        actual = first.subarray(b, b + 24);
      if (!s.valid) {
        cases.push({ name: s.name, pass: actual.every((v) => v === 0) });
        continue;
      }
      const a = sub(s.position[1], s.position[0]),
        c = sub(s.position[2], s.position[0]),
        t = unit(a),
        normal = unit(cross(a, c)),
        u = cross(normal, t),
        x = dot(c, t),
        y = dot(c, u),
        area = norm(cross(a, c)) / 2,
        gx = (s.pressure[1] - s.pressure[0]) / norm(a),
        gy = (s.pressure[2] - s.pressure[0] - x * gx) / y,
        gradient = add(mul(t, gx), mul(u, gy)),
        wantedLoad = mul(gradient, -area / 3),
        center = mul(add(add(s.position[0], s.position[1]), s.position[2]), 1 / 3),
        mean = mul(add(add(s.velocity[0], s.velocity[1]), s.velocity[2]), 1 / 3),
        wantedFlux = [0, 1, 2].map((i) => {
          const j = (i + 1) % 3,
            midpoint = mul(add(s.position[i], s.position[j]), 0.5);
          return dot(mean, cross(normal, sub(midpoint, center)));
        }),
        wantedBasal = s.velocity.map((v, i) => mul(v, (s.basal[i] * area) / 3)),
        pressureScale = Math.max(norm(wantedLoad), 1e-30),
        basalScale = Math.max(...wantedBasal.map(norm), 1e-30),
        fluxScale = Math.max(norm(mean) * Math.sqrt(area), 1e-30);
      let pressureError = 0,
        basalError = 0,
        fluxError = 0,
        pressureWork = 0,
        fluxWork = 0,
        basalWork = 0;
      for (let i = 0; i < 3; i++) {
        pressureError = Math.max(
          pressureError,
          Math.abs(actual[i] - wantedLoad[i]) / pressureScale,
        );
        fluxError = Math.max(fluxError, Math.abs(actual[16 + i] - wantedFlux[i]) / fluxScale);
        for (let j = 0; j < 3; j++) {
          basalError = Math.max(
            basalError,
            Math.abs(actual[4 + i * 4 + j] - wantedBasal[i][j]) / basalScale,
          );
          pressureWork += actual[j] * s.velocity[i][j];
          basalWork += actual[4 + i * 4 + j] * s.velocity[i][j];
        }
        fluxWork += (s.pressure[i] - s.pressure[(i + 1) % 3]) * actual[16 + i];
      }
      const workScale = Math.max(
          pressureScale * s.velocity.reduce((sum, v) => sum + norm(v), 0),
          1e-30,
        ),
        pressureWorkError = Math.abs(pressureWork - fluxWork) / workScale,
        basalWorkError = Math.abs(actual[20] - basalWork) / Math.max(basalWork, 1e-30),
        areaError = Math.abs(actual[3] / area - 1);
      cases.push({
        name: s.name,
        pressureError,
        basalError,
        fluxError,
        pressureWorkError,
        basalWorkError,
        areaError,
        pass:
          actual.every(Number.isFinite) &&
          actual[19] === 1 &&
          actual[20] >= 0 &&
          pressureError < 3e-5 &&
          basalError < 3e-5 &&
          fluxError < 3e-5 &&
          pressureWorkError < 3e-5 &&
          basalWorkError < 3e-5 &&
          areaError < 3e-6,
      });
    }
    cases.push({
      name: "uniform pressure offset is bitwise invisible",
      pass: first
        .subarray(gaugeStart * 24, gaugeStart * 24 + 24)
        .every((v, i) => v === first[(gaugeStart + 1) * 24 + i]),
    });
    renderer.compute(evaluate);
    const again = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    cases.push({
      name: "repeated load and flux evaluation is exact",
      pass: first.every((v, i) => v === again[i]),
    });
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) renderer.compute(evaluate);
          }),
        );
    return {
      pass: cases.every((c) => c.pass),
      cases,
      inputs: samples.length,
      bytes: inputData.byteLength + outputData.byteLength,
      timingEvaluations: 128,
      timings,
    };
  } finally {
    evaluate.dispose();
  }
}
