import { If, abs, float, floor, select, uint, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "./pairedFloat";
import { addWideInteger } from "./signedSum";

/** Round one float into a signed 64-bit fixed-point integer, without an int32
 * bottleneck. The scale is an exact power of two. Ties round away from zero;
 * already integral float values are not perturbed by adding a half-unit.
 * Each input must fit inside 2^62; callers must also bound the accumulated sum. */
export function quantizeWideFloat(value: Node, fractionalBits: number) {
  if (!Number.isInteger(fractionalBits) || fractionalBits < 0 || fractionalBits > 60)
    throw new Error("Fixed-point fractional bits must be an integer in [0,60]");
  const valid = abs(value)
    .lessThan(2 ** (62 - fractionalBits))
    .toVar();
  const low = uint(0).toVar(),
    high = uint(0).toVar();
  If(valid, () => {
    const magnitude = abs(value)
      .mul(2 ** fractionalBits)
      .toVar();
    If(magnitude.lessThan(8388608), () => {
      const whole = floor(magnitude).toVar();
      magnitude.assign(whole.add(select(magnitude.sub(whole).greaterThanEqual(0.5), 1, 0)));
    });
    const upper = uint(floor(magnitude.div(4294967296))).toVar();
    const lower = uint(magnitude.sub(float(upper).mul(4294967296))).toVar();
    const negative = value.lessThan(0).toVar();
    low.assign(select(negative, uint(0).sub(lower), lower));
    high.assign(
      select(
        negative,
        uint(0)
          .sub(upper)
          .sub(select(lower.equal(0), uint(0), uint(1))),
        upper,
      ),
    );
  });
  return { low, high, valid };
}

/** Invalid inputs leave the accumulator unchanged and return false. */
export function addWideFloat(counters: Node, offset: Node, value: Node, fractionalBits: number) {
  const integer = quantizeWideFloat(value, fractionalBits);
  If(integer.valid, () => addWideInteger(counters, offset, integer.low, integer.high));
  return integer.valid;
}

/** Convert an exact signed 64-bit sum to a compensated float pair. Building
 * from exact 16-bit limbs retains the low word through cancellation; converting
 * the whole integer straight to float32 would erase weak physical modes. */
export function wideIntegerToFloatPair(low: Node, high: Node, fractionalBits: number) {
  if (!Number.isInteger(fractionalBits) || fractionalBits < 0 || fractionalBits > 60)
    throw new Error("Fixed-point fractional bits must be an integer in [0,60]");
  const negative = high.greaterThan(uint(0x7fffffff)).toVar();
  const lo = select(negative, uint(0).sub(low), low).toVar();
  const hi = select(
    negative,
    uint(0)
      .sub(high)
      .sub(select(low.equal(0), uint(0), uint(1))),
    high,
  ).toVar();
  const pair = vec2(0).toVar();
  for (const limb of [hi.shiftRight(16), hi.bitAnd(0xffff), lo.shiftRight(16), lo.bitAnd(0xffff)])
    pair.assign(addFloatPair(multiplyFloatPair(pair, float(65536)), vec2(float(limb), 0)));
  const scaled = multiplyFloatPair(pair, float(2 ** -fractionalBits)).toVar();
  return select(negative, scaled.negate(), scaled);
}
