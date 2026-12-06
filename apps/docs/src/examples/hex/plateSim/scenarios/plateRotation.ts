import { float, storage } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateRotation } from "../systems/plateRotation";

export async function checkPlateRotation(renderer: WebGPURenderer) {
  const half = Math.SQRT1_2;
  const fixtures = [
    {
      name: "stationary pose",
      rotation: [half, 0, 0, half],
      spin: [0, 0, 0],
      active: true,
      expected: [half, 0, 0, half],
    },
    {
      name: "quarter revolution about world z",
      rotation: [0, 0, 0, 1],
      spin: [0, 0, Math.PI / 2],
      active: true,
      expected: [0, 0, half, half],
    },
    {
      name: "world rotation precedes existing pose",
      rotation: [half, 0, 0, half],
      spin: [0, 0, Math.PI / 2],
      active: true,
      expected: [0.5, 0.5, 0.5, 0.5],
    },
    {
      name: "inactive plate does not move",
      rotation: [half, 0, 0, half],
      spin: [0, 0, Math.PI],
      active: false,
      expected: [half, 0, 0, half],
    },
    {
      name: "small finite angular velocity",
      rotation: [0, 0, 0, 1],
      spin: [0, 0, 1e-8],
      active: true,
      expected: [0, 0, 5e-9, 1],
    },
  ];
  const results = [];
  for (const steps of [1, 2, 16, 256]) {
    const count = fixtures.length;
    const attribute = new StorageBufferAttribute(
      new Float32Array(fixtures.flatMap((f) => [...f.rotation, ...f.spin, Number(f.active)])),
      4,
    );
    const state = storage(attribute, "vec4", count * 2);
    const rotation = createPlateRotation({
      count,
      rotation: (plate) => state.element(plate.mul(2)),
      spin: (plate) => state.element(plate.mul(2).add(1)).xyz,
      active: (plate) => state.element(plate.mul(2).add(1)).w.greaterThan(0),
      years: float(1 / steps),
    });
    try {
      for (let step = 0; step < steps; step++) rotation.run(renderer);
      const actual = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      const cases = fixtures.map((fixture, i) => {
        const pose = Array.from(actual.subarray(i * 8, i * 8 + 4));
        const error = Math.min(
          Math.hypot(...pose.map((v, j) => v - fixture.expected[j])),
          Math.hypot(...pose.map((v, j) => v + fixture.expected[j])),
        );
        const normError = Math.abs(Math.hypot(...pose) - 1);
        const inputPreserved = [...fixture.spin, Number(fixture.active)].every(
          (value, j) => actual[i * 8 + 4 + j] === Math.fround(value),
        );
        return {
          name: fixture.name,
          pose,
          error,
          normError,
          inputPreserved,
          pass:
            error < (fixture.name === "small finite angular velocity" ? 5e-14 : 5e-6) &&
            normError < 1e-6 &&
            inputPreserved,
        };
      });
      results.push({ steps, cases, pass: cases.every((c) => c.pass) });
    } finally {
      rotation.dispose();
    }
  }
  return { refinement: results, pass: results.every((r) => r.pass) };
}
