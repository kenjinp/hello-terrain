import { Fn, If, atomicAdd, atomicStore, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { addWideFloat, wideIntegerToFloatPair } from "../behaviours/wideFloat";
import { mulberry32 } from "../random";

/** Bit-level BigInt reference for deterministic fixed-point accumulation and
 * compensated publication. Tests carries, sign extension, cancellation, ties,
 * invalid values and partial workgroups without a float summation reference. */
export async function checkWideFloat(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const random = mulberry32(987);
  const fixtures = [
    ...[0.5 - 2 ** -25, 0.5, 0.5 + 2 ** -24, 1.5 - 2 ** -23, 1.5, 8388607].flatMap((value) =>
      [1, -1].map((sign) => ({
        name: `individual rounding boundary ${sign * value}`,
        bits: 0,
        values: [sign * value],
      })),
    ),
    {
      name: "integer and half-integer boundaries",
      bits: 0,
      values: [
        0, -0, 0.5, -0.5, 1.5, -1.5, 8388607, 8388608, 16777215, 16777216, 4294967040, -4294967040,
      ],
    },
    {
      name: "large cancellation retains rounded units",
      bits: 0,
      values: [2 ** 40, 0.5, -(2 ** 40), 1.5],
    },
    { name: "tiny positive residue", bits: 60, values: [1, 2 ** -40, -1] },
    { name: "one low-word unit survives", bits: 40, values: [2 ** 20, 2 ** -40, -(2 ** 20)] },
    {
      name: "high-word carry and sign",
      bits: 0,
      values: [2 ** 61, 2 ** 37, -(2 ** 61), -(2 ** 36)],
    },
    { name: "positive two-float publication", bits: 60, values: [1, 2 ** -24, 2 ** -48, -1] },
    { name: "negative two-float publication", bits: 60, values: [-1, -(2 ** -24), -(2 ** -48), 1] },
    {
      name: "invalid values do not mutate the sum",
      bits: 60,
      values: [NaN, Infinity, -Infinity, 4, -4, 2 ** -40],
    },
    {
      name: "partial workgroup with mixed carries",
      bits: 24,
      values: Array.from({ length: 4097 }, () => Math.fround((random() - 0.5) * 1e6)),
    },
    {
      name: "fine normalized matrix accumulation",
      bits: 60,
      values: Array.from({ length: 4097 }, () => Math.fround((random() - 0.5) * 0.0002)),
    },
  ];
  const sourceValues = new Float32Array(fixtures.reduce((s, f) => s + f.values.length, 0));
  let offset = 0;
  for (const f of fixtures) {
    sourceValues.set(f.values, offset);
    f.values = Array.from(sourceValues.subarray(offset, offset + f.values.length));
    offset += f.values.length;
  }
  const sourceAttribute = new StorageBufferAttribute(sourceValues, 1),
    source = storage(sourceAttribute, "float", sourceValues.length).toReadOnly();
  const counterAttribute = new StorageBufferAttribute(new Uint32Array(fixtures.length * 4), 1);
  const counters = storage(counterAttribute, "uint", fixtures.length * 4).toAtomic();
  const counts = storage(counterAttribute, "uint", fixtures.length * 4).toReadOnly();
  const outputAttribute = new StorageBufferAttribute(new Float32Array(fixtures.length * 4), 4),
    output = storage(outputAttribute, "vec4", fixtures.length);
  const reset = Fn(() => {
    atomicStore(counters.element(uint(instanceIndex)), uint(0));
  })()
    .compute(fixtures.length * 4)
    .setName("plateSimWideFloatReset");
  offset = 0;
  const accumulate = fixtures.map((fixture, k) => {
    const first = offset;
    offset += fixture.values.length;
    return Fn(() => {
      const valid = addWideFloat(
        counters,
        uint(k * 4),
        source.element(uint(instanceIndex).add(first)),
        fixture.bits,
      );
      If(valid, () => atomicAdd(counters.element(k * 4 + 3), uint(1))).Else(() =>
        atomicAdd(counters.element(k * 4 + 2), uint(1)),
      );
    })()
      .compute(fixture.values.length)
      .setName(`plateSimWideFloatAccumulate${k}`);
  });
  const publish = Fn(() => {
    for (let k = 0; k < fixtures.length; k++)
      output
        .element(k)
        .assign(
          vec4(
            wideIntegerToFloatPair(
              counts.element(k * 4),
              counts.element(k * 4 + 1),
              fixtures[k].bits,
            ),
            0,
            0,
          ),
        );
  })()
    .compute(1)
    .setName("plateSimWideFloatPublish");
  const bitBuffer = new ArrayBuffer(4),
    floatBits = new Float32Array(bitBuffer),
    uintBits = new Uint32Array(bitBuffer);
  const exact = (value: number, bits: number): bigint => {
    floatBits[0] = value;
    const raw = uintBits[0],
      sign = raw >>> 31,
      exponent = (raw >>> 23) & 255;
    const mantissa = BigInt((raw & 0x7fffff) + (exponent ? 0x800000 : 0));
    const shift = (exponent ? exponent - 127 : -126) - 23 + bits;
    let magnitude: bigint;
    if (shift >= 0) magnitude = mantissa << BigInt(shift);
    else {
      const divisor = 1n << BigInt(-shift),
        quotient = mantissa / divisor,
        remainder = mantissa % divisor;
      magnitude = quotient + (remainder * 2n >= divisor ? 1n : 0n);
    }
    return sign ? -magnitude : magnitude;
  };
  const batch = [reset, ...accumulate, publish];
  try {
    renderer.compute(batch as never);
    const raw = new Uint32Array(await renderer.getArrayBufferAsync(counterAttribute));
    const decoded = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    const cases = fixtures.map((fixture, k) => {
      let sum = 0n,
        invalid = 0;
      for (const value of fixture.values) {
        if (!Number.isFinite(value) || Math.abs(value) >= 2 ** (62 - fixture.bits)) invalid++;
        else sum += exact(value, fixture.bits);
      }
      if (sum <= -(1n << 62n) || sum >= 1n << 62n)
        throw new Error("Fixture exceeds its signed accumulation bound");
      const expectedLow = Number(BigInt.asUintN(32, sum)),
        expectedHigh = Number(BigInt.asUintN(32, sum >> 32n));
      const expected = Number(sum) * 2 ** -fixture.bits,
        actual = decoded[k * 4] + decoded[k * 4 + 1];
      const relativeError =
        Math.abs(actual - expected) / Math.max(Math.abs(expected), 2 ** -fixture.bits);
      return {
        name: fixture.name,
        bits: fixture.bits,
        count: fixture.values.length,
        integer: sum.toString(),
        words: [raw[k * 4], raw[k * 4 + 1]],
        expectedWords: [expectedLow, expectedHigh],
        invalid: raw[k * 4 + 2],
        pair: [decoded[k * 4], decoded[k * 4 + 1]],
        expected,
        relativeError,
        pass:
          raw[k * 4] === expectedLow &&
          raw[k * 4 + 1] === expectedHigh &&
          raw[k * 4 + 2] === invalid &&
          raw[k * 4 + 3] === fixture.values.length - invalid &&
          relativeError < 2e-14,
      };
    });
    renderer.compute(batch as never);
    const repeated = new Uint32Array(await renderer.getArrayBufferAsync(counterAttribute));
    const repeatedOutput = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    const repeat =
      raw.every((v, k) => v === repeated[k]) && decoded.every((v, k) => v === repeatedOutput[k]);
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 32; k++) renderer.compute(batch as never);
          }),
        );
    return { cases, repeat, repetitions: 32, timings, pass: repeat && cases.every((c) => c.pass) };
  } finally {
    for (const pass of batch) pass.dispose();
  }
}
