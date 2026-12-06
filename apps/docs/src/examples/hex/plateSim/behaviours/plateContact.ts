import { If, atomicAdd, clamp, ivec3, max, min, round, select, uint } from "three/tsl";
import type { Node } from "three/webgpu";

/** Six symmetric components, each stored as an exact signed two-word integer. */
export const PLATE_CONTACT_WORDS = 12;
export const PLATE_CONTACT_AXIS_SCALE = 32767;

/** Unordered pair of distinct zero-based plate slots, packed without diagonal. */
export function plateContactPair(first: Node, second: Node) {
  const a = min(uint(first), uint(second)),
    b = max(uint(first), uint(second));
  return b.mul(b.sub(1)).div(2).add(a);
}

/**
 * Accumulate a dissipative rank-one angular contact tensor a*a^T.
 * For surface position r and unit sliding tangent t, a = r cross t.
 * Relative velocity along t is a dot (omega_i - omega_j). Multiplying this
 * tensor by that spin difference gives equal/opposite resisting torques.
 *
 * Quantize the axis, then form its integer outer product: rounding six tensor
 * components independently could invent a negative dissipative eigenvalue.
 * Two-word integer sums avoid float atomics and overflow at fine resolution.
 * Call only for distinct valid plate slots, with |axis component| <= 1.
 */
export function accumulatePlateContact(counters: Node, wordOffset: Node, axis: Node) {
  const scaled = ivec3(round(clamp(axis, -1, 1).mul(PLATE_CONTACT_AXIS_SCALE))).toVar();
  const components = [
    scaled.x.mul(scaled.x),
    scaled.x.mul(scaled.y),
    scaled.x.mul(scaled.z),
    scaled.y.mul(scaled.y),
    scaled.y.mul(scaled.z),
    scaled.z.mul(scaled.z),
  ];
  for (let k = 0; k < 6; k++) {
    const signed = components[k].toVar(),
      bits = uint(signed).toVar();
    const low = counters.element(wordOffset.add(k * 2));
    const before = atomicAdd(low, bits).toVar();
    const carry = uint(before.greaterThan(uint(0xffffffff).sub(bits))).toVar();
    const high = select(signed.lessThan(0), uint(0xffffffff), uint(0)).add(carry).toVar();
    If(high.notEqual(uint(0)), () => {
      atomicAdd(counters.element(wordOffset.add(k * 2 + 1)), high);
    });
  }
}
