import { storage } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPairedSum } from "../systems/pairedSum";

/** Exact IEEE float32 superaccumulator reference, independent of GPU trees. */
export async function checkPairedSum(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const cases = [];
  for (const count of [1, 257, 4097, 1050625]) {
    const data = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      data[i * 2] = i % 4 === 0 ? 1e8 : i % 4 === 1 ? -1e8 : i % 4 === 2 ? 1e-7 : -1e-7;
      data[i * 2 + 1] = i % 4 < 2 ? 0.125 : 1e-12;
    }
    const bits = new Uint32Array(data.buffer);
    let exact = 0n;
    for (const word of bits) {
      const exponent = (word >>> 23) & 255,
        mantissa = (word & 0x7fffff) + (exponent ? 0x800000 : 0),
        sign = word >>> 31 ? -1n : 1n;
      exact += sign * (BigInt(mantissa) << BigInt(exponent ? exponent - 1 : 0));
    }
    const expected = Number(exact) * 2 ** -149,
      attribute = new StorageBufferAttribute(data, 2),
      source = storage(attribute, "vec2", count).toReadOnly(),
      reduction = createPairedSum(count, (slot) => source.element(slot), "plateSimPairSumFixture");
    try {
      renderer.compute(reduction.passes as never);
      const raw = new Float32Array(await renderer.getArrayBufferAsync(reduction.attribute)),
        first = raw.slice(-2),
        sum = first[0] + first[1],
        relativeError = Math.abs(sum - expected) / Math.max(Math.abs(expected), 1e-30);
      renderer.compute(reduction.passes as never);
      const again = new Float32Array(await renderer.getArrayBufferAsync(reduction.attribute)).slice(
        -2,
      );
      cases.push({
        name: `exact sum of ${count} signed high/low pairs`,
        count,
        expected,
        sum,
        relativeError,
        stages: reduction.passes.length,
        bytes: reduction.bytes,
        pass: relativeError < 3e-12 && first.every((v, k) => v === again[k]),
      });
      data[count * 2 - 1] = NaN;
      attribute.needsUpdate = true;
      renderer.compute(reduction.passes as never);
      const invalid = new Float32Array(
        await renderer.getArrayBufferAsync(reduction.attribute),
      ).slice(-2);
      cases.push({
        name: `nonfinite source propagates at size ${count}`,
        pass: !invalid.every(Number.isFinite),
      });
      if (count === 1050625 && timed) {
        data[count * 2 - 1] = 0.125;
        attribute.needsUpdate = true;
        renderer.compute(reduction.passes as never);
        const timings = [];
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await timed(() => {
              for (let k = 0; k < 32; k++) renderer.compute(reduction.passes as never);
            }),
          );
        cases.push({
          name: "full level-nine slot reduction timing",
          applications: 32,
          timings,
          pass: true,
        });
      }
    } finally {
      reduction.dispose();
    }
  }
  return { cases, pass: cases.every((c) => c.pass) };
}
