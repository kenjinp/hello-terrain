import { Loop, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createTreeLinearSolve } from "../systems/treeLinearSolve";

type Fixture = {
  name: string;
  count: number;
  edges: [number, number, number][];
  anchor: (i: number) => number;
  expected: (i: number) => number;
  rounds?: number;
  expectIncomplete?: boolean;
  expectSingular?: boolean;
};

/** Manufactured solutions, evaluated independently from the GPU elimination. */
export async function checkTreeLinearSolve(renderer: WebGPURenderer) {
  const chain = (count: number, weight: number): [number, number, number][] =>
    Array.from({ length: count - 1 }, (_, i) => [i, i + 1, weight]);
  const fixtures: Fixture[] = [
    { name: "single grounded cell", count: 1, edges: [], anchor: () => 2, expected: () => 3 },
    {
      name: "1025 cell chain",
      count: 1025,
      edges: chain(1025, 100),
      anchor: () => 1,
      expected: (i) => 2 + Math.sin(i * 0.07),
    },
    {
      name: "branched tree",
      count: 511,
      edges: Array.from({ length: 510 }, (_, i) => [i + 1, Math.floor(i / 2), 1 + (i % 7)]),
      anchor: (i) => 1 + (i % 3),
      expected: (i) => 1 + (i % 11) * 0.1,
    },
    {
      name: "maximum degree star",
      count: 9,
      edges: Array.from({ length: 8 }, (_, i) => [0, i + 1, 4 + i]),
      anchor: () => 1,
      expected: (i) => i * 0.2,
    },
    {
      name: "stiff uniform chain",
      count: 257,
      edges: chain(257, 1e6),
      anchor: () => 1,
      expected: () => 3,
    },
    {
      name: "single anchor preserves constant field",
      count: 257,
      edges: chain(257, 100),
      anchor: (i) => (i === 0 ? 1 : 0),
      expected: () => 3,
    },
    {
      name: "disconnected components",
      count: 6,
      edges: [
        [0, 1, 5],
        [1, 2, 5],
        [3, 4, 100],
        [2, 3, 0],
      ],
      anchor: () => 1,
      expected: (i) => i + 1,
    },
    {
      name: "incomplete elimination blocks substitution",
      count: 33,
      edges: chain(33, 1),
      anchor: () => 1,
      expected: () => 3,
      rounds: 1,
      expectIncomplete: true,
    },
    {
      name: "singular component is reported",
      count: 2,
      edges: [],
      anchor: () => 0,
      expected: () => 0,
      expectSingular: true,
    },
  ];
  const results = [];
  for (const fixture of fixtures) {
    const { count } = fixture;
    const rows = new Float32Array(count * 4),
      neighbours = new Uint32Array(count * 8),
      weights = new Float32Array(count * 8);
    const expected = new Float64Array(Array.from({ length: count }, (_, i) => fixture.expected(i)));
    for (let i = 0; i < count; i++) {
      rows[i * 4] = fixture.anchor(i);
      rows[i * 4 + 1] = fixture.anchor(i) * expected[i];
    }
    const rhs = Float64Array.from(expected, (x, i) => x * rows[i * 4]);
    for (const [a, b, w] of fixture.edges) {
      for (const [i, j] of [
        [a, b],
        [b, a],
      ]) {
        const edge = rows[i * 4 + 2]++;
        neighbours[i * 8 + edge] = j;
        weights[i * 8 + edge] = w;
        rhs[i] += w * (expected[i] - expected[j]);
      }
    }
    for (let i = 0; i < count; i++) rows[i * 4 + 1] = rhs[i];
    const rowAttribute = new StorageBufferAttribute(rows, 4),
      neighbourAttribute = new StorageBufferAttribute(neighbours, 1),
      weightAttribute = new StorageBufferAttribute(weights, 1);
    const input = storage(rowAttribute, "vec4", count).toReadOnly(),
      links = storage(neighbourAttribute, "uint", count * 8).toReadOnly(),
      edgeWeights = storage(weightAttribute, "float", count * 8).toReadOnly();
    const solver = createTreeLinearSolve({
      count,
      anchor: (slot) => input.element(slot).x,
      rhs: (slot) => input.element(slot).y,
      neighbours: (slot, visit) => {
        Loop(
          { start: uint(0), end: uint(input.element(slot).z), type: "uint", condition: "<" },
          ({ i }) => {
            const at = slot.mul(8).add(i);
            visit(links.element(at), edgeWeights.element(at));
          },
        );
      },
    });
    const rounds = fixture.rounds ?? 64;
    try {
      solver.initialize(renderer);
      for (let round = 0; round < rounds; round++) solver.eliminate(renderer);
      solver.beginBackSubstitution(renderer);
      for (let round = 0; round < rounds; round++) solver.substitute(renderer);
      const [data, controlData] = await Promise.all([
        renderer.getArrayBufferAsync(solver.attribute),
        renderer.getArrayBufferAsync(solver.controlAttribute),
      ]);
      const record = new Float32Array(data),
        control = Array.from(new Uint32Array(controlData));
      const actual = Array.from({ length: count }, (_, i) => record[i * 8 + 6]);
      let maximumError = 0,
        relativeResidual = 0;
      for (let i = 0; i < count; i++) {
        maximumError = Math.max(maximumError, Math.abs(actual[i] - expected[i]));
        let left = rows[i * 4] * actual[i],
          scale = Math.abs(left) + Math.abs(rows[i * 4 + 1]);
        for (let edge = 0; edge < rows[i * 4 + 2]; edge++) {
          const at = i * 8 + edge,
            j = neighbours[at],
            w = weights[at];
          left += w * (actual[i] - actual[j]);
          scale += w * (Math.abs(actual[i]) + Math.abs(actual[j]));
        }
        relativeResidual = Math.max(
          relativeResidual,
          Math.abs(left - rows[i * 4 + 1]) / Math.max(scale, 1e-20),
        );
      }
      const blocked = actual.every((x) => x === 0);
      const pass = fixture.expectIncomplete
        ? control[0] > 0 && control[2] === 0 && blocked
        : fixture.expectSingular
          ? control[3] > 0 && blocked
          : control[0] === 0 &&
            control[2] === 0 &&
            control[3] === 0 &&
            maximumError < 2e-4 &&
            relativeResidual < 1e-6;
      results.push({
        name: fixture.name,
        count,
        control,
        maximumError,
        relativeResidual,
        pass,
        ...(count < 10 ? { actual } : {}),
      });
    } finally {
      solver.dispose();
    }
  }
  return { cases: results, pass: results.every((r) => r.pass) };
}
