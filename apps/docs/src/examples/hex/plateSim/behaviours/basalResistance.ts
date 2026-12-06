import { vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Mean angular Couette resistance I-r*r^T over an equal-area spherical cap.
 * The cell normal is unit length and solidAngle is area/R² (steradians).
 * This cap approximation includes unresolved within-cell rotation resistance;
 * a one-cell plate has finite axial resistance without numerical drag padding.
 * q=1-cos(cap radius); <cos²(theta)> = 1-q+q²/3.
 */
export function sphericalCellResistance(normal: Node, solidAngle: number): [Node, Node, Node] {
  if (!Number.isFinite(solidAngle) || solidAngle <= 0 || solidAngle > 4 * Math.PI)
    throw new Error("Invalid spherical cell area");
  const q = solidAngle / (2 * Math.PI),
    radial = q - (q * q) / 3,
    tangential = 1 - 1.5 * q + 0.5 * q * q;
  const r = normal.toVar();
  // Cross-product form preserves positive semidefiniteness under small unit
  // vector roundoff; direct 1-r_z² subtraction loses the small axial term.
  const diagonal = vec3(
    r.y.mul(r.y).add(r.z.mul(r.z)),
    r.x.mul(r.x).add(r.z.mul(r.z)),
    r.x.mul(r.x).add(r.y.mul(r.y)),
  )
    .mul(tangential)
    .add(radial)
    .toVar();
  const off = vec3(r.x.mul(r.y), r.x.mul(r.z), r.y.mul(r.z)).mul(-tangential).toVar();
  return [
    vec3(diagonal.x, off.x, off.y),
    vec3(off.x, diagonal.y, off.z),
    vec3(off.y, off.z, diagonal.z),
  ];
}
