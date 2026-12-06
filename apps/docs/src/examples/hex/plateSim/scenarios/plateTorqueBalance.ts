import { If, Loop, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateTorqueBalance } from "../systems/plateTorqueBalance";

type Fixture = {
  name: string;
  drag: number[];
  drive: number[];
  tensors: number[];
  basal?: number[];
  invalid?: boolean;
};

/** Double-precision dense elimination, independent of the GPU iterative solver. */
function reference(fixture: Fixture) {
  const { drag, drive, tensors } = fixture,
    n = drag.length,
    size = 3 * n;
  const matrix = Array.from({ length: size }, (_, row) =>
    Array.from({ length: size + 1 }, (_, column) => (column === size ? drive[row] : 0)),
  );
  for (let i = 0; i < n; i++)
    for (let axis = 0; axis < 3; axis++) {
      if (fixture.basal)
        for (let k = 0; k < 3; k++)
          matrix[3 * i + axis][3 * i + k] += fixture.basal[i * 9 + axis * 3 + k];
      else matrix[3 * i + axis][3 * i + axis] += drag[i];
      for (let j = 0; j < n; j++)
        for (let k = 0; k < 3; k++) {
          const value = tensors[(i * n + j) * 9 + axis * 3 + k];
          matrix[3 * i + axis][3 * i + k] += value;
          matrix[3 * i + axis][3 * j + k] -= value;
        }
    }
  const original = matrix.map((row) => row.slice());
  for (let k = 0; k < size; k++) {
    let pivot = k;
    for (let i = k + 1; i < size; i++)
      if (Math.abs(matrix[i][k]) > Math.abs(matrix[pivot][k])) pivot = i;
    [matrix[k], matrix[pivot]] = [matrix[pivot], matrix[k]];
    for (let i = k + 1; i < size; i++) {
      const factor = matrix[i][k] / matrix[k][k];
      for (let j = k + 1; j <= size; j++) matrix[i][j] -= factor * matrix[k][j];
    }
  }
  const answer = Array(size).fill(0);
  for (let i = size - 1; i >= 0; i--) {
    let rhs = matrix[i][size];
    for (let j = i + 1; j < size; j++) rhs -= matrix[i][j] * answer[j];
    answer[i] = rhs / matrix[i][i];
  }
  return { answer, matrix: original };
}

function fixtures() {
  const make = (name: string, drag: number[], drive: number[]): Fixture => ({
    name,
    drag,
    drive,
    tensors: Array(drag.length ** 2 * 9).fill(0),
  });
  const link = (fixture: Fixture, i: number, j: number, direction: number[], strength: number) => {
    const norm = Math.hypot(...direction),
      n = fixture.drag.length;
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++) {
        const value = Math.fround((strength * direction[a] * direction[b]) / (norm * norm));
        fixture.tensors[(i * n + j) * 9 + a * 3 + b] += value;
        fixture.tensors[(j * n + i) * 9 + a * 3 + b] += value;
      }
  };
  const isolated = make(
    "independent mantle drag",
    [1, 3, 0.25],
    [1, -2, 3, -6, 3, 1, 0.2, 0.1, -0.3],
  );
  const pair = make("locked pair preserves small relative velocity", [1, 3], [1, -2, 3, -6, 3, 1]);
  for (let a = 0; a < 3; a++)
    link(pair, 0, 1, [Number(a === 0), Number(a === 1), Number(a === 2)], 1e6);
  const anisotropic = make(
    "rank-one sliding contact leaves other directions free",
    [2, 1],
    [1, 2, 3, 2, -1, 0],
  );
  link(anisotropic, 0, 1, [1, 2, -1], 1000);
  const chain = make(
    "heterogeneous connected chain",
    Array.from({ length: 12 }, (_, i) => 0.5 + i / 4),
    Array.from({ length: 36 }, (_, i) => Math.sin(i * 1.7)),
  );
  for (let i = 0; i < 11; i++) {
    link(chain, i, i + 1, [1, 2, -1], 100);
    link(chain, i, i + 1, [0, 1, 2], 10);
  }
  let seed = 58319;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const graph = make(
    "48-plate symmetric dissipative graph",
    Array.from({ length: 48 }, () => 0.5 + 3 * random()),
    Array.from({ length: 144 }, () => random() - 0.5),
  );
  for (let i = 0; i < 48; i++)
    for (let j = i + 1; j < 48; j++)
      if (random() < 0.15)
        link(
          graph,
          i,
          j,
          [random() - 0.5, random() - 0.5, random() - 0.5],
          10 ** (4 * random() - 1),
        );
  const zero = make("zero torque completes without iteration", [1, 2], Array(6).fill(0));
  const invalid = make("ungrounded drag fails before applying motion", [0, 1], [1, 0, 0, 0, 0, 0]);
  link(invalid, 0, 1, [1, 0, 0], 1);
  invalid.invalid = true;
  const shaped = make(
    "shape-dependent basal resistance with coupled plates",
    [1, 1],
    [1, -2, 3, -6, 3, 1],
  );
  shaped.basal = [
    2, 0.3, -0.2, 0.3, 1, 0.4, -0.2, 0.4, 3, 0.1, 0.03, 0.02, 0.03, 0.5, -0.04, 0.02, -0.04, 0.8,
  ];
  link(shaped, 0, 1, [1, 2, -1], 1000);
  const thin = make("small spherical-cap radial resistance", [1], [0.1, -0.2, 0.000003]);
  thin.basal = [1, 0, 0, 0, 1, 0, 0, 0, 0.000003];
  const rotated = make("rotated anisotropic basal matrix", [1], [0.1, -0.2, 0.3]);
  rotated.basal = [0.68, 0.24, 0.16, 0.24, 0.82, -0.12, 0.16, -0.12, 0.92];
  const invalidBasal = [
    [1, 0, 0, 0, 1, 0, 0, 0, 0],
    [1, 2, 0, 2, 1, 0, 0, 0, 1],
    [1, 0.2, 0, 0.1, 1, 0, 0, 0, 1],
    [1, 0, 0, 0, 1, 0, 0, 0, NaN],
  ].map((basal, i) => ({
    ...make(`invalid basal matrix ${i}`, [1], [1, 2, 3]),
    basal,
    invalid: true,
  }));
  return [
    isolated,
    pair,
    anisotropic,
    chain,
    graph,
    zero,
    invalid,
    shaped,
    thin,
    rotated,
    ...invalidBasal,
  ].map((fixture) => ({
    ...fixture,
    drag: fixture.drag.map(Math.fround),
    drive: fixture.drive.map(Math.fround),
    tensors: fixture.tensors.map(Math.fround),
    basal: fixture.basal?.map(Math.fround),
  }));
}

