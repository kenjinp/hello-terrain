import { Fn, float, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import {
  membraneFaceFlux,
  membraneFlowMap,
  membraneMappedPosition,
} from "../behaviours/membraneMotion";

/** Independent RK4 surface trajectory/continuity integration, Gaussian edge
 * quadrature and the Jacobian of the represented map. All CPU calculations
 * are observers of prescribed inputs, never production motion or scheduling. */
export async function checkMembraneMotion(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0),
    cross = (a: number[], b: number[]) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));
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
  type Sample = {
    name: string;
    position: number[];
    rotation: number[];
    rate: number[][];
    years: number;
    before: number[];
    after: number[];
    valid: boolean;
    weak?: boolean;
  };
  const samples: Sample[] = [];
  for (let k = 0; k < 72; k++) {
    const position = unit([
        Math.sin(0.7 + k * 1.9),
        Math.cos(0.3 + k * 1.2),
        Math.sin(0.5 + k * 0.9),
      ]),
      middle = unit([Math.cos(k * 0.6), Math.sin(k * 0.6), 0.4]),
      tangent = unit(cross(middle, [0.1, 0.3, 1])),
      angle = 0.01 + (2.7 * (k % 12)) / 11;
    const rotation =
      k < 12
        ? [0.03, -0.05, 0.07]
        : k < 24
          ? [0, 0, 0]
          : [0.03 * Math.sin(k), 0.02 * Math.cos(k * 0.7), 0.04];
    const diagonal =
        k < 12 ? [0, 0, 0] : [0.12 * Math.cos(k), -0.06 * Math.cos(k), -0.06 * Math.cos(k)],
      off = k < 24 ? [0, 0, 0] : [0.04 * Math.sin(k * 1.3), 0.07 * Math.cos(k), 0.02 * Math.sin(k)];
    const rate = [
        [diagonal[0], off[0], off[1]],
        [off[0], diagonal[1], off[2]],
        [off[1], off[2], diagonal[2]],
      ],
      norm = Math.sqrt(2 * dot(rotation, rotation) + rate.reduce((s, row) => s + dot(row, row), 0));
    samples.push({
      name: k < 12 ? "rigid" : k < 24 ? "diagonal" : "coupled",
      position,
      rotation,
      rate,
      years: ((k % 2 ? -1 : 1) * (0.02 + (0.22 * (k % 7)) / 6)) / norm,
      before: middle.map((v, i) => v * Math.cos(angle / 2) - tangent[i] * Math.sin(angle / 2)),
      after: middle.map((v, i) => v * Math.cos(angle / 2) + tangent[i] * Math.sin(angle / 2)),
      valid: true,
    });
  }
  const base = samples[31];
  samples.push({ ...base, name: "zero time", years: 0 });
  samples.push({
    ...base,
    name: "isotropic null",
    rotation: [0, 0, 0],
    rate: [
      [4, 0, 0],
      [0, 4, 0],
      [0, 0, 4],
    ],
    years: 1,
  });
  for (const angle of [1e-4, 0.001, 0.01, 0.1, 1, 2.8])
    samples.push({
      ...base,
      name: "weak normal flux",
      weak: true,
      rotation: [0, 1, 0],
      rate: [
        [0, 0, 1 + 2 ** -20],
        [0, 0, 0],
        [1 + 2 ** -20, 0, 0],
      ],
      years: 0.01,
      before: [Math.cos(angle / 2), -Math.sin(angle / 2), 0],
      after: [Math.cos(angle / 2), Math.sin(angle / 2), 0],
    });
  for (const scale of [1e-6, 1e-3, 1e3, 1e6])
    samples.push({
      ...base,
      name: "unit scaling",
      rotation: base.rotation.map((v) => v * scale),
      rate: base.rate.map((row) => row.map((v) => v * scale)),
      years: base.years / scale,
    });
  samples.push({ ...base, name: "oversized step", years: 100, valid: false });
  samples.push({ ...base, name: "nonfinite interval", years: Infinity, valid: false });
  samples.push({ ...base, name: "nonfinite rate", rotation: [NaN, 0, 0], valid: false });
  samples.push({
    ...base,
    name: "nonfinite strain",
    rate: [
      [0, 0, 0],
      [0, Infinity, 0],
      [0, 0, 0],
    ],
    valid: false,
  });
  const data = new Float32Array(samples.length * 28);
  for (const [k, sample] of samples.entries()) {
    const offset = k * 28;
    data.set([...sample.position, sample.years], offset);
    data.set(sample.rotation, offset + 4);
    for (let row = 0; row < 3; row++) data.set(sample.rate[row], offset + 8 + row * 4);
    data.set(sample.before, offset + 20);
    data.set(sample.after, offset + 24);
  }
  const inputAttribute = new StorageBufferAttribute(data, 4),
    input = storage(inputAttribute, "vec4", samples.length * 7).toReadOnly(),
    outputAttribute = new StorageBufferAttribute(new Float32Array(samples.length * 24), 4),
    output = storage(outputAttribute, "vec4", samples.length * 6);
  const pass = Fn(() => {
    const index = uint(instanceIndex),
      base = index.mul(7),
      out = index.mul(6),
      at = input.element(base),
      rotation = input.element(base.add(1)).xyz,
      rate: [Node, Node, Node] = [
        input.element(base.add(2)).xyz,
        input.element(base.add(3)).xyz,
        input.element(base.add(4)).xyz,
      ],
      before = input.element(base.add(5)).xyz,
      after = input.element(base.add(6)).xyz;
    const map = membraneFlowMap(rotation, rate, at.w),
      moved = membraneMappedPosition(at.xyz, map),
      flux = membraneFaceFlux(before, after, rotation, rate),
      reversed = membraneFaceFlux(after, before, rotation, rate);
    output.element(out).assign(vec4(moved.direction, moved.areaScale));
    output.element(out.add(1)).assign(vec4(flux, reversed));
    for (let k = 0; k < 3; k++)
      output
        .element(out.add(2 + k))
        .assign(
          vec4(map.rows[k], k === 0 ? float(map.valid) : k === 1 ? map.determinant : float(0)),
        );
    const half = membraneFlowMap(rotation, rate, at.w.mul(0.5)),
      first = membraneMappedPosition(at.xyz, half),
      second = membraneMappedPosition(first.direction, half);
    output
      .element(out.add(5))
      .assign(vec4(second.direction, first.areaScale.mul(second.areaScale)));
  })()
    .compute(samples.length)
    .setName("plateSimMembraneMotionCheck");
  const reference = (position: number[], rotation: number[], e: number[][], years: number) => {
    const derivative = (state: number[]) => {
      const r = state.slice(0, 3),
        er = e.map((row) => dot(row, r)),
        radial = dot(r, er),
        spin = cross(rotation, r);
      return [...r.map((v, k) => spin[k] + er[k] - v * radial), -3 * radial];
    };
    let state = [...unit(position), 0];
    const dt = years / 256;
    for (let k = 0; k < 256; k++) {
      const a = derivative(state),
        b = derivative(state.map((v, i) => v + (dt * a[i]) / 2)),
        c = derivative(state.map((v, i) => v + (dt * b[i]) / 2)),
        d = derivative(state.map((v, i) => v + dt * c[i]));
      state = state.map((v, i) => v + (dt * (a[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6);
    }
    return { direction: state.slice(0, 3), area: Math.exp(state[3]) };
  };
  const edgeQuadrature = gauss(24),
    sphereQuadrature = gauss(16);
  try {
    renderer.compute(pass as never);
    const first = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    renderer.compute(pass as never);
    const again = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    const cases = samples.map((sample, k) => {
      const out = k * 24,
        source = k * 28,
        valid = first[out + 11] === 1;
      if (!sample.valid) return { name: sample.name, pass: !valid, valid };
      const position = Array.from(data.slice(source, source + 3)),
        rotation = Array.from(data.slice(source + 4, source + 7)),
        rate = Array.from({ length: 3 }, (_, row) =>
          Array.from(data.slice(source + 8 + row * 4, source + 11 + row * 4)),
        ),
        years = data[source + 3];
      const mean = (rate[0][0] + rate[1][1] + rate[2][2]) / 3;
      for (let row = 0; row < 3; row++) rate[row][row] -= mean;
      const wanted = reference(position, rotation, rate, years),
        direction = Array.from(first.slice(out, out + 3)),
        area = first[out + 3],
        trajectoryError = Math.hypot(...direction.map((v, i) => v - wanted.direction[i])),
        areaError = Math.abs(area / wanted.area - 1);
      const before = Array.from(data.slice(source + 20, source + 23)),
        after = Array.from(data.slice(source + 24, source + 27)),
        middle = unit(before.map((v, i) => v + after[i])),
        normal = unit(cross(before, after)),
        tangent = unit(cross(normal, middle)),
        angle = 2 * Math.asin(Math.hypot(...after.map((v, i) => v - before[i])) / 2);
      let wantedFlux = 0;
      for (const point of edgeQuadrature) {
        const s = (point.x * angle) / 2,
          r = middle.map((v, i) => v * Math.cos(s) + tangent[i] * Math.sin(s)),
          er = rate.map((row) => dot(row, r)),
          spin = cross(rotation, r),
          radial = dot(r, er),
          velocity = r.map((v, i) => spin[i] + er[i] - v * radial);
        wantedFlux -= (dot(velocity, normal) * point.weight * angle) / 2;
      }
      const actualFlux = first[out + 4] + first[out + 5],
        scale = Math.max(1, angle) * (Math.hypot(...rotation) + Math.hypot(...rate.flat())),
        fluxError = Math.abs(actualFlux - wantedFlux) / Math.max(scale, 1e-30),
        weakExpected = sample.weak ? -2 * after[1] * 2 ** -20 : 0,
        weakError = sample.weak ? Math.abs(actualFlux / weakExpected - 1) : 0;
      const rows = Array.from({ length: 3 }, (_, row) =>
          Array.from(first.slice(out + 8 + row * 4, out + 11 + row * 4)),
        ),
        determinant = first[out + 15],
        apply = (r: number[]) => rows.map((row) => dot(row, r));
      let areaSum = 0;
      for (const point of sphereQuadrature)
        for (let azimuth = 0; azimuth < 32; azimuth++) {
          const phi = (2 * Math.PI * (azimuth + 0.37)) / 32,
            sine = Math.sqrt(1 - point.x * point.x),
            r = [sine * Math.cos(phi), sine * Math.sin(phi), point.x];
          areaSum += ((determinant / Math.hypot(...apply(r)) ** 3) * point.weight) / 64;
        }
      const splitError = Math.hypot(...direction.map((v, i) => v - first[out + 20 + i])),
        splitAreaError = Math.abs(first[out + 23] / area - 1),
        reversal = first[out + 4] === -first[out + 6] && first[out + 5] === -first[out + 7],
        repeated = new Uint32Array(first.buffer, out * 4, 24).every(
          (v, i) => v === new Uint32Array(again.buffer)[out + i],
        );
      return {
        name: sample.name,
        valid,
        trajectoryError,
        areaError,
        fluxError,
        weakError,
        actualFlux,
        wantedFlux,
        weakExpected,
        areaIntegralError: Math.abs(areaSum - 1),
        splitError,
        splitAreaError,
        reversal,
        repeated,
        pass:
          valid &&
          trajectoryError < 1e-6 &&
          areaError < 2e-6 &&
          fluxError < 1e-6 &&
          weakError < 2e-6 &&
          Math.abs(areaSum - 1) < 1e-6 &&
          splitError < 1e-6 &&
          splitAreaError < 2e-6 &&
          reversal &&
          repeated &&
          area > 0 &&
          Math.abs(Math.hypot(...direction) - 1) < 1e-6,
      };
    });
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) renderer.compute(pass as never);
          }),
        );
    return {
      cases,
      timings,
      samples: samples.length,
      bytes: inputAttribute.array.byteLength + outputAttribute.array.byteLength,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pass.dispose();
  }
}
