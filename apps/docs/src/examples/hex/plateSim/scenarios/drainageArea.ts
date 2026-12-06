import { storage } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createDrainageArea, DRAINAGE_OUTLET } from "../systems/drainageArea";

/** Deterministic fixtures executing the GPU area builder; river integration is pending. */
export async function checkDrainageArea(renderer: WebGPURenderer) {
  const cases = [
    { name: "single outlet", receiver: [DRAINAGE_OUTLET], weight: [1], expected: [1] },
    {
      name: "branched catchment",
      receiver: [2, 2, 5, 4, 5, DRAINAGE_OUTLET],
      weight: [1, 1, 1, 1, 1, 1],
      expected: [1, 1, 3, 1, 2, 6],
    },
    {
      name: "separate outlets and padding",
      receiver: [1, DRAINAGE_OUTLET, 3, DRAINAGE_OUTLET, DRAINAGE_OUTLET],
      weight: [1, 1, 1, 1, 0],
      expected: [1, 2, 1, 2, 0],
    },
    {
      name: "non power of two chain",
      receiver: Array.from({ length: 1025 }, (_, i) => (i === 1024 ? DRAINAGE_OUTLET : i + 1)),
      weight: Array(1025).fill(1),
      expected: Array.from({ length: 1025 }, (_, i) => i + 1),
    },
  ];
  const results = [];
  for (const fixture of cases) {
    const count = fixture.receiver.length;
    const receiverAttribute = new StorageBufferAttribute(new Uint32Array(fixture.receiver), 1);
    const weightAttribute = new StorageBufferAttribute(new Uint32Array(fixture.weight), 1);
    const system = createDrainageArea(
      (slot) => storage(receiverAttribute, "uint", count).toReadOnly().element(slot),
      (slot) => storage(weightAttribute, "uint", count).toReadOnly().element(slot),
      count,
    );
    try {
      system.run(renderer);
      const data = new Uint32Array(await renderer.getArrayBufferAsync(system.attribute));
      const area = Array.from(data.subarray(count));
      const maximumError = Math.max(
        ...area.map((value, i) => Math.abs(value - fixture.expected[i])),
      );
      const outletTotal = area.reduce(
        (sum, value, i) => (fixture.receiver[i] >= count ? sum + value : sum),
        0,
      );
      const totalWeight = fixture.weight.reduce((a, b) => a + b, 0);
      results.push({
        name: fixture.name,
        count,
        rounds: system.rounds,
        bytes: system.bytes,
        maximumError,
        outletTotal,
        totalWeight,
        pass: maximumError === 0 && outletTotal === totalWeight,
      });
    } finally {
      system.dispose();
    }
  }
  return { cases: results, pass: results.every((result) => result.pass) };
}
