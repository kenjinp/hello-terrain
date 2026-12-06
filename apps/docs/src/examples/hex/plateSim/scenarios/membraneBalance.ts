import { Fn, If, instanceIndex, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createMembraneBalance } from "../systems/membraneBalance";

/** Manufactured solutions of coupled resistance systems, plus finite-cap
 * soft modes and failure/publication lifecycle checks. The matrix reference
 * is double arithmetic independent of the GPU factorization and CG. */
export async function checkMembraneBalance(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  type Fixture = {
    name: string;
    plates: number;
    matrix: number[][];
    solution?: number[];
    rhs?: number[];
    error?: number;
    relativeTolerance?: number;
  };
  const zero = (n: number) => Array.from({ length: n }, () => Array<number>(n).fill(0));
  const multiply = (a: number[][], x: number[]) =>
    a.map((row) => row.reduce((s, v, i) => s + v * x[i], 0));
  const known = (n: number) => Array.from({ length: n }, (_, i) => 0.03 * Math.sin(i * 1.7 + 0.2));
  const fixtures: Fixture[] = [];
  const sphere = (plates: number, contrast = false) => {
    const a = zero(plates * 8);
    for (let p = 0; p < plates; p++)
      for (let mode = 0; mode < 8; mode++)
        a[p * 8 + mode][p * 8 + mode] =
          (mode < 3 ? 2 / 3 : 1 / 5 + (0.02 * 11) / 5) * (contrast ? 10 ** (4 * p - 4) : 1);
    return a;
  };
  // Manufactured positive rank-one couplings exercise the algebraic form of
  // inter-plate dissipation. These arbitrary modal directions are not a
  // physical spherical-edge integration; that assembly needs separate checks.
  const contact = (
    a: number[][],
    first: number,
    second: number,
    strength: number,
    phase: number,
  ) => {
    const indices = Array.from({ length: 16 }, (_, i) =>
      i < 8 ? first * 8 + i : second * 8 + i - 8,
    );
    const directions = indices.map(
      (_, i) => (i < 8 ? 1 : -1) * Math.sin(((i % 8) + 1) * 0.61 + phase),
    );
    for (let i = 0; i < 16; i++)
      for (let j = i; j < 16; j++) {
        const value = a[indices[i]][indices[j]] + strength * directions[i] * directions[j];
        a[indices[i]][indices[j]] = a[indices[j]][indices[i]] = value;
      }
  };
  fixtures.push({
    name: "full-sphere diagonal analytic solution",
    plates: 1,
    matrix: sphere(1),
    solution: known(8),
  });
  for (const level of [8, 9])
    for (const viscosity of [1e19, 1e21]) {
      // Independent analytic north-pole cap matrix, including the very small
      // rotation/deformation Schur complement. No production cap helper is used.
      const q = 2 / (4 * 4 ** level + 2),
        a = 1 - q / 2 + (q * q) / 6,
        b = 1 - 1.5 * q + 0.5 * q * q,
        remainder = (q * q * (25 - 40 * q + 26 * q * q - 8 * q ** 3 + q ** 4)) / (15 * a),
        ct = (b * b) / a + remainder,
        cs = q * (2.25 - 3.75 * q + 2.25 * q * q - 0.45 * q ** 3),
        cg = q * (0.5 - 0.5 * q + 0.25 * q * q - 0.05 * q ** 3),
        mt = q * (29 - 47 * q + 28 * q * q - 5.6 * q ** 3),
        ms = 13.5 - 40.5 * q + 55.5 * q * q - 31.5 * q ** 3 + 6.3 * q ** 4,
        mg = 1 - q + 5 * q * q - 3.5 * q ** 3 + 0.7 * q ** 4,
        ratio = (2 * viscosity * 100e3) / ((1e20 / 200e3) * 6371e3 ** 2);
      const diagonal = [
        a,
        a,
        q * (1 - q / 3),
        cg + ratio * mg,
        ((cs + ratio * ms) * 2) / 3,
        cg + ratio * mg,
        (ct + ratio * mt) / 2,
        (ct + ratio * mt) / 2,
      ];
      const matrix = zero(8);
      diagonal.forEach((v, i) => (matrix[i][i] = v));
      matrix[1][6] = matrix[6][1] = b / Math.sqrt(2);
      matrix[0][7] = matrix[7][0] = -b / Math.sqrt(2);
      const solution = [
        b / a / Math.sqrt(2),
        -b / a / Math.sqrt(2),
        0.1,
        0.002,
        0.001,
        -0.001,
        1,
        1,
      ];
      fixtures.push({
        name: `L${level} one-cell coupled weak modes eta=${viscosity}`,
        plates: 1,
        matrix,
        solution,
        relativeTolerance: 2e-4,
      });
    }
  for (const strength of [5, 1000, 1e6]) {
    const matrix = sphere(2);
    for (let k = 0; k < 3; k++) contact(matrix, 0, 1, strength, k * 1.3);
    fixtures.push({
      name: `coupled plates contact resistance ${strength}`,
      plates: 2,
      matrix,
      solution: known(16),
    });
  }
  const contrasted = sphere(3, true);
  contact(contrasted, 0, 1, 0.1, 0.4);
  contact(contrasted, 1, 2, 10, 1.2);
  fixtures.push({
    name: "three plates with eight-decade basal contrast",
    plates: 3,
    matrix: contrasted,
    solution: known(24),
  });
  const original = fixtures[5];
  for (const scale of [1e-10, 1e10])
    fixtures.push({
      name: `equation unit scaling ${scale}`,
      plates: original.plates,
      matrix: original.matrix.map((row) => row.map((v) => v * scale)),
      solution: original.solution,
    });
  const large = sphere(48);
  for (let p = 0; p < 48; p++) {
    contact(large, p, (p + 1) % 48, 10, p * 0.1);
    contact(large, p, (p + 7) % 48, 2, p * 0.2);
  }
  fixtures.push({
    name: "48 plates and 384 coupled modes",
    plates: 48,
    matrix: large,
    solution: known(384),
  });
  fixtures.push({ name: "zero load", plates: 1, matrix: sphere(1), solution: Array(8).fill(0) });
  fixtures.push({
    name: "singular block fails before publication",
    plates: 1,
    matrix: zero(8),
    rhs: known(8),
    error: 1,
  });
  const negative = sphere(1);
  negative[7][7] = -1;
  fixtures.push({
    name: "negative block pivot",
    plates: 1,
    matrix: negative,
    rhs: known(8),
    error: 1,
  });
  const asymmetric = sphere(1);
  asymmetric[0][1] = 0.2;
  fixtures.push({
    name: "nonsymmetric matrix",
    plates: 1,
    matrix: asymmetric,
    rhs: known(8),
    error: 1,
  });
  const invalid = known(8);
  invalid[3] = NaN;
  fixtures.push({ name: "nonfinite load", plates: 1, matrix: sphere(1), rhs: invalid, error: 1 });
  fixtures.push({
    name: "nonzero load below squared-norm range fails",
    plates: 1,
    matrix: sphere(1),
    rhs: Array(8).fill(1e-25),
    error: 1,
  });
  const indefinite = sphere(2);
  indefinite[0][8] = indefinite[8][0] = 2;
  const negativeDrive = Array<number>(16).fill(0);
  negativeDrive[0] = 1;
  negativeDrive[8] = -1;
  fixtures.push({
    name: "global negative curvature with valid diagonal blocks",
    plates: 2,
    matrix: indefinite,
    rhs: negativeDrive,
    error: 2,
  });
  const cases = [];
  const systems = new Map<number, ReturnType<typeof createFixture>>();
  function createFixture(plates: number) {
    const n = plates * 8;
    const inputAttribute = new StorageBufferAttribute(new Float32Array((n * n + n) * 2), 2);
    const input = storage(inputAttribute, "vec2", n * n + n).toReadOnly();
    const outputAttribute = new StorageBufferAttribute(new Float32Array(n * 2), 2);
    const output = storage(outputAttribute, "vec2", n);
    const solver = createMembraneBalance({
      plateCount: plates,
      matrix: (row, col) => input.element(row.mul(n).add(col)),
      drive: (row) => input.element(row.add(n * n)),
    });
    const publish = Fn(() => {
      If(solver.complete, () => {
        const row = uint(instanceIndex);
        output.element(row).assign(solver.amplitude(row));
      });
    })()
      .compute(n)
      .setName("plateSimMembranePublishCheck");
    return { n, inputAttribute, outputAttribute, solver, publish };
  }
  try {
    for (const fixture of fixtures) {
      let system = systems.get(fixture.plates);
      if (!system) {
        system = createFixture(fixture.plates);
        systems.set(fixture.plates, system);
      }
      const { n, solver, inputAttribute, outputAttribute, publish } = system;
      const rhs = fixture.rhs ?? multiply(fixture.matrix, fixture.solution!);
      const values = [...fixture.matrix.flat(), ...rhs];
      const source = inputAttribute.array as Float32Array;
      for (let i = 0; i < values.length; i++) {
        source[i * 2] = Math.fround(values[i]);
        source[i * 2 + 1] = Math.fround(values[i] - source[i * 2]);
      }
      inputAttribute.needsUpdate = true;
      const resetOutput = () => {
        outputAttribute.array.fill(-987);
        outputAttribute.needsUpdate = true;
      };
      resetOutput();
      solver.initialize(renderer);
      renderer.compute(publish as never);
      const initial = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
      const initialControl = new Float32Array(
        await renderer.getArrayBufferAsync(solver.controlAttribute),
      );
      const initialGated =
        initialControl[0] === 3 ? initial.every((v) => v === 0) : initial.every((v) => v === -987);
      // Fixed count intentionally includes idle ticks after convergence; only
      // the diagnostic observer reads state. No readback drives the solver.
      solver.step(renderer, 256);
      renderer.compute(publish as never);
      const control = new Float32Array(await renderer.getArrayBufferAsync(solver.controlAttribute));
      const output = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
      const x = Array.from({ length: n }, (_, i) => output[i * 2] + output[i * 2 + 1]);
      const applied = multiply(fixture.matrix, x);
      const residual = Math.hypot(...applied.map((v, i) => v - rhs[i])) / (Math.hypot(...rhs) || 1);
      const solutionError = fixture.solution
        ? Math.hypot(...x.map((v, i) => v - fixture.solution![i])) /
          (Math.hypot(...fixture.solution) || 1)
        : undefined;
      resetOutput();
      solver.initialize(renderer);
      solver.step(renderer, 256);
      renderer.compute(publish as never);
      const repeated = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
      const repeatedControl = new Float32Array(
        await renderer.getArrayBufferAsync(solver.controlAttribute),
      );
      const repeat =
        output.every((v, i) => Object.is(v, repeated[i])) &&
        control.every((v, i) => Object.is(v, repeatedControl[i]));
      const pass =
        initialGated &&
        repeat &&
        (fixture.error
          ? control[0] === 4 && control[10] === fixture.error && output.every((v) => v === -987)
          : control[0] === 3 &&
            control[11] <= 1e-6 &&
            residual <= 1.01e-6 &&
            solutionError! < (fixture.relativeTolerance ?? 2e-5));
      cases.push({
        name: fixture.name,
        plateCount: fixture.plates,
        initialGated,
        phase: control[0],
        iterations: control[1],
        error: control[10],
        reportedResidual: control[11],
        correctionResidual: control[12],
        residual,
        solutionError,
        repeat,
        bytes: solver.bytes,
        inputBytes: inputAttribute.array.byteLength,
        pass,
      });
    }
    const timings = [];
    let timedComplete = true;
    if (timed) {
      const { solver } = systems.get(48)!;
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let repeat = 0; repeat < 2; repeat++) {
              solver.initialize(renderer);
              solver.step(renderer, 128);
            }
          }),
        );
      const state = new Float32Array(await renderer.getArrayBufferAsync(solver.controlAttribute));
      timedComplete = state[0] === 3 && state[11] <= 1e-6 && state[12] <= 1e-6;
    }
    return {
      cases,
      timings,
      timingPlateCount: 48,
      timingSolves: 2,
      ticksPerTimedSolve: 128,
      timedComplete,
      pass: timedComplete && cases.every((c) => c.pass),
    };
  } finally {
    for (const { solver, publish } of systems.values()) {
      solver.dispose();
      publish.dispose();
    }
  }
}
