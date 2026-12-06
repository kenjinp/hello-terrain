import { clamp, float, floor, uint } from "three/tsl";
import type { Node } from "three/webgpu";

/**
 * Boundary metadata fits exactly in a Float32 integer, preserving the
 * existing three-record layout and the eight-storage-binding limit.
 * Bits 0..2: cause; bit 3: current overlap; bits 4..14: trench distance in
 * km; bits 15..23: closing speed in 0.4 km/Myr units. Distance 2047 means
 * no nearby active trench. Push direction remains in tag.yz.
 */
export const CAUSE_LOWER_SLAB = 4;
export const CAUSE_RIFT = 5;
export const NO_TRENCH_KM = 2047;
export const tagCause = (word: Node) => uint(word).bitAnd(uint(7));
export const tagFresh = (word: Node) => uint(word).bitAnd(uint(8)).notEqual(0);
export const tagDistance = (word: Node) => float(uint(word).shiftRight(uint(4)).bitAnd(uint(2047)));
export const tagClosing = (word: Node) =>
  float(uint(word).shiftRight(uint(15)).bitAnd(uint(511))).mul(0.4);
export const settleTagWord = (word: Node) => float(uint(word).bitAnd(uint(0xfffff7)));

export function boundaryTag(cause: Node, fresh: Node, distance: Node, closing: Node) {
  return float(
    uint(cause)
      .bitAnd(uint(7))
      .add(uint(fresh).mul(uint(8)))
      .add(uint(floor(clamp(distance, 0, NO_TRENCH_KM).add(0.5))).shiftLeft(uint(4)))
      .add(uint(floor(clamp(closing.div(0.4), 0, 511).add(0.5))).shiftLeft(uint(15))),
  );
}

export const tagCauseCpu = (word: number) => Math.round(word) & 7;
export const tagFreshCpu = (word: number) => (Math.round(word) & 8) !== 0;
export const tagDistanceCpu = (word: number) => (Math.round(word) >>> 4) & 2047;
export const tagClosingCpu = (word: number) => ((Math.round(word) >>> 15) & 511) * 0.4;
