import { Fn, abs, instanceIndex, max, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createForestMaxima } from "../systems/forestMaxima";

export async function checkForestMaxima(renderer: WebGPURenderer) {
  const cases = [];
  for (const count of [1, 65, 1025, 4099]) {
    const parents = new Uint32Array(count),
      data = new Float32Array(count * 4);
    const roots = new Uint32Array(count),
      expected = new Float32Array(count * 4);
    for (let slot = 0; slot < count; slot++) {
      // Long chains and disconnected branching trees exercise different labels.
      parents[slot] =
        slot === 0 || (count !== 1025 && slot % 97 === 0)
          ? count
          : count === 1025
            ? slot - 1
            : Math.floor((slot - 1) / 2);
      roots[slot] = parents[slot] >= count ? slot : roots[parents[slot]];
      data.set([(slot % 29) / 16, (slot % 17) / 1e20, (slot % 31) * 1e20, -slot], slot * 4);
      for (let c = 0; c < 4; c++)
        expected[roots[slot] * 4 + c] = Math.max(expected[roots[slot] * 4 + c], data[slot * 4 + c]);
    }
    const parentAttribute = new StorageBufferAttribute(parents, 1),
      inputAttribute = new StorageBufferAttribute(data, 4);
    const parent = storage(parentAttribute, "uint", count).toReadOnly(),
      input = storage(inputAttribute, "vec4", count).toReadOnly();
    const reduction = createForestMaxima(
      count,
      (slot) => parent.element(slot),
      (slot) => input.element(slot),
    );
    try {
      reduction.initialize(renderer);
      reduction.run(renderer);
      const [rootData, result] = await Promise.all([
        renderer.getArrayBufferAsync(reduction.rootAttribute),
        renderer.getArrayBufferAsync(reduction.attribute),
      ]);
      reduction.run(renderer);
      const repeated = new Uint32Array(await renderer.getArrayBufferAsync(reduction.attribute));
      const labels = new Uint32Array(rootData),
        values = new Float32Array(result),
        bits = new Uint32Array(result);
      const wrongRoots = labels.reduce((sum, value, i) => sum + Number(value !== roots[i]), 0);
      const wrongMaxima = values.reduce((sum, value, i) => sum + Number(value !== expected[i]), 0);
      const changed = bits.reduce((sum, value, i) => sum + Number(value !== repeated[i]), 0);
      cases.push({
        count,
        wrongRoots,
        wrongMaxima,
        changed,
        bytes: reduction.bytes,
        pass: wrongRoots === 0 && wrongMaxima === 0 && changed === 0,
      });
    } finally {
      reduction.dispose();
    }
  }
  const normCases = [];
  for (const count of [65, 1025, 4099, 1050625]) {
    const data = new Float32Array(count * 4);
    let expected = 0;
    for (let slot = 0; slot < count; slot++) {
      data[slot * 4] = ((slot % 29) - 14) / 16;
      data[slot * 4 + 1] = ((slot % 17) - 8) / 32;
      expected += data[slot * 4] ** 2 + data[slot * 4 + 1] ** 2;
    }
    const inputAttribute = new StorageBufferAttribute(data, 4);
    const input = storage(inputAttribute, "vec4", count).toReadOnly();
    // All nodes share one outlet, stressing atomic contention and low-word carry.
    const reduction = createForestMaxima(
      count,
      (slot) => slot.equal(0).select(uint(count), uint(0)),
      (slot) => {
        const value = input.element(slot);
        return vec4(max(abs(value.x), abs(value.y)), 0, 0, 0);
      },
      (slot) => input.element(slot).xy,
    );
    const outputAttribute = new StorageBufferAttribute(new Float32Array(4), 4);
    const output = storage(outputAttribute, "vec4", 1);
    const observe = Fn(() => output.element(uint(instanceIndex)).assign(reduction.value(uint(0))))()
      .compute(1)
      .setName("plateSimForestNormObserve");
    try {
      reduction.initialize(renderer);
      reduction.run(renderer);
      renderer.compute(observe as never);
      const first = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute))[0];
      reduction.run(renderer);
      renderer.compute(observe as never);
      const second = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute))[0];
      const relativeError = Math.abs(first - expected) / Math.max(1, expected);
      normCases.push({
        count,
        expected,
        actual: first,
        relativeError,
        repeatedExactly: first === second,
        bytes: reduction.bytes,
        pass: relativeError < 2e-6 && first === second,
      });
    } finally {
      reduction.dispose();
      observe.dispose();
    }
  }
  return { cases, normCases, pass: [...cases, ...normCases].every((result) => result.pass) };
}
