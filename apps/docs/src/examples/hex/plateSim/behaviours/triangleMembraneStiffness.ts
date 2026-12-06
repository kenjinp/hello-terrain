import { If, float, select, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair, multiplyFloatPairs } from "./pairedFloat";
import { triangleMembraneFrame, triangleMembraneStrain } from "./triangleMembraneStrain";

/** One 2x2 block of B^T W B, retaining paired coefficients. The row/column
 * bases are supplied world vectors at their respective triangle corners.
 * This is the existing Newtonian membrane law assembled once, not a new law.
 * Off-diagonal global blocks can be stored once and transposed on reverse use. */
export function triangleMembraneStiffness(
  position: [Node, Node, Node],
  rowCorner: Node,
  columnCorner: Node,
  rowBasis: [Node, Node],
  columnBasis: [Node, Node],
  etaH: Node,
) {
  const frame = triangleMembraneFrame(position),
    valid = frame.valid
      .and(etaH.greaterThanEqual(0))
      .and(etaH.lessThan(3.4028234e38))
      .and(rowCorner.lessThan(3))
      .and(columnCorner.lessThan(3))
      .toVar(),
    block = Array.from({ length: 4 }, () => vec2(0).toVar()),
    area = float(0).toVar();
  for (const basis of [...rowBasis, ...columnBasis])
    valid.andAssign(basis.abs().lessThan(3.4028234e38).all());
  If(valid, () => {
    const column = (corner: Node, basis: Node) =>
        triangleMembraneStrain(
          frame,
          [0, 1, 2].map((k) => select(corner.equal(k), basis, vec3(0))) as [Node, Node, Node],
          [vec3(0), vec3(0), vec3(0)],
        ),
      rows = rowBasis.map((basis) => column(rowCorner, basis)),
      columns = columnBasis.map((basis) => column(columnCorner, basis)),
      weight = etaH.mul(frame.area).mul(2).toVar(),
      add = (a: Node, b: Node) => addFloatPair(a, b).toVar(),
      mul = (a: Node, b: Node) => multiplyFloatPairs(a, b).toVar();
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        const a = rows[i],
          b = columns[j],
          product = add(
            add(
              multiplyFloatPair(mul(a.ux, b.ux), float(2)),
              multiplyFloatPair(mul(a.vy, b.vy), float(2)),
            ),
            add(
              add(mul(a.ux, b.vy), mul(a.vy, b.ux)),
              multiplyFloatPair(mul(a.shear, b.shear), float(2)),
            ),
          ),
          coefficient = multiplyFloatPair(product, weight).toVar();
        valid.andAssign(coefficient.abs().lessThan(3.4028234e38).all());
        block[2 * i + j].assign(coefficient);
      }
    area.assign(frame.area);
  });
  return { block, area, valid };
}
