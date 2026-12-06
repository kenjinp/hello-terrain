import { SEDIMENT_BRANCH_FIXTURES } from "./sedimentFixtures";
import { Loop, select, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createImplicitSediment } from "../systems/implicitSediment";

export function createImplicitSedimentFixtures() {
  const fixtures = [
    {
      name: "sediment traverses an exposed high bed",
      bed: [0, 2, 3],
      initial: [0, 0, 2],
      coefficient: [0, 10, 10],
      parent: [-1, 0, 1],
      expected: [2, 0, 0],
    },
    {
      name: "a bare sill blocks an unfilled basin",
      bed: [0, 4, 1],
      initial: [0, 0, 2],
      coefficient: [0, 10, 10],
      parent: [-1, 0, 1],
      expected: [0, 0, 2],
    },
    {
      name: "a filled basin spills above the sill",
      bed: [0, 4, 1],
      initial: [0, 0, 20],
      coefficient: [0, 10, 10],
      parent: [-1, 0, 1],
      expected: [110 / 13, 0, 150 / 13],
    },
    {
      name: "marine loading crosses emergence",
      bed: [-1, 2, 3],
      initial: [0, 0, 20],
      coefficient: [0, 10, 10],
      parent: [-1, 0, 1],
      expected: [9.699088789997882, 4.517906336088151, 5.783004873913967],
    },
    {
      name: "no material is not eroded bedrock",
      bed: [0, 2, 3],
      initial: [0, 0, 0],
      coefficient: [0, 10, 10],
      parent: [-1, 0, 1],
      expected: [0, 0, 0],
    },
    {
      name: "zero transport preserves deposits",
      bed: [0, 2, 3],
      initial: [2, 4, 6],
      coefficient: [0, 0, 0],
      parent: [-1, 0, 1],
      expected: [2, 4, 6],
    },
    {
      name: "tributaries share the receiving bed",
      bed: [0, 2, 3, 3],
      initial: [0, 0, 1, 1],
      coefficient: [0, 10, 10, 10],
      parent: [-1, 0, 1, 1],
      expected: [2, 0, 0, 0],
    },
  ];
  fixtures.push(...SEDIMENT_BRANCH_FIXTURES);
  return fixtures;
}

export async function checkImplicitSediment(
  renderer: WebGPURenderer,
  fixtures = createImplicitSedimentFixtures(),
  scheduledSteps = 256,
) {
  const results = [];
  for (const fixture of fixtures) {
    const count = fixture.bed.length,
      childLists = Array.from({ length: count }, () => [] as number[]);
    for (let i = 0; i < count; i++)
      if (fixture.parent[i] >= 0) childLists[fixture.parent[i]].push(i);
    const inputs = new Float32Array(
      fixture.bed.flatMap((bed, i) => [
        bed,
        fixture.initial[i],
        fixture.coefficient[i],
        fixture.parent[i],
      ]),
    );
    const childStride = Math.max(...childLists.map((children) => children.length)) + 1;
    const childData = new Uint32Array(count * childStride);
    for (let i = 0; i < count; i++) {
      childData[i * childStride] = childLists[i].length;
      for (let j = 0; j < childLists[i].length; j++)
        childData[i * childStride + j + 1] = childLists[i][j];
    }
    const inputAttribute = new StorageBufferAttribute(inputs, 4),
      childAttribute = new StorageBufferAttribute(childData, 1);
    const input = storage(inputAttribute, "vec4", count).toReadOnly(),
      children = storage(childAttribute, "uint", count * childStride).toReadOnly();
    const solver = createImplicitSediment({
      count,
      bareHeightKm: (slot) => input.element(slot).x,
      bulkSedimentKm: (slot) => input.element(slot).y,
      coefficient: (slot) => input.element(slot).z,
      parent: (slot) =>
        select(input.element(slot).w.greaterThanEqual(0), uint(input.element(slot).w), uint(count)),
      children: (slot, visit) =>
        Loop(
          {
            start: uint(0),
            end: children.element(slot.mul(childStride)),
            type: "uint",
            condition: "<",
          },
          ({ i }) => visit(children.element(slot.mul(childStride).add(i).add(1))),
        ),
    });
    try {
      solver.initialize(renderer);
      for (let iteration = 0; iteration < scheduledSteps; iteration++) solver.step(renderer);
      const [data, controls, statusData] = await Promise.all([
        renderer.getArrayBufferAsync(solver.attribute),
        renderer.getArrayBufferAsync(solver.controlAttribute),
        renderer.getArrayBufferAsync(solver.statusAttribute),
      ]);
      const record = new Float32Array(data),
        control = Array.from(new Float32Array(controls).subarray(0, 12)),
        status = Array.from(new Uint32Array(statusData));
      const allControls = new Float32Array(controls);
      const unfinishedBasins = fixture.parent.flatMap((parent, slot) =>
        parent < 0 && allControls[slot * 12 + 2] !== 3
          ? [{ slot, control: Array.from(allControls.subarray(slot * 12, slot * 12 + 12)) }]
          : [],
      );
      const height = fixture.bed.map((_, i) => record[i * 4] + record[i * 4 + 2]),
        flow = fixture.bed.map((_, i) => record[i * 4 + 1] + record[i * 4 + 3]);
      const sediment = fixture.initial.map(
        (initial, i) => initial + childLists[i].reduce((sum, j) => sum + flow[j], 0) - flow[i],
      );
      let relativeResidual = 0;
      for (let i = 0; i < count; i++) {
        const available = sediment[i] + flow[i],
          parent = fixture.parent[i];
        const capacity =
          parent >= 0 ? fixture.coefficient[i] * Math.max(height[i] - height[parent], 0) : 0;
        const seaThickness = (Math.max(-fixture.bed[i], 0) * 23) / 11;
        const expectedHeight =
          fixture.bed[i] +
          (Math.min(sediment[i], seaThickness) * 11) / 23 +
          Math.max(sediment[i] - seaThickness, 0) / 3;
        relativeResidual = Math.max(
          relativeResidual,
          Math.abs(flow[i] - Math.min(available, capacity)) / Math.max(1, Math.abs(available)),
          Math.abs(height[i] - expectedHeight) / Math.max(1, Math.abs(expectedHeight)),
        );
      }
      const maximumSedimentError = Math.max(
          ...sediment.map((value, i) => Math.abs(value - fixture.expected[i])),
        ),
        minimumSediment = Math.min(...sediment),
        minimumFlow = Math.min(...flow);
      const pass =
        status[0] === 0 &&
        status[1] === 0 &&
        relativeResidual < 5e-6 &&
        maximumSedimentError < 5e-5 &&
        minimumSediment > -1e-5 &&
        minimumFlow > -1e-5;
      results.push({
        name: fixture.name,
        height,
        flow,
        sediment,
        control,
        status,
        unfinishedBasins,
        relativeResidual,
        maximumSedimentError,
        minimumSediment,
        minimumFlow,
        pass,
      });
    } finally {
      solver.dispose();
    }
  }
  return { cases: results, pass: results.every((r) => r.pass) };
}
