import { normalize, select } from "three/tsl";
import type { Node } from "three/webgpu";

/**
 * Shared spherical dual vertex, summed in one order from all three cells.
 * Reordering floating additions per incident cell breaks the stream-function
 * cancellation around a cell and invents divergence under rigid rotation.
 */
export function triangleVertex(a: Node, atA: Node, b: Node, atB: Node, c: Node, atC: Node) {
  // Addition of the first pair is commutative for these finite coordinates;
  // only the last summand needs a canonical identity. Avoid a full sort.
  const aAfterB = a.greaterThan(b).toVar();
  const earlier = select(aAfterB, atB, atA).toVar();
  const later = select(aAfterB, atA, atB).toVar();
  const cLast = c.greaterThan(select(aAfterB, a, b)).toVar();
  return normalize(earlier.add(select(cLast, later, atC)).add(select(cLast, atC, later)));
}
