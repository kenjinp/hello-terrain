import { hexCellCount } from "@hello-terrain/hex";
import { Fn, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { membraneCapProducts, membraneCapWeights } from "../behaviours/membraneCap";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { mulberry32 } from "../random";

/** Independent integration of point velocities and covariant strains on each
 * cap. Five Gauss-Legendre rings and sixteen azimuths integrate the polynomial
 * products exactly in double precision, without the derived cap coefficients. */
export async function checkMembraneCap(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  type Mode = { rotation: number[]; rate: number[][] };
  type Row = { normal: number[]; a: Mode; b: Mode; weak: boolean };
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, k) => sum + v * b[k], 0);
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));
  const points = [
    -0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664,
  ];
  const gauss = [
    0.2369268850561891, 0.4786286704993665, 0.5688888888888889, 0.4786286704993665,
    0.2369268850561891,
  ];
  const field = (r: number[], mode: Mode) => {
    const trace = (mode.rate[0][0] + mode.rate[1][1] + mode.rate[2][2]) / 3;
    const e = mode.rate.map((row, i) => row.map((v, j) => v - (i === j ? trace : 0)));
    const er = e.map((row) => dot(row, r)),
      radial = dot(r, er),
      spin = cross(mode.rotation, r);
    const velocity = er.map((v, k) => spin[k] + v - r[k] * radial);
    const strain = e.map((row, i) =>
      row.map(
        (v, j) =>
          v - r[i] * er[j] - er[i] * r[j] + 2 * radial * r[i] * r[j] - (i === j ? radial : 0),
      ),
    );
    return { velocity, strain, divergence: strain[0][0] + strain[1][1] + strain[2][2] };
  };
  const pointProducts = (r: number[], a: Mode, b: Mode) => {
    const x = field(r, a),
      y = field(r, b);
    return [
      dot(x.velocity, y.velocity),
      x.strain.reduce((s, row, k) => s + dot(row, y.strain[k]), 0) + x.divergence * y.divergence,
    ];
  };
  const integrate = (solidAngle: number, row: Row) => {
    const n = unit(row.normal),
      u = unit(cross(n, Math.abs(n[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0])),
      v = cross(n, u);
    const q = solidAngle / (2 * Math.PI),
      sum = [0, 0, 0, 0, 0, 0];
    for (let g = 0; g < 5; g++) {
      const mu = 1 - (q * (points[g] + 1)) / 2,
        sine = Math.sqrt(Math.max(0, (1 - mu) * (1 + mu)));
      for (let k = 0; k < 16; k++) {
        const angle = (2 * Math.PI * (k + 0.37)) / 16;
        const r = n.map(
          (x, j) => mu * x + sine * (u[j] * Math.cos(angle) + v[j] * Math.sin(angle)),
        );
        const values = [
          ...pointProducts(r, row.a, row.b),
          ...pointProducts(r, row.a, row.a),
          ...pointProducts(r, row.b, row.b),
        ];
        for (let j = 0; j < 6; j++) sum[j] += (values[j] * gauss[g]) / 32;
      }
    }
    return sum;
  };
  const angles = [
    0,
    (4 * Math.PI) / hexCellCount(9),
    (4 * Math.PI) / hexCellCount(8),
    (4 * Math.PI) / hexCellCount(3),
    0.02,
    0.2,
    2 * Math.PI,
    4 * Math.PI,
  ];
  const random = mulberry32(41),
    number = () => 2 * random() - 1;
  const mode = (): Mode => {
    const coefficients = Array.from({ length: 5 }, number);
    return {
      rotation: [number(), number(), number()],
      rate: [0, 1, 2].map((i) =>
        [0, 1, 2].map((j) =>
          coefficients.reduce((sum, v, k) => sum + v * sphericalMembraneBasis(k)[i][j], 0),
        ),
      ),
    };
  };
  const groups = angles.map((solidAngle) => {
    const rows: Row[] = Array.from({ length: 24 }, (_, k) => {
      const a = mode();
      return {
        normal: unit([number(), number(), number()]),
        a,
        b: k % 2 ? a : mode(),
        weak: false,
      };
    });
    const weak: Mode = {
      rotation: [0, -membraneCapWeights(solidAngle).rotationDeformation, 0],
      rate: [
        [0, 0, 1],
        [0, 0, 0],
        [1, 0, 0],
      ],
    };
    rows.push({ normal: [0, 0, 1], a: weak, b: weak, weak: true });
    return { solidAngle, rows };
  });
  const count = groups.reduce((s, g) => s + g.rows.length, 0),
    input = new Float32Array(count * 36);
  let offset = 0;
  for (const group of groups)
    for (const row of group.rows) {
      const values = [row.normal, row.a.rotation, ...row.a.rate, row.b.rotation, ...row.b.rate];
      for (let k = 0; k < 9; k++) input.set(values[k], offset * 36 + k * 4);
      // The CPU reference sees the exact input values uploaded to the GPU.
      const read = (k: number) =>
        Array.from(input.subarray(offset * 36 + k * 4, offset * 36 + k * 4 + 3));
      row.normal = read(0);
      row.a = { rotation: read(1), rate: [read(2), read(3), read(4)] };
      row.b = { rotation: read(5), rate: [read(6), read(7), read(8)] };
      offset++;
    }
  const inputAttribute = new StorageBufferAttribute(input, 4),
    source = storage(inputAttribute, "vec4", count * 9).toReadOnly();
  const outputAttribute = new StorageBufferAttribute(new Float32Array(count * 4), 4),
    output = storage(outputAttribute, "vec4", count);
  offset = 0;
  const passes = groups.map((group) => {
    const start = offset;
    offset += group.rows.length;
    return Fn(() => {
      const slot = uint(instanceIndex).add(start),
        at = slot.mul(9),
        normal = source.element(at).xyz;
      const get = (k: number) => source.element(at.add(k)).xyz;
      const rows = (start: number): [Node, Node, Node] => [
        get(start),
        get(start + 1),
        get(start + 2),
      ];
      const a = { rotation: get(1), rate: rows(2) },
        b = { rotation: get(5), rate: rows(6) },
        weights = membraneCapWeights(group.solidAngle);
      const product = membraneCapProducts(normal, a, b, weights),
        self = membraneCapProducts(normal, a, a, weights);
      output.element(slot).assign(vec4(product.basal, product.membrane, self.basal, self.membrane));
    })()
      .compute(group.rows.length)
      .setName(`plateSimMembraneCapCheck${start}`);
  });
  try {
    renderer.compute(passes as never);
    const actual = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    let basalError = 0,
      membraneError = 0,
      minimumSelf = Infinity,
      fullSphereError = 0;
    const weakModes = [];
    offset = 0;
    for (const group of groups)
      for (const row of group.rows) {
        const reference = integrate(group.solidAngle, row),
          got = actual.subarray(offset * 4, offset * 4 + 4);
        if (!row.weak) {
          basalError = Math.max(
            basalError,
            Math.abs(got[0] - reference[0]) /
              Math.max(Math.sqrt(reference[2] * reference[4]), 1e-10),
          );
          membraneError = Math.max(
            membraneError,
            Math.abs(got[1] - reference[1]) /
              Math.max(Math.sqrt(reference[3] * reference[5]), 1e-10),
          );
        } else {
          const weights = membraneCapWeights(group.solidAngle);
          const relativeError = group.solidAngle
            ? Math.abs(got[0] / Math.max(reference[0], 1e-30) - 1)
            : Math.abs(got[0]);
          weakModes.push({
            solidAngle: group.solidAngle,
            basal: got[0],
            expected: reference[0],
            relativeError,
            coefficientError:
              Math.abs(got[0] - weights.deformationTangent) /
              Math.max(weights.deformationTangent, 1e-30),
            pass:
              relativeError < 2e-6 &&
              Math.abs(got[1] - reference[1]) / Math.max(reference[1], 1e-30) < 2e-6 &&
              (group.solidAngle === 0 ? got[0] === 0 : got[0] > 0),
          });
        }
        minimumSelf = Math.min(minimumSelf, got[2], got[3]);
        if (group.solidAngle === 4 * Math.PI) {
          const trace = row.a.rate.reduce((s, r, i) => s + dot(r, row.b.rate[i]), 0);
          const expected = [
            (2 / 3) * dot(row.a.rotation, row.b.rotation) + trace / 5,
            (11 / 5) * trace,
          ];
          fullSphereError = Math.max(
            fullSphereError,
            ...expected.map((v, k) => Math.abs(reference[k] - v)),
          );
        }
        offset++;
      }
    renderer.compute(passes as never);
    const repeat = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    const same = actual.every((v, k) => v === repeat[k]);
    let negativeWeight = 0;
    for (let i = 0; i <= 2000; i++) {
      const weights = membraneCapWeights((4 * Math.PI * i) / 2000);
      for (const [key, value] of Object.entries(weights))
        if (key !== "rotationDeformation" && value < 0) negativeWeight++;
    }
    const timings = [];
    if (timed)
      for (let i = 0; i < 3; i++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) renderer.compute(passes as never);
          }),
        );
    return {
      samples: count,
      basalError,
      membraneError,
      minimumSelf,
      fullSphereError,
      negativeWeight,
      weakModes,
      same,
      repetitions: 128,
      timings,
      pass:
        basalError < 2e-5 &&
        membraneError < 2e-5 &&
        minimumSelf >= 0 &&
        fullSphereError < 1e-12 &&
        negativeWeight === 0 &&
        same &&
        weakModes.every((x) => x.pass),
    };
  } finally {
    for (const pass of passes) pass.dispose();
  }
}
