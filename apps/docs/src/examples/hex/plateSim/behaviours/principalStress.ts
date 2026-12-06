import { atan, cos, cross, dot, float, max, select, sin, sqrt, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Principal values/direction of a symmetric membrane stress projected onto
 * the plane normal to center. Returns N/m. A zero center has no defined plane;
 * valid is false rather than inventing a fracture orientation for a global shell. */
export function principalStress(center: Node, rows: [Node, Node, Node]) {
  const norm = center.length().toVar();
  const normal = center.div(max(norm, 1e-20)).toVar();
  // Choose the least parallel Cartesian axis to form a stable orthonormal frame.
  const reference = select(
    normal.x.abs().lessThanEqual(normal.y.abs()).and(normal.x.abs().lessThanEqual(normal.z.abs())),
    vec3(1, 0, 0),
    select(normal.y.abs().lessThanEqual(normal.z.abs()), vec3(0, 1, 0), vec3(0, 0, 1)),
  );
  const crossAxis = cross(normal, reference).toVar();
  const e0 = crossAxis.div(max(crossAxis.length(), 1e-20)).toVar();
  const e1 = cross(normal, e0).toVar();
  const apply = (v: Node) => vec3(dot(rows[0], v), dot(rows[1], v), dot(rows[2], v));
  const a = dot(e0, apply(e0)).toVar(),
    b = dot(e0, apply(e1)).toVar(),
    d = dot(e1, apply(e1)).toVar();
  const half = a.sub(d).mul(0.5).toVar();
  const radius = sqrt(half.mul(half).add(b.mul(b))).toVar();
  const mean = a.add(d).mul(0.5).toVar();
  const angle = atan(b.mul(2), select(radius.greaterThan(0), a.sub(d), float(1)))
    .mul(0.5)
    .toVar();
  return {
    maximum: mean.add(radius),
    minimum: mean.sub(radius),
    direction: e0.mul(cos(angle)).add(e1.mul(sin(angle))),
    // This is a numerical degeneracy bound, not a minimum physical plate size.
    valid: norm.greaterThan(float(1e-6)),
  };
}
