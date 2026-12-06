import { If, cross, float, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Constant-strain element's compatible pressure load, nodal basal drag and
 * central material-volume flux. Positions/velocities share a length/time
 * system. Pressure is vertically integrated excess pressure; basal is drag
 * per area. On a unit sphere with angular velocities, scale physical basal
 * drag by R², consistent with triangleMembrane's eta*H coefficient.
 *
 * P1 pressure has constant grad(p). Each node receives -A*grad(p)/3.
 * A lumped basal term gives beta_i*A*v_i/3 and nonnegative dissipated power.
 * Flux i->j is A/3 * mean(v) dot (grad(N_j)-grad(N_i)); one signed value per
 * edge guarantees equal and opposite transfer. Pressure work is exactly
 * sum_edges (p_i-p_j)*flux_ij in real arithmetic. Constant pressure has zero
 * load before multiplication, so no absolute pressure gauge enters the solve.
 *
 * Flux transports volume per time for a unit column. A material mover must
 * multiply the same paired face flux by its reconstructed/upwind column; these
 * signed central fluxes alone are not a positivity-preserving density update.
 * Spherical composition projects velocities and actions at each node. This
 * is a facet discretization, not an exact spherical rigid-motion interpolant.
 */
export function triangleMembraneLoads(
  position: [Node, Node, Node],
  velocity: [Node, Node, Node],
  pressure: Node,
  basal: Node,
) {
  const finite = (v: Node) => v.abs().lessThan(3.4028234e38),
    first = position[1].sub(position[0]).toVar(),
    second = position[2].sub(position[0]).toVar(),
    normalArea = cross(first, second).toVar(),
    twiceArea = normalArea.length().toVar(),
    valid = finite(twiceArea)
      .and(twiceArea.greaterThan(0))
      .and(basal.greaterThanEqual(0).all())
      .toVar(),
    pressureAction = vec3(0).toVar(),
    flux = vec3(0).toVar(),
    basalPower = float(0).toVar(),
    area = float(0).toVar(),
    basalAction: [Node, Node, Node] = [vec3(0).toVar(), vec3(0).toVar(), vec3(0).toVar()];
  for (const field of [...position, ...velocity, pressure, basal])
    for (const axis of ["x", "y", "z"] as const) valid.andAssign(finite(field[axis]));
  If(valid, () => {
    const normal = normalArea.div(twiceArea).toVar(),
      g1 = cross(second, normal).div(twiceArea).toVar(),
      g2 = cross(normal, first).div(twiceArea).toVar(),
      g0 = g1.add(g2).negate().toVar(),
      measure = twiceArea.mul(0.5).toVar(),
      lumped = measure.div(3).toVar(),
      gradient = g1
        .mul(pressure.y.sub(pressure.x))
        .add(g2.mul(pressure.z.sub(pressure.x)))
        .toVar(),
      load = gradient.mul(lumped.negate()).toVar(),
      meanVelocity = velocity[0].add(velocity[1]).add(velocity[2]).div(3).toVar(),
      exchange = vec3(
        meanVelocity.dot(g1.sub(g0)),
        meanVelocity.dot(g2.sub(g1)),
        meanVelocity.dot(g0.sub(g2)),
      )
        .mul(lumped)
        .toVar(),
      resistance = velocity.map((v, k) =>
        v
          .mul(basal[(["x", "y", "z"] as const)[k]])
          .mul(lumped)
          .toVar(),
      ),
      power = resistance.reduce<Node>((sum, f, k) => sum.add(f.dot(velocity[k])), float(0)).toVar();
    for (const field of [load, exchange, ...resistance])
      for (const axis of ["x", "y", "z"] as const) valid.andAssign(finite(field[axis]));
    valid.andAssign(finite(power));
    If(valid, () => {
      pressureAction.assign(load);
      flux.assign(exchange);
      area.assign(measure);
      basalPower.assign(power);
      for (let k = 0; k < 3; k++) basalAction[k].assign(resistance[k]);
    });
  });
  return { pressureAction, basalAction, basalPower, flux, area, valid };
}
