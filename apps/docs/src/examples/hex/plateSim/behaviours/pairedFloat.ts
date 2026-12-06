import { floatBitsToUint, uint, uintBitsToFloat, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Add normalized (high, low) float32 pairs without discarding sub-ulp changes. */
export function addFloatPair(a: Node, b: Node) {
  const sum = a.x.add(b.x).toVar(),
    carry = sum.sub(a.x).toVar();
  const error = a.x.sub(sum.sub(carry)).add(b.x.sub(carry)).add(a.y).add(b.y).toVar();
  const high = sum.add(error).toVar();
  return vec2(high, error.sub(high.sub(sum)));
}

/** Split-significand product; does not assume fused-multiply-add precision. */
export function multiplyFloatPair(value: Node, factor: Node) {
  const highA = uintBitsToFloat(floatBitsToUint(value.x).bitAnd(uint(0xfffff000))).toVar();
  const highB = uintBitsToFloat(floatBitsToUint(factor).bitAnd(uint(0xfffff000))).toVar();
  const lowA = value.x.sub(highA).toVar(),
    lowB = factor.sub(highB).toVar();
  const product = value.x.mul(factor).toVar();
  const error = highA
    .mul(highB)
    .sub(product)
    .add(highA.mul(lowB))
    .add(lowA.mul(highB))
    .add(lowA.mul(lowB))
    .add(value.y.mul(factor))
    .toVar();
  return addFloatPair(vec2(product, 0), vec2(error, 0));
}

/** Product of two normalized pairs, retaining both low components. */
export function multiplyFloatPairs(a: Node, b: Node) {
  return addFloatPair(multiplyFloatPair(a, b.x), multiplyFloatPair(a, b.y));
}

/** Quotient with a compensated remainder correction. The caller supplies a
 * finite nonzero denominator and keeps intermediate products in float range. */
export function divideFloatPairs(a: Node, b: Node) {
  const first = a.x.div(b.x).toVar();
  const remainder = addFloatPair(a, multiplyFloatPair(b, first).negate()).toVar();
  const second = remainder.x.add(remainder.y).div(b.x).toVar();
  return addFloatPair(vec2(first, 0), vec2(second, 0));
}
