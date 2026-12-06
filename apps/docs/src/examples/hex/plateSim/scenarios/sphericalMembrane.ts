import { Fn, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import {
  sphericalMembraneBasis,
  sphericalMembraneKinematics,
} from "../behaviours/sphericalMembrane";

/** Curved velocity-gradient reference from geodesic finite differences, plus
 * independent spherical quadrature identities for the reduced deformation
 * modes. These test kinematics, not a force solution or a fracture criterion. */
export async function checkSphericalMembrane(
  renderer: WebGPURenderer,
  time?: (run: () => void) => Promise<unknown>,
) {
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: number[]) => a.map((x) => x / Math.hypot(...a));
  const mv = (a: number[][], b: number[]) => a.map((row) => dot(row, b));
  const add = (a: number[], b: number[]) => a.map((x, k) => x + b[k]);
  type Sample = {
    r: number[];
    omega: number[];
    rate: number[][];
    weight?: number;
    mode?: number;
    rotatedFrom?: number;
  };
  const samples: Sample[] = [];
  for (let i = 0; i < 257; i++) {
    const r =
      i < 6
        ? [+(i % 3 === 0), +(i % 3 === 1), +(i % 3 === 2)].map((v) => v * (i < 3 ? 1 : -1))
        : unit([Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.7 + 1)]);
    const rate = Array.from({ length: 3 }, () => [0, 0, 0]);
    if (i % 11 !== 0)
      for (let mode = 0; mode < 5; mode++) {
        const basis = sphericalMembraneBasis(mode),
          amplitude = 0.02 * Math.sin(i + mode * 0.73);
        for (let k = 0; k < 3; k++)
          for (let j = 0; j < 3; j++) rate[k][j] += amplitude * basis[k][j];
      }
    // Include an isotropic null mode without changing the velocity field.
    if (i % 7 === 0) for (let k = 0; k < 3; k++) rate[k][k] += 0.25;
    samples.push({ r, omega: [0.03 * Math.cos(i), -0.01 * Math.sin(i), 0.02], rate });
  }
  const axis = unit([1, 2, 3]),
    angle = 0.85;
  const rotate = (v: number[]) =>
    v.map(
      (x, k) =>
        x * Math.cos(angle) +
        cross(axis, v)[k] * Math.sin(angle) +
        axis[k] * dot(axis, v) * (1 - Math.cos(angle)),
    );
  const rotation = [rotate([1, 0, 0]), rotate([0, 1, 0]), rotate([0, 0, 1])]; // columns
  const rotateMatrix = (matrix: number[][]) =>
    Array.from({ length: 3 }, (_, i) =>
      Array.from({ length: 3 }, (_, j) =>
        matrix.reduce(
          (sum, row, k) =>
            sum + row.reduce((s, v, l) => s + rotation[k][i] * v * rotation[l][j], 0),
          0,
        ),
      ),
    );
  for (let i = 0; i < 16; i++)
    samples.push({
      r: rotate(samples[i].r),
      omega: rotate(samples[i].omega),
      rate: rotateMatrix(samples[i].rate),
      rotatedFrom: i,
    });
  const quadratureStart = samples.length;
  // Gauss-Legendre in z and a uniform azimuth rule integrate these degree-four
  // spherical products exactly in double arithmetic, independently of a hex grid.
  const latitudes = [
      -0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526,
    ],
    weights = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];
  for (let latitude = 0; latitude < 4; latitude++)
    for (let longitude = 0; longitude < 16; longitude++) {
      const z = latitudes[latitude],
        phi = ((longitude + 0.37) * Math.PI) / 8;
      const r = [Math.sqrt(1 - z * z) * Math.cos(phi), Math.sqrt(1 - z * z) * Math.sin(phi), z];
      for (let mode = 0; mode < 5; mode++)
        samples.push({
          r,
          omega: [0, 0, 0],
          rate: sphericalMembraneBasis(mode),
          mode,
          weight: weights[latitude] / 32,
        });
    }
  const data = new Float32Array(samples.length * 20);
  for (const [i, sample] of samples.entries()) {
    data.set(
      [
        ...sample.r,
        0,
        ...sample.omega,
        0,
        ...sample.rate[0],
        0,
        ...sample.rate[1],
        0,
        ...sample.rate[2],
        0,
      ],
      i * 20,
    );
  }
  const input = storage(
      new StorageBufferAttribute(data, 4),
      "vec4",
      samples.length * 5,
    ).toReadOnly(),
    attribute = new StorageBufferAttribute(new Float32Array(samples.length * 20), 4),
    output = storage(attribute, "vec4", samples.length * 5);
  const pass = Fn(() => {
    const base = uint(instanceIndex).mul(5);
    const result = sphericalMembraneKinematics(
      input.element(base).xyz,
      input.element(base.add(1)).xyz,
      [
        input.element(base.add(2)).xyz,
        input.element(base.add(3)).xyz,
        input.element(base.add(4)).xyz,
      ],
    );
    output.element(base).assign(vec4(result.angularVelocity, result.divergence));
    for (let k = 0; k < 3; k++) output.element(base.add(k + 1)).assign(vec4(result.strain[k], 0));
    output.element(base.add(4)).assign(vec4(result.verticalStrain, result.dissipation, 0, 0));
  })()
    .compute(samples.length)
    .setName("plateSimSphericalMembraneCheck");
  const read = async () => new Float32Array(await renderer.getArrayBufferAsync(attribute));
  try {
    renderer.compute(pass as never);
    const first = await read();
    renderer.compute(pass as never);
    const repeated = await read();
    const firstWords = new Uint32Array(first.buffer),
      repeatedWords = new Uint32Array(repeated.buffer);
    let velocityError = 0,
      strainError = 0,
      divergenceError = 0,
      powerError = 0,
      tangentError = 0,
      rotationError = 0,
      rigidStrain = 0,
      minimumPower = Infinity;
    const matrixAt = (i: number) =>
      [1, 2, 3].map((row) => Array.from(first.slice(i * 20 + row * 4, i * 20 + row * 4 + 3)));
    for (let i = 0; i < quadratureStart; i++) {
      const b = i * 20,
        r = unit(Array.from(data.slice(b, b + 3))),
        omega = Array.from(data.slice(b + 4, b + 7)),
        rate = [2, 3, 4].map((row) => Array.from(data.slice(b + row * 4, b + row * 4 + 3)));
      const velocity = (at: number[]) => {
        const er = mv(rate, at),
          radial = dot(at, er);
        return add(
          cross(omega, at),
          er.map((x, k) => x - at[k] * radial),
        );
      };
      const least = r.map(Math.abs).indexOf(Math.min(...r.map(Math.abs))),
        u = unit(cross(r, [+(least === 0), +(least === 1), +(least === 2)])),
        v = cross(r, u);
      const h = 1e-5;
      const derivatives = [u, v].map((tangent) => {
        const plus = velocity(r.map((x, k) => x * Math.cos(h) + tangent[k] * Math.sin(h))),
          minus = velocity(r.map((x, k) => x * Math.cos(h) - tangent[k] * Math.sin(h)));
        return plus.map((x, k) => (x - minus[k]) / (2 * h));
      });
      const uu = dot(u, derivatives[0]),
        vv = dot(v, derivatives[1]),
        uv = (dot(u, derivatives[1]) + dot(v, derivatives[0])) / 2;
      const expected = Array.from({ length: 3 }, (_, k) =>
        Array.from(
          { length: 3 },
          (_, j) => uu * u[k] * u[j] + vv * v[k] * v[j] + uv * (u[k] * v[j] + v[k] * u[j]),
        ),
      );
      const divergence = uu + vv,
        power = uu * uu + vv * vv + 2 * uv * uv + divergence * divergence;
      const scale = Math.max(0.01, ...rate.flat().map(Math.abs), ...omega.map(Math.abs));
      velocityError = Math.max(
        velocityError,
        ...velocity(r).map((x, k) => Math.abs(x - first[b + k]) / scale),
      );
      const actual = matrixAt(i);
      strainError = Math.max(
        strainError,
        ...actual.flatMap((row, k) => row.map((x, j) => Math.abs(x - expected[k][j]) / scale)),
      );
      divergenceError = Math.max(
        divergenceError,
        Math.abs(first[b + 3] - divergence) / scale,
        Math.abs(first[b + 16] + divergence) / scale,
      );
      powerError = Math.max(powerError, Math.abs(first[b + 17] - power) / (scale * scale));
      tangentError = Math.max(
        tangentError,
        Math.abs(dot(Array.from(first.slice(b, b + 3)), r)) / scale,
        ...mv(actual, r).map((x) => Math.abs(x) / scale),
      );
      minimumPower = Math.min(minimumPower, first[b + 17]);
      if (i < 257 && i % 11 === 0)
        rigidStrain = Math.max(rigidStrain, ...actual.flat().map(Math.abs));
      const original = samples[i].rotatedFrom;
      if (original !== undefined) {
        const rotatedMatrix = rotateMatrix(matrixAt(original)),
          rotatedVelocity = rotate(Array.from(first.slice(original * 20, original * 20 + 3)));
        rotationError = Math.max(
          rotationError,
          ...actual.flatMap((row, k) =>
            row.map((x, j) => Math.abs(x - rotatedMatrix[k][j]) / scale),
          ),
          ...rotatedVelocity.map((x, k) => Math.abs(x - first[b + k]) / scale),
        );
      }
    }
    const velocityGram = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]),
      strainGram = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
    for (let point = quadratureStart; point < samples.length; point += 5) {
      const weight = samples[point].weight!;
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 5; j++) {
          const a = (point + i) * 20,
            b = (point + j) * 20;
          velocityGram[i][j] +=
            weight * dot(Array.from(first.slice(a, a + 3)), Array.from(first.slice(b, b + 3)));
          strainGram[i][j] +=
            weight *
            (dot(matrixAt(point + i).flat(), matrixAt(point + j).flat()) +
              first[a + 3] * first[b + 3]);
        }
    }
    const velocityGramError = Math.max(
        ...velocityGram.flatMap((row, i) => row.map((v, j) => Math.abs(v - (i === j ? 1 / 5 : 0)))),
      ),
      strainGramError = Math.max(
        ...strainGram.flatMap((row, i) => row.map((v, j) => Math.abs(v - (i === j ? 11 / 5 : 0)))),
      );
    const cases = [
      {
        name: "geodesic finite-difference strain and plane-stress dissipation",
        velocityError,
        strainError,
        divergenceError,
        powerError,
        tangentError,
        pass:
          velocityError < 3e-6 &&
          strainError < 3e-6 &&
          divergenceError < 6e-6 &&
          powerError < 1e-5 &&
          tangentError < 3e-6,
      },
      {
        name: "rigid and isotropic null modes do not strain",
        rigidStrain,
        minimumPower,
        pass: rigidStrain < 1e-7 && minimumPower >= 0,
      },
      {
        name: "rotated coordinates preserve vector and tensor fields",
        rotationError,
        pass: rotationError < 3e-6,
      },
      {
        name: "independent spherical modal Gram integrals",
        velocityGram,
        strainGram,
        velocityGramError,
        strainGramError,
        pass: velocityGramError < 2e-6 && strainGramError < 2e-6,
      },
      {
        name: "repeated evaluation is bit exact",
        pass: firstWords.every((v, i) => v === repeatedWords[i]),
      },
    ];
    const timings: unknown[] = [],
      repetitions = 128;
    if (time) {
      for (let i = 0; i < 64; i++) renderer.compute(pass as never);
      await read();
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await time(() => {
            for (let i = 0; i < repetitions; i++) renderer.compute(pass as never);
          }),
        );
    }
    return {
      cases,
      samples: samples.length,
      repetitions,
      timings,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pass.dispose();
  }
}
