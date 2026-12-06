import { If, cross, float, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Constant-strain triangular viscous membrane, embedded in three dimensions.
 * Positions and velocities use one consistent length/time system; etaH is
 * viscosity times sheet thickness. The in-plane constitutive law is
 * N=2*etaH*(e+trace(e)*I), from 3D incompressibility with zero normal excess
 * stress. Power=2*etaH*area*(e:e+trace(e)^2); returned nodal actions are K*v,
 * i.e. minus the resisting forces. Their work equals that positive power.
 *
 * This is a local operator, not a force-balance solver or a rupture criterion.
 * It contains no basal drag, pressure, bending, inertia or material update.
 * Rigid translations/rotations have zero strain in exact arithmetic. An
 * assembled spherical solver must constrain its nodal velocities tangentially
 * and use a compatible material flux, rather than applying extra thinning.
 *
 * Batty et al. (2012), Discrete Viscous Sheets, equations3/5 and section3.2:
 * https://www.cs.columbia.edu/cg/DVS/DVS.pdf .
 */
export function triangleMembrane(
  position: [Node, Node, Node],
  velocity: [Node, Node, Node],
  etaH: Node,
) {
  const finite = (v: Node) => v.abs().lessThan(3.4028234e38),
    edge1 = position[1].sub(position[0]).toVar(),
    edge2 = position[2].sub(position[0]).toVar(),
    normalArea = cross(edge1, edge2).toVar(),
    twiceArea = normalArea.length().toVar(),
    length = edge1.length().toVar(),
    valid = finite(twiceArea)
      .and(twiceArea.greaterThan(0))
      .and(finite(length))
      .and(length.greaterThan(0))
      .and(finite(etaH))
      .and(etaH.greaterThanEqual(0))
      .toVar(),
    strain = vec3(0).toVar(),
    action1 = vec3(0).toVar(),
    action2 = vec3(0).toVar(),
    area = float(0).toVar(),
    power = float(0).toVar();
  for (const field of [...position, ...velocity])
    for (const k of ["x", "y", "z"] as const) valid.andAssign(finite(field[k]));
  If(valid, () => {
    const tangent = edge1.div(length).toVar(),
      normal = normalArea.div(twiceArea).toVar(),
      transverse = cross(normal, tangent).toVar(),
      x = edge2.dot(tangent).toVar(),
      y = twiceArea.div(length).toVar(),
      first = velocity[1].sub(velocity[0]).toVar(),
      second = velocity[2].sub(velocity[0]).toVar(),
      ux = first.dot(tangent).div(length).toVar(),
      vx = first.dot(transverse).div(length).toVar(),
      uy = second.dot(tangent).sub(x.mul(ux)).div(y).toVar(),
      vy = second.dot(transverse).sub(x.mul(vx)).div(y).toVar(),
      shear = uy.add(vx).mul(0.5).toVar(),
      measure = twiceArea.mul(0.5).toVar(),
      weight = etaH.mul(measure).mul(2).toVar(),
      xx = ux.mul(2).add(vy).mul(weight).toVar(),
      yy = ux.add(vy.mul(2)).mul(weight).toVar(),
      xy = shear.mul(weight).toVar(),
      g1x = float(1).div(length).toVar(),
      g2y = float(1).div(y).toVar(),
      g1y = x.negate().mul(g1x).mul(g2y).toVar(),
      a1 = tangent
        .mul(xx.mul(g1x).add(xy.mul(g1y)))
        .add(transverse.mul(xy.mul(g1x).add(yy.mul(g1y))))
        .toVar(),
      a2 = tangent.mul(xy).add(transverse.mul(yy)).mul(g2y).toVar(),
      dissipation = ux
        .mul(ux)
        .add(vy.mul(vy))
        .add(shear.mul(shear).mul(2))
        .add(ux.add(vy).mul(ux.add(vy)))
        .mul(weight)
        .toVar();
    for (const field of [a1, a2, a1.add(a2), vec3(ux, vy, shear)])
      for (const k of ["x", "y", "z"] as const) valid.andAssign(finite(field[k]));
    valid.andAssign(finite(dissipation));
    If(valid, () => {
      strain.assign(vec3(ux, vy, shear));
      action1.assign(a1);
      action2.assign(a2);
      area.assign(measure);
      power.assign(dissipation);
    });
  });
  return {
    strain,
    divergence: strain.x.add(strain.y),
    action: [action1.add(action2).negate(), action1, action2] as [Node, Node, Node],
    area,
    power,
    valid,
  };
}