/** Identical builder intended for live force balance; CPU reference is test-only. */
export async function checkPlateTorqueBalance(
  renderer: WebGPURenderer,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases = [];
  for (const fixture of fixtures()) {
    const n = fixture.drag.length,
      input = new Float32Array(n * 4),
      tensor = new Float32Array(n * n * 12);
    for (let i = 0; i < n; i++)
      input.set([...fixture.drive.slice(3 * i, 3 * i + 3), fixture.drag[i]], 4 * i);
    for (let i = 0; i < n * n; i++)
      for (let axis = 0; axis < 3; axis++)
        tensor.set(
          fixture.tensors.slice(i * 9 + axis * 3, i * 9 + axis * 3 + 3),
          i * 12 + axis * 4,
        );
    const inputAttribute = new StorageBufferAttribute(input, 4),
      tensorAttribute = new StorageBufferAttribute(tensor, 4),
      source = storage(inputAttribute, "vec4", n).toReadOnly(),
      contacts = storage(tensorAttribute, "vec4", n * n * 3).toReadOnly();
    const basalData = new Float32Array(n * 12);
    if (fixture.basal)
      for (let p = 0; p < n; p++)
        for (let k = 0; k < 3; k++)
          basalData.set(fixture.basal.slice(p * 9 + k * 3, p * 9 + k * 3 + 3), p * 12 + k * 4);
    const basal = storage(new StorageBufferAttribute(basalData, 4), "vec4", n * 3).toReadOnly();
    const solve = createPlateTorqueBalance({
      count: n,
      drag: (plate) =>
        fixture.basal
          ? [
              basal.element(plate.mul(3)).xyz,
              basal.element(plate.mul(3).add(1)).xyz,
              basal.element(plate.mul(3).add(2)).xyz,
            ]
          : source.element(plate).w,
      drive: (plate) => source.element(plate).xyz,
      links: (plate, visit) => {
        Loop(n, ({ i }) => {
          const other = uint(i),
            base = plate.mul(n).add(other).mul(3);
          If(other.notEqual(plate), () =>
            visit(other, [
              contacts.element(base).xyz,
              contacts.element(base.add(1)).xyz,
              contacts.element(base.add(2)).xyz,
            ]),
          );
        });
      },
    });
    const execute = () => {
      solve.initialize(renderer);
      solve.step(renderer, 512);
    };
    const read = async () => ({
      field: Array.from(new Float32Array(await renderer.getArrayBufferAsync(solve.attribute))),
      control: Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(solve.controlAttribute)),
      ),
    });
    try {
      const started = performance.now();
      execute();
      const result = await read(),
        elapsed = performance.now() - started;
      if (fixture.invalid) {
        cases.push({
          name: fixture.name,
          control: result.control,
          pass: result.control[0] === 4 && result.control[7] === 1,
        });
        continue;
      }
      const expected = reference(fixture);
      const solution = fixture.drive.map((_, i) => {
        const plate = Math.floor(i / 3),
          axis = i % 3;
        return result.field[plate * 24 + axis] + result.field[plate * 24 + 4 + axis];
      });
      const relativeError =
        Math.hypot(...solution.map((v, i) => v - expected.answer[i])) /
        Math.max(Math.hypot(...expected.answer), 1e-30);
      const residual = expected.matrix.map((row, i) =>
        row
          .slice(0, solution.length)
          .reduce((sum, a, j) => sum + a * solution[j], -fixture.drive[i]),
      );
      const relativeResidual =
        Math.hypot(...residual) / Math.max(Math.hypot(...fixture.drive), 1e-30);
      const power = solution.reduce((sum, v, i) => sum + v * fixture.drive[i], 0);
      solve.step(renderer, 16);
      const idle = await read();
      execute();
      const replay = await read();
      const stable = JSON.stringify(result) === JSON.stringify(idle);
      const deterministic = JSON.stringify(result) === JSON.stringify(replay);
      const timing = n === 48 && time ? await time(execute) : undefined;
      cases.push({
        name: fixture.name,
        count: n,
        bytes: solve.bytes,
        inputBytes: input.byteLength + tensor.byteLength,
        elapsed,
        timing,
        control: result.control,
        solution,
        expected: expected.answer,
        relativeError,
        relativeResidual,
        power,
        stable,
        deterministic,
        pass:
          result.control[0] === 3 &&
          result.control[6] <= 1e-6 &&
          relativeError < 2e-5 &&
          relativeResidual < 2e-6 &&
          power >= 0 &&
          stable &&
          deterministic,
      });
    } finally {
      solve.dispose();
    }
  }
  return { cases, pass: cases.every((result) => result.pass) };
}
