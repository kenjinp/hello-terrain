import { Loop, storage, uint, vec3 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createTreeFlowResponses } from "../systems/treeFlowResponses";

type Matrix = [number[], number[], number[]];
type Fixture = {
  name: string;
  count: number;
  parent: (i: number) => number;
  coefficients: (i: number) => Matrix;
  singular?: boolean;
};

export async function checkTreeFlowResponses(renderer: WebGPURenderer) {
  const capacity = (k: number, inventory: number, base: number): Matrix => [
    [k, 0, k * (inventory + base * 3)],
    [0, k, k * 3],
    [0, 1, 3 + k],
  ];
  const fixtures: Fixture[] = [
    {
      name: "single capacity response",
      count: 1,
      parent: () => -1,
      coefficients: () => capacity(10, 2, 1),
    },
    {
      name: "1025-cell capacity chain",
      count: 1025,
      parent: (i) => i - 1,
      coefficients: (i) => capacity(100, 0.1, 1 + i * 0.001),
    },
    {
      name: "stiff uniform chain",
      count: 257,
      parent: (i) => i - 1,
      coefficients: () => capacity(1e6, 1, 0),
    },
    {
      name: "branched capacity and exhausted policies",
      count: 511,
      parent: (i) => (i === 0 ? -1 : Math.floor((i - 1) / 2)),
      coefficients: (i) =>
        i % 5 === 0
          ? [
              [1, -0.2, 1],
              [0, 0, 0],
              [0, 0, 1],
            ]
          : capacity(1 + (i % 13), 0.3, -0.2 + (i % 7) * 0.1),
    },
    {
      name: "exact integer subtree sums",
      count: 511,
      parent: (i) => (i === 0 ? -1 : Math.floor((i - 1) / 2)),
      coefficients: () => [
        [1, 0, 1],
        [0, 1, 2],
        [0, 0, 1],
      ],
    },
    {
      name: "singular response is reported",
      count: 1,
      parent: () => -1,
      coefficients: () => [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      singular: true,
    },
  ];
  const results = [];
  for (const fixture of fixtures) {
    const count = fixture.count,
      childLists = Array.from({ length: count }, () => [] as number[]);
    for (let i = 0; i < count; i++) {
      const p = fixture.parent(i);
      if (p >= 0) childLists[p].push(i);
    }
    const childData = new Uint32Array(count * 3);
    const matrices = new Float32Array(count * 12);
    for (let i = 0; i < count; i++) {
      childData[i * 3] = childLists[i].length;
      for (let j = 0; j < childLists[i].length; j++) childData[i * 3 + j + 1] = childLists[i][j];
      fixture.coefficients(i).forEach((row, j) => matrices.set(row, i * 12 + j * 4));
    }
    const expected = new Float64Array(count * 2);
    for (let i = count - 1; i >= 0; i--) {
      const a = childLists[i].reduce((sum, child) => sum + expected[child * 2], 0);
      const b = childLists[i].reduce((sum, child) => sum + expected[child * 2 + 1], 0);
      const product = [0, 1, 2].map(
        (r) =>
          matrices[i * 12 + r * 4] * a +
          matrices[i * 12 + r * 4 + 1] * b +
          matrices[i * 12 + r * 4 + 2],
      );
      expected[i * 2] = product[0] / product[2];
      expected[i * 2 + 1] = product[1] / product[2];
    }
    const childAttribute = new StorageBufferAttribute(childData, 1),
      matrixAttribute = new StorageBufferAttribute(matrices, 4);
    const children = storage(childAttribute, "uint", count * 3).toReadOnly(),
      matrix = storage(matrixAttribute, "vec4", count * 3).toReadOnly();
    const system = createTreeFlowResponses({
      count,
      children: (slot, visit) =>
        Loop(
          { start: uint(0), end: children.element(slot.mul(3)), type: "uint", condition: "<" },
          ({ i }) => visit(children.element(slot.mul(3).add(i).add(1))),
        ),
      matrix: (slot, known) => {
        const shifted = [0, 1, 2].map((r) => {
          const row = matrix.element(slot.mul(3).add(r));
          return vec3(row.x, row.y, row.z.add(row.x.mul(known.x)).add(row.y.mul(known.y)));
        });
        return [shifted[0], shifted[1], shifted[2]];
      },
    });
    try {
      system.initialize(renderer);
      for (let round = 0; round < 64; round++) system.step(renderer);
      const [data, controls] = await Promise.all([
        renderer.getArrayBufferAsync(system.attribute),
        renderer.getArrayBufferAsync(system.controlAttribute),
      ]);
      const actual = new Float32Array(data),
        control = Array.from(new Uint32Array(controls));
      let relativeError = 0,
        maximumAbsoluteError = 0;
      for (let i = 0; i < count; i++)
        for (let j = 0; j < 2; j++) {
          const difference = Math.abs(actual[i * 12 + j] - expected[i * 2 + j]);
          relativeError = Math.max(
            relativeError,
            difference / Math.max(1, Math.abs(expected[i * 2 + j])),
          );
          maximumAbsoluteError = Math.max(maximumAbsoluteError, difference);
        }
      // Extra no-op rounds must not select stale ping-pong results.
      system.step(renderer);
      const after = new Float32Array(await renderer.getArrayBufferAsync(system.attribute));
      const stableAfterExtraRound = after.every((value, i) => value === actual[i]);
      const pass = fixture.singular
        ? control[2] > 0
        : control[0] === 0 && control[2] === 0 && relativeError < 1e-5 && stableAfterExtraRound;
      results.push({
        name: fixture.name,
        count,
        control,
        relativeError,
        maximumAbsoluteError,
        stableAfterExtraRound,
        pass,
      });
    } finally {
      system.dispose();
    }
  }
  return { cases: results, pass: results.every((r) => r.pass) };
}
