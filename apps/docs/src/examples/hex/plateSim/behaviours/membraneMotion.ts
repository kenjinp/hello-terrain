import { cross, float, normalize, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "./pairedFloat";

export type MembraneRate = [Node, Node, Node];

function mapRows(rows: MembraneRate, transform: (row: Node, index: number) => Node): MembraneRate {
  return [transform(rows[0], 0), transform(rows[1], 1), transform(rows[2], 2)];
}

function deviator(rate: MembraneRate): MembraneRate {
  const mean = rate[0].x.add(rate[1].y).add(rate[2].z).div(3).toVar();
  return mapRows(rate, (row, k) =>
    row.sub(vec3(k === 0 ? mean : 0, k === 1 ? mean : 0, k === 2 ? mean : 0)).toVar(),
  );
}

function pairedDot(a: Node, b: Node) {
  const sum = vec2(0).toVar();
  for (const axis of ["x", "y", "z"] as const)
    sum.assign(addFloatPair(sum, multiplyFloatPair(vec2(a[axis], 0), b[axis])));
  return sum;
}

/** Outward integrated angular-area flux for v/R=omega×r+(I-rr^T)E*r.
 * before×after points INWARD to the source cell, matching plateEdgeGeometry.
 * Divide by cell solid angle and multiply by Myr to obtain a volume-transport
 * fraction. No cell width, time step, column or target pattern enters here.
 *
 * On a great-circle face, integral(r ds)=chord*midpoint and the conormal is
 * constant. The rotation term is a difference of shared vertex potentials;
 * the deformation term is -cross(midpoint,after-before) dot E*midpoint.
 * This is the negative of the pressure virtual-work flux in membraneEdgeMode.
 * A canonical endpoint order makes paired subtraction identical at both sides
 * of a face, so reversal negates both words rather than only their sum. */
export function membraneFaceFlux(before: Node, after: Node, rotation: Node, rate: MembraneRate) {
  const forward = before.x
      .lessThan(after.x)
      .or(before.x.equal(after.x).and(before.y.lessThan(after.y)))
      .or(before.xy.equal(after.xy).all().and(before.z.lessThanEqual(after.z)))
      .toVar(),
    start = forward.select(before, after).toVar(),
    end = forward.select(after, before).toVar();
  const unit = normalize(start.add(end)).toVar(),
    middle = unit.add(unit.mul(float(1).sub(unit.dot(unit)).mul(0.5))).toVar(),
    conormalChord = cross(middle, end.sub(start)).toVar(),
    e = deviator(rate);
  const flux = addFloatPair(pairedDot(rotation, end), pairedDot(rotation, start).negate()).toVar();
  for (const [k, axis] of (["x", "y", "z"] as const).entries())
    flux.assign(
      addFloatPair(flux, multiplyFloatPair(pairedDot(e[k], middle), conormalChord[axis]).negate()),
    );
  return forward.select(flux, flux.negate());
}

/** A held eight-mode velocity is a normalized linear flow:
 * r(t)=M*r(0)/|M*r(0)|, M=exp(t*(skew(omega)+E)). Differentiation gives exactly
 * omega×r+(I-rr^T)E*r. This builder returns an eighth-order exponential map
 * only when ||t*A||_F <= 1/4. Its analytic Taylor remainder is then <1.4e-11;
 * float32 evaluation error dominates. The caller must reject invalid maps or
 * subdivide time on GPU; no clamping changes the physical velocity.
 *
 * Build once per plate/time interval and reuse the three rows for all parcels.
 * This does not select time steps, transport columns, evolve rheology or split
 * plates. Both positive and negative intervals are supported for backtracing. */
export function membraneFlowMap(rotation: Node, rate: MembraneRate, years: Node) {
  const e = deviator(rate);
  const a: MembraneRate = [
    e[0]
      .add(vec3(0, rotation.z.negate(), rotation.y))
      .mul(years)
      .toVar(),
    e[1]
      .add(vec3(rotation.z, 0, rotation.x.negate()))
      .mul(years)
      .toVar(),
    e[2]
      .add(vec3(rotation.y.negate(), rotation.x, 0))
      .mul(years)
      .toVar(),
  ];
  const normSquared = a.reduce<Node>((sum, row) => sum.add(row.dot(row)), float(0)).toVar();
  const identities: MembraneRate = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)];
  let rows = mapRows(identities, (row) => row.toVar());
  for (let order = 8; order >= 1; order--) {
    const next = mapRows(a, (row, k) =>
      identities[k]
        .add(rows[0].mul(row.x).add(rows[1].mul(row.y)).add(rows[2].mul(row.z)).div(order))
        .toVar(),
    );
    rows = next;
  }
  return {
    rows,
    determinant: rows[0].dot(cross(rows[1], rows[2])).toVar(),
    valid: normSquared
      .lessThanEqual(0.0625)
      .and(rotation.equal(rotation).all())
      .and(rate[0].equal(rate[0]).all())
      .and(rate[1].equal(rate[1]).all())
      .and(rate[2].equal(rate[2]).all())
      .and(years.equal(years)),
  };
}

/** Surface-area Jacobian of the actual represented linear map, det(M)/|Mr|^3.
 * The ideal trace-free exponential has det(M)=1. Using its measured determinant
 * also accounts for float32/map truncation in area diagnostics. A transported
 * material thickness follows h_new=h_old/J; finite-volume transport instead
 * conserves columns through the paired face fluxes without this local rescale. */
export function membraneMappedPosition(position: Node, map: ReturnType<typeof membraneFlowMap>) {
  const raw = vec3(
      map.rows[0].dot(position),
      map.rows[1].dot(position),
      map.rows[2].dot(position),
    ).toVar(),
    norm = raw.length().toVar();
  return { direction: raw.div(norm), areaScale: map.determinant.div(norm.mul(norm).mul(norm)) };
}
