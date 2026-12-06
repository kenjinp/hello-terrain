import { Fn, instanceIndex, max, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createRiverIncision } from "../systems/riverIncision";
import { DRAINAGE_OUTLET } from "../systems/drainageArea";

export async function checkRiverIncision(renderer: WebGPURenderer) {
  const cases = [
    {
      name: "implicit downstream coupling",
      height: [3, 2, 0],
      receiver: [1, 2, DRAINAGE_OUTLET],
      weight: [1, 1, 0],
      expected: [2, 1, 0],
    },
    {
      name: "depression is not uplifted",
      height: [1, 4, 0],
      receiver: [1, 2, DRAINAGE_OUTLET],
      weight: [1, 1, 0],
      expected: [1, 2, 0],
    },
    {
      name: "branched tributaries",
      height: [6, 4, 2, 0],
      receiver: [2, 2, 3, DRAINAGE_OUTLET],
      weight: [1, 3, 1, 0],
      expected: [3.5, 1.75, 1, 0],
    },
    {
      name: "zero forcing and submerged outlet",
      height: [2, -1],
      receiver: [1, DRAINAGE_OUTLET],
      weight: [0, 0],
      expected: [2, -1],
    },
  ];
  const results = [];
  for (const fixture of cases) {
    const count = fixture.height.length;
    const heightAttribute = new StorageBufferAttribute(new Float32Array(fixture.height), 1);
    const receiverAttribute = new StorageBufferAttribute(new Uint32Array(fixture.receiver), 1);
    const weightAttribute = new StorageBufferAttribute(new Float32Array(fixture.weight), 1);
    const height = storage(heightAttribute, "float", count),
      receiver = storage(receiverAttribute, "uint", count).toReadOnly(),
      weight = storage(weightAttribute, "float", count).toReadOnly();
    const system = createRiverIncision({
      count,
      heightKm: (slot) => height.element(slot),
      receiver: (slot) => receiver.element(slot),
      weight: (slot) => weight.element(slot),
    });
    // Commit the requested height on GPU only; real material conversion is a
    // separate system and is deliberately not claimed by this height fixture.
    const apply = Fn(() => {
      const slot = uint(instanceIndex);
      height.element(slot).subAssign(system.loweringKm(slot));
    })()
      .compute(count)
      .setName("plateSimIncisionFixtureApply");
    try {
      system.run(renderer);
      renderer.compute(apply as never);
      const actual = Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(heightAttribute)),
      );
      const maximumError = Math.max(...actual.map((v, i) => Math.abs(v - fixture.expected[i])));
      results.push({
        name: fixture.name,
        actual,
        expected: fixture.expected,
        maximumError,
        pass: maximumError < 1e-6,
      });
    } finally {
      system.dispose();
      apply.dispose();
    }
  }
  const refinement: {
    steps: number;
    actual: number;
    implicitExpected: number;
    analyticExpected: number;
    analyticError: number;
  }[] = [];
  for (const steps of [1, 2, 4, 8]) {
    const heightAttribute = new StorageBufferAttribute(new Float32Array([1, 0]), 1);
    const height = storage(heightAttribute, "float", 2);
    const system = createRiverIncision({
      count: 2,
      heightKm: (slot) => height.element(slot),
      receiver: (slot) => slot.add(1),
      weight: () => max(1 / steps, 0),
    });
    const apply = Fn(() => {
      const slot = uint(instanceIndex);
      height.element(slot).subAssign(system.loweringKm(slot));
    })()
      .compute(2)
      .setName("plateSimIncisionRefinementApply");
    try {
      for (let step = 0; step < steps; step++) {
        system.run(renderer);
        renderer.compute(apply as never);
      }
      const actual = new Float32Array(await renderer.getArrayBufferAsync(heightAttribute))[0];
      refinement.push({
        steps,
        actual,
        implicitExpected: (1 + 1 / steps) ** -steps,
        analyticExpected: Math.exp(-1),
        analyticError: Math.abs(actual - Math.exp(-1)),
      });
    } finally {
      system.dispose();
      apply.dispose();
    }
  }
  const refinementPass = refinement.every(
    (r, i) =>
      Math.abs(r.actual - r.implicitExpected) < 1e-6 &&
      (i === 0 || r.analyticError < refinement[i - 1].analyticError),
  );
  return {
    cases: results,
    refinement,
    refinementPass,
    pass: results.every((r) => r.pass) && refinementPass,
  };
}
