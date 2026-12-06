import { Fn, If, cross, float, instanceIndex, select, storage, uint, vec2, vec4 } from "three/tsl";
import { StorageBufferAttribute, type ComputeNode, type Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { createPlateTriangleMesh } from "./plateTriangleMesh";
import { plateTangentFrame } from "./plateMembranePairedOperator";

/** Experimental additive multilevel inverse, sum_l P_l D_l^-1 P_l^T.
 * This changes only the numerical search direction, never the physical matrix.
 * Transfers interpolate world tangent vectors at nested grid vertices/edges;
 * restriction uses the transpose of the very same rounded 2x2 coefficients.
 * Each D is positive and scalar in the node's tangent plane. The finest D is
 * half the nodal stiffness trace. Coarser viscous diagonals use the 2D scaling
 * (one quarter of restricted fine diagonals); basal mass is restricted without
 * that factor. This is a BPX-style approximation, not a Galerkin coarse solve.
 * Meshes, coefficients, all restrictions and corrections remain on the GPU.
 */
export function createPlateMembraneMultilevel(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  residual: (slot: Node) => Node;
  etaH: (a: Node, b: Node, c: Node) => Node;
  basal: (slot: Node) => Node;
}) {
  const { mesh } = options,
    meshes = Array.from({ length: mesh.level + 1 }, (_, l) =>
      l === mesh.level ? mesh : createPlateTriangleMesh(l),
    ),
    offsets: number[] = [];
  let slots = 0;
  for (const m of meshes) {
    offsets.push(slots);
    slots += m.slots;
  }
  // Each level stores restricted residual, accumulated correction and its
  // two diagonal contributions. Inactive folded-grid duplicates stay zero.
  const attribute = new StorageBufferAttribute(new Float32Array(slots * 12), 4),
    data = storage(attribute, "vec4", slots * 3),
    at = (l: number, slot: Node, row: number) => data.element(slot.add(offsets[l]).mul(3).add(row)),
    packedAdd = (a: Node, b: Node) => vec4(addFloatPair(a.xy, b.xy), addFloatPair(a.zw, b.zw)),
    transform = (fine: Node, coarse: Node, v: Node, weight: Node, transpose: boolean) => {
      const f = plateTangentFrame(fine),
        c = plateTangentFrame(coarse),
        a = f.t.dot(c.t).mul(weight).toVar(),
        b = f.t.dot(c.u).mul(weight).toVar(),
        d = f.u.dot(c.t).mul(weight).toVar(),
        e = f.u.dot(c.u).mul(weight).toVar();
      return vec4(
        addFloatPair(multiplyFloatPair(v.xy, a), multiplyFloatPair(v.zw, transpose ? d : b)),
        addFloatPair(multiplyFloatPair(v.xy, transpose ? b : d), multiplyFloatPair(v.zw, e)),
      );
    },
    // Width is odd and the signed grid radius is even at every fine level.
    // Thus even array coordinates identify old vertices, including folds.
    even = (slot: Node, width: number) =>
      slot.mod(width).mod(2).equal(0).and(slot.div(width).mod(2).equal(0)),
    coarseSlot = (slot: Node, width: number) =>
      slot
        .div(width)
        .div(2)
        .mul((width + 1) / 2)
        .add(slot.mod(width).div(2)),
    fineSlot = (slot: Node, width: number) =>
      slot
        .div(width)
        .mul(2)
        .mul(2 * width - 1)
        .add(slot.mod(width).mul(2));
  const fineDiagonal = Fn(() => {
    const slot = uint(instanceIndex),
      diagonal = vec2(0).toVar();
    If(mesh.active(slot), () => {
      const { t, u } = plateTangentFrame(mesh.position(slot));
      for (let side = 0; side < 6; side++) {
        const pair = mesh.triangle(slot, side).toVar();
        If(pair.x.greaterThanEqual(0), () => {
          const a = uint(pair.x),
            b = uint(pair.y),
            first = slot.toVar(),
            second = a.toVar(),
            third = b.toVar(),
            corner = uint(0).toVar();
          If(a.lessThan(slot).and(a.lessThan(b)), () => {
            first.assign(a);
            second.assign(b);
            third.assign(slot);
            corner.assign(2);
          });
          If(b.lessThan(slot).and(b.lessThan(a)), () => {
            first.assign(b);
            second.assign(slot);
            third.assign(a);
            corner.assign(1);
          });
          const e1 = mesh.position(second).sub(mesh.position(first)).toVar(),
            e2 = mesh.position(third).sub(mesh.position(first)).toVar(),
            normalArea = cross(e1, e2).toVar(),
            twiceArea = normalArea.length().toVar(),
            length = e1.length().toVar(),
            ft = e1.div(length).toVar(),
            fu = cross(normalArea.div(twiceArea), ft).toVar(),
            gx = float(1).div(length).toVar(),
            gy2 = length.div(twiceArea).toVar(),
            gy1 = e2.dot(ft).negate().mul(gx).mul(gy2).toVar(),
            gradient = ft
              .mul(gx)
              .add(fu.mul(gy1.add(gy2)))
              .negate()
              .toVar();
          If(corner.equal(1), () => {
            gradient.assign(ft.mul(gx).add(fu.mul(gy1)));
          });
          If(corner.equal(2), () => {
            gradient.assign(fu.mul(gy2));
          });
          const trace = float(0).toVar();
          for (const basis of [t, u]) {
            trace.addAssign(
              gradient
                .dot(gradient)
                .mul(basis.dot(ft).pow(2).add(basis.dot(fu).pow(2)))
                .add(basis.dot(gradient).pow(2).mul(3)),
            );
          }
          diagonal.x.addAssign(
            options.etaH(first, second, third).mul(twiceArea).mul(0.25).mul(trace),
          );
          diagonal.y.addAssign(
            options
              .basal(slot)
              .mul(twiceArea)
              .div(12)
              .mul(t.dot(t).add(u.dot(u))),
          );
        });
      }
    });
    at(mesh.level, slot, 2).assign(
      vec4(diagonal, select(mesh.active(slot), float(1).div(diagonal.x.add(diagonal.y)), 0), 0),
    );
  })()
    .compute(mesh.slots)
    .setName("plateSimMultilevelFineDiagonal");
  const coefficientPasses: ComputeNode[] = [],
    restrictionPasses: ComputeNode[] = [],
    prolongationPasses: ComputeNode[] = [];
  for (let l = mesh.level - 1; l >= 0; l--) {
    const coarse = meshes[l],
      fine = meshes[l + 1],
      width = 2 * 2 ** l + 1;
    // A coarse vertex supports its fine copy and each adjacent edge midpoint.
    const visit = (slot: Node, callback: (child: Node, weight: Node) => void) => {
      const child = fineSlot(slot, width).toVar();
      callback(child, float(1));
      for (let side = 0; side < 6; side++) {
        const pair = fine.triangle(child, side).toVar();
        If(pair.x.greaterThanEqual(0), () => callback(uint(pair.x), float(0.5)));
      }
    };
    coefficientPasses.push(
      Fn(() => {
        const slot = uint(instanceIndex),
          diagonal = vec2(0).toVar();
        If(coarse.active(slot), () => {
          visit(slot, (child, weight) => {
            diagonal.addAssign(at(l + 1, child, 2).xy.mul(weight));
          });
        });
        const viscous = diagonal.x.mul(0.25).toVar();
        at(l, slot, 2).assign(
          vec4(
            viscous,
            diagonal.y,
            select(coarse.active(slot), float(1).div(viscous.add(diagonal.y)), 0),
            0,
          ),
        );
      })()
        .compute(coarse.slots)
        .setName(`plateSimMultilevelDiagonal${l}`),
    );
    restrictionPasses.push(
      Fn(() => {
        const slot = uint(instanceIndex),
          result = vec4(0).toVar();
        If(coarse.active(slot), () => {
          visit(slot, (child, weight) => {
            result.assign(
              packedAdd(
                result,
                transform(
                  fine.position(child),
                  coarse.position(slot),
                  at(l + 1, child, 0),
                  weight,
                  true,
                ),
              ),
            );
          });
        });
        at(l, slot, 0).assign(result);
      })()
        .compute(coarse.slots)
        .setName(`plateSimMultilevelRestrict${l}`),
    );
  }
  for (let l = 0; l <= mesh.level; l++) {
    const fine = meshes[l],
      width = 2 * 2 ** l + 1;
    prolongationPasses.push(
      Fn(() => {
        const slot = uint(instanceIndex),
          result = vec4(0).toVar();
        If(fine.active(slot), () => {
          const inverse = at(l, slot, 2).z,
            r = at(l, slot, 0);
          result.assign(vec4(multiplyFloatPair(r.xy, inverse), multiplyFloatPair(r.zw, inverse)));
          if (l > 0) {
            const coarse = meshes[l - 1];
            const addParent = (parent: Node, weight: Node) => {
              result.assign(
                packedAdd(
                  result,
                  transform(
                    fine.position(slot),
                    coarse.position(parent),
                    at(l - 1, parent, 1),
                    weight,
                    false,
                  ),
                ),
              );
            };
            If(even(slot, width), () => {
              addParent(coarseSlot(slot, width), float(1));
            }).Else(() => {
              for (let side = 0; side < 6; side++) {
                const pair = fine.triangle(slot, side).toVar(),
                  neighbor = uint(pair.x).toVar();
                If(pair.x.greaterThanEqual(0).and(even(neighbor, width)), () => {
                  addParent(coarseSlot(neighbor, width), float(0.5));
                });
              }
            });
          }
        });
        at(l, slot, 1).assign(result);
      })()
        .compute(fine.slots)
        .setName(`plateSimMultilevelProlong${l}`),
    );
  }
  const load = Fn(() => {
    const slot = uint(instanceIndex);
    at(mesh.level, slot, 0).assign(select(mesh.active(slot), options.residual(slot), vec4(0)));
  })()
    .compute(mesh.slots)
    .setName("plateSimMultilevelLoad");
  return {
    attribute,
    meshes,
    offsets,
    setup: [...meshes.slice(0, -1).flatMap((m) => m.passes), fineDiagonal, ...coefficientPasses],
    passes: [load, ...restrictionPasses, ...prolongationPasses],
    solution: (slot: Node) => at(mesh.level, slot, 1),
    bytes: attribute.array.byteLength + meshes.slice(0, -1).reduce((sum, m) => sum + m.bytes, 0),
    dispose() {
      for (const m of meshes.slice(0, -1)) m.dispose();
      for (const pass of [
        fineDiagonal,
        ...coefficientPasses,
        ...restrictionPasses,
        ...prolongationPasses,
        load,
      ])
        pass.dispose();
    },
  };
}
