import { storage } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createDiagnosticReduction } from "../systems/reduceDiagnostics";

/** Compare every reduction component with independently accumulated inputs. */
export async function checkDiagnosticReduction(renderer: WebGPURenderer) {
  const results = [];
  for (const count of [1, 63, 65, 257, 65537, 1050625]) {
    const input = new Float32Array(count * 4),
      expected = [0, 0, 0, 0];
    for (let i = 0; i < count; i++) {
      const values = [
        ((i * 37) % 101) / 8,
        (i % 2 ? -1 : 1) * ((i % 17) / 32),
        (i % 271) / 16,
        (i % 127) / 64,
      ];
      for (let j = 0; j < 4; j++) {
        input[i * 4 + j] = values[j];
        expected[j] = j < 2 ? expected[j] + values[j] : Math.max(expected[j], values[j]);
      }
    }
    const attribute = new StorageBufferAttribute(input, 4),
      field = storage(attribute, "vec4", count).toReadOnly();
    const reduction = createDiagnosticReduction(count, (slot) => field.element(slot));
    try {
      reduction.run(renderer);
      const first = Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(reduction.attribute)),
      );
      reduction.run(renderer);
      const repeated = Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(reduction.attribute)),
      );
      const maximumRelativeError = Math.max(
        ...first.map(
          (value, i) => Math.abs(value - expected[i]) / Math.max(1, Math.abs(expected[i])),
        ),
      );
      const deterministic = first.every((value, i) => value === repeated[i]);
      results.push({
        count,
        expected,
        actual: first,
        bytes: reduction.bytes,
        maximumRelativeError,
        deterministic,
        pass: maximumRelativeError < 1e-6 && deterministic,
      });
    } finally {
      reduction.dispose();
    }
  }
  return { cases: results, pass: results.every((r) => r.pass) };
}
