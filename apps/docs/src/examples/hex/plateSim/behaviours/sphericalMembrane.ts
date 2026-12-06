import { cross, float, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Orthonormal trace-free symmetric modes, in fixed Cartesian coordinates.
 * Together with three rigid rotations these are the lowest spherical modes
 * that can deform a plate. They are a reduced basis, not a local fault mesh. */
export function sphericalMembraneBasis(mode: number): [number[], number[], number[]] {
  const a = 1 / Math.sqrt(2),
    b = 1 / Math.sqrt(6);
  switch (mode) {
    case 0:
      return [
        [a, 0, 0],
        [0, -a, 0],
        [0, 0, 0],
      ];
    case 1:
      return [
        [b, 0, 0],
        [0, b, 0],
        [0, 0, -2 * b],
      ];
    case 2:
      return [
        [0, a, 0],
        [a, 0, 0],
        [0, 0, 0],
      ];
    case 3:
      return [
        [0, 0, a],
        [0, 0, 0],
        [a, 0, 0],
      ];
    case 4:
      return [
        [0, 0, 0],
        [0, 0, a],
        [0, a, 0],
      ];
    default:
      throw new Error("Spherical membrane mode must be in [0,4]");
  }
}

/** Curved thin-sheet kinematics on a unit sphere.
 * For symmetric E, P=I-r*r^T, velocity/R = omega×r + P E r.
 * The covariant in-surface strain rate is D=P E P-(r^T E r)P.
 * All rates are per Myr; multiply angular velocity by R to obtain km/Myr.
 * An isotropic E is a null mode. No tangent plane at a plate centroid is used.
 * Incompressibility supplies vertical strain -trace(D), preserving volume.
 * This evaluates a given velocity field; it does not solve force balance or
 * select a fracture. Callers must provide unit r and a symmetric finite E. */
export function sphericalMembraneKinematics(r: Node, omega: Node, rate: [Node, Node, Node]) {
  // Remove the exact isotropic gauge before taking differences. The five
  // deformation modes already have zero trace, but other callers need not.
  const mean = rate[0].x.add(rate[1].y).add(rate[2].z).div(3).toVar();
  const rows = rate.map((row, k) =>
    row.sub(vec3(k === 0 ? mean : 0, k === 1 ? mean : 0, k === 2 ? mean : 0)).toVar(),
  );
  const er = vec3(rows[0].dot(r), rows[1].dot(r), rows[2].dot(r)).toVar(),
    radial = r.dot(er).toVar();
  const components = [r.x, r.y, r.z],
    products = [er.x, er.y, er.z];
  const strainRow = (k: number) =>
    rows[k]
      .sub(r.mul(products[k]))
      .sub(er.mul(components[k]))
      .add(r.mul(radial.mul(components[k]).mul(2)))
      .sub(vec3(k === 0 ? radial : 0, k === 1 ? radial : 0, k === 2 ? radial : 0))
      .toVar();
  const strain: [Node, Node, Node] = [strainRow(0), strainRow(1), strainRow(2)];
  const divergence = strain[0].x.add(strain[1].y).add(strain[2].z).toVar();
  const squaredStrain = strain.reduce((sum, row) => sum.add(row.dot(row)), float(0)).toVar();
  return {
    angularVelocity: cross(omega, r).add(er).sub(r.mul(radial)),
    strain,
    divergence,
    verticalStrain: divergence.negate(),
    /** For an incompressible Newtonian plane-stress sheet, power per area is
     * 2*eta*H*this / secondsPerMyr^2. Always nonnegative for eta,H >= 0. */
    dissipation: squaredStrain.add(divergence.mul(divergence)),
  };
}
