import { If, cross, dot, float, int, ivec2, normalize, uint } from "three/tsl";
import type { Node } from "three/webgpu";
import { createPlateGeometry } from "../geometry";
import { triangleVertex } from "./triangleVertex";

/** Recover the oriented dual face from a compact slot*6+direction edge ID.
 * Vertex construction and geometric neighbor ordering match conservative
 * transport, including square cells and folded seams. Valid distinct edge IDs
 * come from plateEdgeList; this helper does not validate arbitrary IDs. */
export function createPlateEdgeGeometry(level: number) {
  const n = 2 ** level,
    width = 2 * n + 1,
    geometry = createPlateGeometry(level);
  const slotOf = (cell: Node) =>
    uint(cell.y.add(n))
      .mul(width)
      .add(uint(cell.x.add(n)));
  return (encoded: Node) => {
    const slot = encoded.div(6).toVar(),
      side = encoded.mod(6).toVar();
    const cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
    const center = geometry.center(cell).toVar(),
      neighbor = geometry.neighbor(cell, int(side)).toVar();
    const otherSlot = slotOf(neighbor.xy).toVar(),
      otherCenter = geometry.center(neighbor.xy).toVar();
    const edge = otherCenter.sub(center).toVar(),
      direction = normalize(edge).toVar();
    const before = center.toVar(),
      after = center.toVar(),
      beforeSlot = slot.toVar(),
      afterSlot = slot.toVar(),
      beforeScore = float(-2).toVar(),
      afterScore = float(-2).toVar();
    for (let k = 0; k < 6; k++) {
      const beside = geometry.neighbor(cell, int(k)).toVar(),
        at = geometry.center(beside.xy).toVar(),
        offset = at.sub(center).toVar();
      const score = dot(direction, normalize(offset)).toVar(),
        sign = dot(cross(edge, offset), center).toVar();
      If(
        side
          .notEqual(k)
          .and(beside.z.equal(1))
          .and(sign.greaterThan(0))
          .and(score.greaterThan(afterScore)),
        () => {
          after.assign(at);
          afterSlot.assign(slotOf(beside.xy));
          afterScore.assign(score);
        },
      );
      If(
        side
          .notEqual(k)
          .and(beside.z.equal(1))
          .and(sign.lessThan(0))
          .and(score.greaterThan(beforeScore)),
        () => {
          before.assign(at);
          beforeSlot.assign(slotOf(beside.xy));
          beforeScore.assign(score);
        },
      );
    }
    return {
      slot,
      otherSlot,
      center,
      otherCenter,
      before: triangleVertex(slot, center, otherSlot, otherCenter, beforeSlot, before).toVar(),
      after: triangleVertex(slot, center, otherSlot, otherCenter, afterSlot, after).toVar(),
    };
  };
}
