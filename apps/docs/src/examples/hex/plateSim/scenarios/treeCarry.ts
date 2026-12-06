import { Fn, If, Loop, instanceIndex, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createTreeCarry } from "../systems/treeCarry";

export async function checkTreeCarry(renderer: WebGPURenderer) {
  const fixtures = [
    { name: "single outlet retains its load", count: 1, kind: "zero" },
    { name: "dry forest", count: 127, kind: "dry" },
    { name: "1025-cell pulse traverses a dry channel", count: 1025, kind: "pulse" },
    { name: "long channel with distributed retention", count: 1025, kind: "chain" },
    { name: "tributaries mix four conserved amounts", count: 1023, kind: "branch" },
    { name: "disconnected basins retain all material", count: 1057, kind: "forest" },
    { name: "zero fractions leave local stock unchanged", count: 127, kind: "zero" },
  ];
  const cases = [];
  for (const fixture of fixtures) {
    const { count, kind } = fixture;
    const parent = new Uint32Array(count),
      fractions = new Float32Array(count);
    const loads = new Float32Array(count * 4),
      children = Array.from({ length: count }, () => [] as number[]);
    for (let i = 0; i < count; i++) {
      const root = i === 0 || (kind === "forest" && i % 97 === 0);
      parent[i] = root
        ? count
        : kind === "chain" || kind === "pulse"
          ? i - 1
          : Math.floor((i - 1) / 2);
      if (!root) children[parent[i]].push(i);
      fractions[i] =
        root || kind === "zero"
          ? 0
          : kind === "pulse"
            ? 1
            : kind === "chain"
              ? 0.999
              : ((i * 17) % 97) / 97;
      const amount =
        kind === "dry"
          ? 0
          : kind === "pulse"
            ? Number(i === count - 1) * 10
            : (((i * 13) % 29) + 1) / 31;
      loads.set([amount, amount * 0.2, amount * 0.7, amount], i * 4);
    }
    const stride = Math.max(0, ...children.map((list) => list.length)) + 1;
    const childData = new Uint32Array(count * stride);
    for (let i = 0; i < count; i++) {
      childData[i * stride] = children[i].length;
      children[i].forEach((child, j) => (childData[i * stride + j + 1] = child));
    }
    const expectedFlow = new Float64Array(count * 4),
      expected = new Float64Array(count * 4);
    for (let i = count - 1; i >= 0; i--)
      for (let c = 0; c < 4; c++) {
        const available =
          loads[i * 4 + c] +
          children[i].reduce((sum, child) => sum + expectedFlow[child * 4 + c], 0);
        expectedFlow[i * 4 + c] = available * fractions[i];
        expected[i * 4 + c] = available * (1 - fractions[i]);
      }
    const loadAttribute = new StorageBufferAttribute(loads, 4),
      fractionAttribute = new StorageBufferAttribute(fractions, 1),
      childAttribute = new StorageBufferAttribute(childData, 1),
      outputAttribute = new StorageBufferAttribute(new Float32Array(count * 4).fill(NaN), 4);
    const input = storage(loadAttribute, "vec4", count).toReadOnly(),
      fraction = storage(fractionAttribute, "float", count).toReadOnly(),
      childNodes = storage(childAttribute, "uint", count * stride).toReadOnly(),
      output = storage(outputAttribute, "vec4", count);
    const carry = createTreeCarry({
      count,
      load: (slot) => input.element(slot),
      fraction: (slot) => fraction.element(slot),
      children: (slot, visit) =>
        Loop(
          {
            start: uint(0),
            end: childNodes.element(slot.mul(stride)),
            type: "uint",
            condition: "<",
          },
          ({ i }) => visit(childNodes.element(slot.mul(stride).add(i).add(1))),
        ),
    });
    const apply = Fn(() => {
      If(carry.ready, () => {
        const slot = uint(instanceIndex);
        output.element(slot).assign(carry.retained(slot));
      });
    })()
      .compute(count)
      .setName("plateSimTreeCarryFixtureApply");
    try {
      carry.initialize(renderer);
      for (let round = 0; round < 64; round++) carry.step(renderer);
      renderer.compute(apply as never);
      const [result, controls] = await Promise.all([
        renderer.getArrayBufferAsync(outputAttribute),
        renderer.getArrayBufferAsync(carry.controlAttribute),
      ]);
      const values = new Float32Array(result),
        control = Array.from(new Uint32Array(controls));
      let maximumRelativeError = 0,
        fullMarkerError = 0;
      const before = [0, 0, 0, 0],
        after = [0, 0, 0, 0];
      for (let i = 0; i < values.length; i++) {
        maximumRelativeError = Math.max(
          maximumRelativeError,
          Math.abs(values[i] - expected[i]) / Math.max(1, expected[i]),
        );
        before[i % 4] += loads[i];
        after[i % 4] += values[i];
        if (i % 4 === 0)
          fullMarkerError = Math.max(fullMarkerError, Math.abs(values[i] - values[i + 3]));
      }
      const inventoryErrors = after.map((value, i) => (value - before[i]) / Math.max(1, before[i]));
      const minimum = Math.min(...values);
      cases.push({
        name: fixture.name,
        count,
        control,
        maximumRelativeError,
        inventoryErrors,
        minimum,
        fullMarkerError,
        pass:
          control[0] === 0 &&
          maximumRelativeError < 2e-6 &&
          inventoryErrors.every((error) => Math.abs(error) < 2e-6) &&
          minimum >= 0 &&
          fullMarkerError === 0,
      });
    } finally {
      carry.dispose();
      apply.dispose();
    }
  }
  return { cases, pass: cases.every((result) => result.pass) };
}
