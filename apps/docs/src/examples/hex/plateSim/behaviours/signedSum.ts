import { If, atomicAdd, float, select, uint } from "three/tsl";
import type { Node } from "three/webgpu";

/** Add a signed two-word integer. Addition is exact modulo 2^64; callers
 * bound their physical sums to the signed 64-bit range. */
export function addWideInteger(counters: Node, offset: Node, low: Node, high: Node) {
  const bits = uint(low).toVar();
  const before = atomicAdd(counters.element(offset), bits).toVar();
  const carry = uint(before.greaterThan(uint(0xffffffff).sub(bits))).toVar();
  const upper = uint(high).add(carry).toVar();
  If(upper.notEqual(uint(0)), () => atomicAdd(counters.element(offset.add(1)), upper));
}

/** Sign-extend a signed 32-bit integer before accumulation. */
export function addSignedInteger(counters: Node, offset: Node, value: Node) {
  const signed = value.toVar();
  addWideInteger(
    counters,
    offset,
    uint(signed),
    select(signed.lessThan(0), uint(0xffffffff), uint(0)),
  );
}

/** Convert the magnitude before float conversion, preserving small negative
 * sums that would disappear in a float32 subtraction near 2^32. */
export function signedIntegerToFloat(low: Node, high: Node) {
  const negative = high.greaterThan(uint(0x7fffffff)).toVar();
  const magnitudeLow = select(negative, uint(0).sub(low), low).toVar();
  const magnitudeHigh = select(
    negative,
    uint(0)
      .sub(high)
      .sub(select(low.equal(0), uint(0), uint(1))),
    high,
  ).toVar();
  return float(magnitudeHigh)
    .mul(4294967296)
    .add(float(magnitudeLow))
    .mul(select(negative, float(-1), float(1)));
}
