import { cross, float, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Exact averages on an equal-area spherical cell cap, including the point
 * limit. Rates use the same five trace-free modes as sphericalMembrane.
 * These are geometric weights, not viscosity, thickness, area or rate factors. */
export function membraneCapWeights(solidAngle: number) {
  if (!Number.isFinite(solidAngle) || solidAngle < 0 || solidAngle > 4 * Math.PI)
    throw new Error("Membrane cap solid angle must be in [0,4pi]");
  const q = solidAngle / (2 * Math.PI);
  const rotationTangent = 1 - q / 2 + (q * q) / 6;
  const crossWeight = 1 - 1.5 * q + 0.5 * q * q;
  // Complete the coupled tangential rotation/deformation square. Expanding
  // then subtracting B^2 would lose this O(q^2) positive weak mode at L8/9.
  const tangentRemainder =
    (q * q * (25 + q * (-40 + q * (26 + q * (-8 + q))))) / (15 * rotationTangent);
  return {
    rotationTangent,
    rotationNormal: q * (1 - q / 3),
    rotationDeformation: crossWeight / rotationTangent,
    deformationTangent: tangentRemainder,
    deformationNormal: q * (2.25 + q * (-3.75 + q * (2.25 - 0.45 * q))),
    deformationShear: q * (0.5 + q * (-0.5 + q * (0.25 - 0.05 * q))),
    strainNormal: 13.5 + q * (-40.5 + q * (55.5 + q * (-31.5 + 6.3 * q))),
    strainTangent: q * (29 + q * (-47 + q * (28 - 5.6 * q))),
    strainShear: 1 + q * (-1 + q * (5 + q * (-3.5 + 0.7 * q))),
  };
}

export type MembraneCapMode = { rotation: Node; rate: [Node, Node, Node] };

/** Surface averages of v_a·v_b/R² and D_a:D_b+tr(D_a)tr(D_b), for
 * v/R=omega×r+(I-rrᵀ)E r. Decompose E into its normal scalar, tangent vector
 * and trace-free tangent tensor about the unit cap normal. Axisymmetry makes
 * these orthogonal; only tangent rotation and tangent E couple under drag.
 * Every diagonal term is a positive weighted square. No eigenvalue clamp or
 * regularizing floor is used. Callers supply symmetric finite E and unit n.
 * This evaluates geometry only; it does not solve force balance or fracture. */
export function membraneCapProducts(
  n: Node,
  first: MembraneCapMode,
  second: MembraneCapMode,
  weights: ReturnType<typeof membraneCapWeights>,
) {
  const decompose = ({ rotation, rate }: MembraneCapMode) => {
    const mean = rate[0].x.add(rate[1].y).add(rate[2].z).div(3).toVar();
    const rows = rate.map((row, k) =>
      row.sub(vec3(k === 0 ? mean : 0, k === 1 ? mean : 0, k === 2 ? mean : 0)).toVar(),
    );
    const en = vec3(rows[0].dot(n), rows[1].dot(n), rows[2].dot(n)).toVar();
    const normal = n.dot(en).toVar(),
      tangent = en.sub(n.mul(normal)).toVar();
    const coordinates = [n.x, n.y, n.z],
      products = [en.x, en.y, en.z];
    const shear = rows.map((row, k) =>
      row
        .sub(n.mul(products[k]))
        .sub(en.mul(coordinates[k]))
        .add(n.mul(normal.mul(coordinates[k]).mul(0.5)))
        .add(
          vec3(
            k === 0 ? normal.mul(0.5) : 0,
            k === 1 ? normal.mul(0.5) : 0,
            k === 2 ? normal.mul(0.5) : 0,
          ),
        )
        .toVar(),
    );
    return {
      normal,
      tangent,
      shear,
      rotationNormal: rotation.dot(n).toVar(),
      coupled: cross(rotation, n).add(tangent.mul(weights.rotationDeformation)).toVar(),
    };
  };
  const a = decompose(first),
    b = first === second ? a : decompose(second);
  const normal = a.normal.mul(b.normal).toVar(),
    tangent = a.tangent.dot(b.tangent).toVar();
  const shear = a.shear
    .reduce<Node>((sum, row, k) => sum.add(row.dot(b.shear[k])), float(0))
    .toVar();
  return {
    basal: a.coupled
      .dot(b.coupled)
      .mul(weights.rotationTangent)
      .add(a.rotationNormal.mul(b.rotationNormal).mul(weights.rotationNormal))
      .add(tangent.mul(weights.deformationTangent))
      .add(normal.mul(weights.deformationNormal))
      .add(shear.mul(weights.deformationShear)),
    membrane: normal
      .mul(weights.strainNormal)
      .add(tangent.mul(weights.strainTangent))
      .add(shear.mul(weights.strainShear)),
  };
}
