import { Fn, instanceIndex, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import {
  membraneEdgeGeometry,
  membraneEdgeMode,
  membraneEdgeProduct,
} from "../behaviours/membraneEdge";
import { membraneNormalMode, membraneNormalProduct } from "../behaviours/membraneNormal";

/** Independent quadrature of the physical velocity on an oriented great-circle
 * segment. Small zero-mean slip fixtures expose cancellation of finite-edge
 * variance, which matrix entry-wise comparisons alone cannot detect. */
export async function checkMembraneEdge(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  direction: "tangent" | "normal" = "tangent",
) {
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));
  type Mode = { rotation: number[]; rate: number[][] };
  type Sample = {
    name: string;
    before: number[];
    after: number[];
    first: Mode;
    second: Mode;
    weak?: boolean;
    null?: boolean;
  };
  const zero = () => [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const samples: Sample[] = [];
  for (const angle of [0.0001, 0.001, 0.002, 0.01, 0.1, 0.5, 1, 1.99, 2.01, 2.8]) {
    const weak =
      direction === "normal"
        ? { rotation: [1, 0, 0], rate: zero() }
        : {
            rotation: [0, 0, -1],
            rate: [
              [0, 1, 0],
              [1, 0, 0],
              [0, 0, 0],
            ],
          };
    samples.push({
      name: `weak finite edge ${angle}`,
      before: [Math.cos(angle / 2), -Math.sin(angle / 2), 0],
      after: [Math.cos(angle / 2), Math.sin(angle / 2), 0],
      first: weak,
      second: weak,
      weak: true,
    });
    for (let k = 0; k < 8; k++) {
      const m = unit([Math.sin(k + 0.3), Math.cos(k * 1.7), Math.sin(k * 2.1)]);
      const t = unit(cross(m, Math.abs(m[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0]));
      const mode = (j: number) => {
        const r = zero();
        for (let x = 0; x < 3; x++)
          for (let y = x; y < 3; y++) r[x][y] = r[y][x] = Math.sin(j * 1.3 + x * 2.7 + y * 0.7);
        return { rotation: [Math.cos(j), Math.sin(j * 1.1), Math.cos(j * 2.2)], rate: r };
      };
      const first = mode(k),
        second = k % 2 ? mode(k + 3) : first;
      const before = m.map((v, i) => v * Math.cos(angle / 2) - t[i] * Math.sin(angle / 2));
      const after = m.map((v, i) => v * Math.cos(angle / 2) + t[i] * Math.sin(angle / 2));
      samples.push({ name: `mixed modes ${angle}/${k}`, before, after, first, second });
      samples.push({
        name: `reversed edge ${angle}/${k}`,
        before: after,
        after: before,
        first,
        second,
      });
    }
  }
  const isotropic = {
    rotation: [0, 0, 0],
    rate: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  };
  samples.push({
    name: "isotropic gauge",
    before: [1, 0, 0],
    after: [0, 1, 0],
    first: isotropic,
    second: isotropic,
    null: true,
  });
  const data = new Float32Array(samples.length * 30);
  samples.forEach((s, i) =>
    data.set(
      [
        ...s.before,
        ...s.after,
        ...s.first.rotation,
        ...s.first.rate.flat(),
        ...s.second.rotation,
        ...s.second.rate.flat(),
      ],
      i * 30,
    ),
  );
  const inputAttribute = new StorageBufferAttribute(data, 3),
    input = storage(inputAttribute, "vec3", samples.length * 10).toReadOnly();
  const outputAttribute = new StorageBufferAttribute(new Float32Array(samples.length * 8), 2),
    output = storage(outputAttribute, "vec2", samples.length * 4);
  const pass = Fn(() => {
    const i = uint(instanceIndex),
      base = i.mul(10),
      edge = membraneEdgeGeometry(input.element(base), input.element(base.add(1)));
    const mode = (offset: number) =>
      membraneEdgeMode(edge, input.element(base.add(offset)), [
        input.element(base.add(offset + 1)),
        input.element(base.add(offset + 2)),
        input.element(base.add(offset + 3)),
      ]);
    const first = mode(2),
      second = mode(6);
    output.element(i.mul(4).add(1)).assign(first.pressure);
    if (direction === "normal") {
      const mode = (offset: number) =>
        membraneNormalMode(edge, input.element(base.add(offset)), [
          input.element(base.add(offset + 1)),
          input.element(base.add(offset + 2)),
          input.element(base.add(offset + 3)),
        ]);
      const a = mode(2),
        b = mode(6);
      output.element(i.mul(4)).assign(membraneNormalProduct(edge, a, b));
      output.element(i.mul(4).add(2)).assign(membraneNormalProduct(edge, a, a));
      output.element(i.mul(4).add(3)).assign(membraneNormalProduct(edge, b, a));
    } else {
      output.element(i.mul(4)).assign(membraneEdgeProduct(edge, first, second));
      output.element(i.mul(4).add(2)).assign(membraneEdgeProduct(edge, first, first));
      output.element(i.mul(4).add(3)).assign(membraneEdgeProduct(edge, second, first));
    }
  })()
    .compute(samples.length)
    .setName(direction === "normal" ? "plateSimMembraneNormalCheck" : "plateSimMembraneEdgeCheck");
  // Gauss-Legendre32 generated independently, including enough nodes for the
  // almost-antipodal case. The reference evaluates velocities, not modal factors.
  const quadrature = Array.from({ length: 32 }, (_, i) => {
    let x = Math.cos((Math.PI * (i + 0.75)) / 32.5),
      derivative = 0;
    for (let iteration = 0; iteration < 16; iteration++) {
      let p = 1,
        q = 0;
      for (let j = 1; j <= 32; j++) {
        const previous = q;
        q = p;
        p = ((2 * j - 1) * x * q - (j - 1) * previous) / j;
      }
      derivative = (32 * (x * p - q)) / (x * x - 1);
      const next = x - p / derivative;
      if (Math.abs(next - x) < 1e-15) {
        x = next;
        break;
      }
      x = next;
    }
    return { x, weight: 2 / ((1 - x * x) * derivative * derivative) };
  });
  const reference = (index: number) => {
    const row = Array.from(data.slice(index * 30, index * 30 + 30));
    const before = row.slice(0, 3),
      after = row.slice(3, 6),
      m = unit(before.map((v, k) => v + after[k]));
    const chord = after.map((v, k) => v - before[k]),
      theta = 2 * Math.asin(Math.hypot(...chord) / 2),
      normal = unit(cross(m, chord)),
      t = cross(normal, m);
    const modes = [6, 18].map((offset) => ({
      rotation: row.slice(offset, offset + 3),
      rate: Array.from({ length: 3 }, (_, k) => row.slice(offset + 3 + k * 3, offset + 6 + k * 3)),
    }));
    let product = 0,
      self = 0,
      pressure = 0;
    for (const { x, weight } of quadrature) {
      const s = (x * theta) / 2,
        r = m.map((v, k) => v * Math.cos(s) + t[k] * Math.sin(s)),
        tangent = m.map((v, k) => -v * Math.sin(s) + t[k] * Math.cos(s));
      const v = modes.map((mode) => {
        const er = mode.rate.map((row) => dot(row, r)),
          radial = dot(r, er),
          rotation = cross(mode.rotation, r);
        return er.map((v, k) => v - r[k] * radial + rotation[k]);
      });
      const first = dot(v[0], direction === "normal" ? normal : tangent),
        second = dot(v[1], direction === "normal" ? normal : tangent),
        w = (weight * theta) / 2;
      product += w * first * second;
      self += w * first * first;
      pressure += w * dot(v[0], normal);
    }
    // Preserve the discrete vertex-potential rotation used by the live pressure
    // law. Rounded input endpoints need not have exactly equal unit length.
    const rotationalQuadrature = dot(modes[0].rotation, cross(m, normal)) * Math.hypot(...chord);
    pressure +=
      dot(
        modes[0].rotation,
        before.map((v, k) => v - after[k]),
      ) - rotationalQuadrature;
    return {
      product,
      self,
      pressure,
      theta,
      magnitude: Math.max(1, ...row.slice(6).map(Math.abs)),
    };
  };
  try {
    renderer.compute(pass as never);
    const first = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    renderer.compute(pass as never);
    const second = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    const repeat = first.every((v, i) => v === second[i]);
    const cases = samples.map((sample, i) => {
      const r = reference(i),
        actual = Array.from(
          { length: 4 },
          (_, k) => first[i * 8 + 2 * k] + first[i * 8 + 2 * k + 1],
        );
      const scale = sample.weak ? Math.abs(r.product) : r.theta * r.magnitude * r.magnitude;
      const error = Math.abs(actual[0] - r.product) / Math.max(scale, 1e-30);
      const pressureError = Math.abs(actual[1] - r.pressure) / (r.theta * r.magnitude);
      const reciprocity = Math.abs(actual[0] - actual[3]) / Math.max(scale, 1e-30);
      return {
        name: sample.name,
        actual: actual[0],
        expected: r.product,
        error,
        pressureError,
        reciprocity,
        positive: actual[2] >= 0,
        pass:
          error < 2e-6 &&
          pressureError < 2e-6 &&
          reciprocity < 1e-12 &&
          actual[2] >= 0 &&
          (!sample.null || actual.every((v) => v === 0)),
      };
    });
    const timings = [];
    if (timed)
      for (let i = 0; i < 3; i++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) renderer.compute(pass as never);
          }),
        );
    return {
      cases,
      repeat,
      timings,
      samples: samples.length,
      bytes: outputAttribute.array.byteLength,
      pass: repeat && cases.every((c) => c.pass),
    };
  } finally {
    pass.dispose();
  }
}
