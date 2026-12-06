import { If, cross, float, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair, multiplyFloatPairs } from "./pairedFloat";

/** Same constant-strain law as triangleMembrane, with paired velocity, strain,
 * action and power arithmetic for iterative force solves. Geometry remains
 * float32 and defines a fixed linear element. Both B and B^T use the same
 * rounded gradient coefficients, so the represented operator is symmetric
 * positive semidefinite rather than two slightly different rounded formulas.
 * This retains velocity corrections below the high word's ulp; converting
 * high+low to one float before evaluating strain would discard them.
 */
export function triangleMembranePaired(
  position: [Node, Node, Node],
  high: [Node, Node, Node],
  low: [Node, Node, Node],
  etaH: Node,
  calculatePower = true,
) {
  const axes = ["x", "y", "z"] as const,
    finite = (v: Node) => v.abs().lessThan(3.4028234e38),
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
    strain = [vec2(0).toVar(), vec2(0).toVar(), vec2(0).toVar()],
    action = [0, 1, 2].map(() => [vec2(0).toVar(), vec2(0).toVar(), vec2(0).toVar()]),
    power = vec2(0).toVar(),
    area = float(0).toVar();
  for (const field of [...position, ...high, ...low])
    for (const axis of axes) valid.andAssign(finite(field[axis]));
  const add = (a: Node, b: Node) => addFloatPair(a, b).toVar(),
    mul = (a: Node, b: Node) => multiplyFloatPair(a, b).toVar(),
    product = (a: Node, b: Node) => multiplyFloatPairs(a, b).toVar(),
    dot = (v: Node[], direction: Node) =>
      v.reduce<Node>((sum, component, k) => add(sum, mul(component, direction[axes[k]])), vec2(0));
  If(valid, () => {
    const t = edge1.div(length).toVar(),
      normal = normalArea.div(twiceArea).toVar(),
      u = cross(normal, t).toVar(),
      x = edge2.dot(t).toVar(),
      y = twiceArea.div(length).toVar(),
      g1x = float(1).div(length).toVar(),
      g2y = float(1).div(y).toVar(),
      g1y = x.negate().mul(g1x).mul(g2y).toVar(),
      first = axes.map((axis) =>
        add(vec2(high[1][axis], low[1][axis]), vec2(high[0][axis], low[0][axis]).negate()),
      ),
      second = axes.map((axis) =>
        add(vec2(high[2][axis], low[2][axis]), vec2(high[0][axis], low[0][axis]).negate()),
      ),
      firstT = dot(first, t).toVar(),
      firstU = dot(first, u).toVar(),
      secondT = dot(second, t).toVar(),
      secondU = dot(second, u).toVar(),
      ux = mul(firstT, g1x),
      vx = mul(firstU, g1x),
      uy = add(mul(firstT, g1y), mul(secondT, g2y)),
      vy = add(mul(firstU, g1y), mul(secondU, g2y)),
      shear = mul(add(uy, vx), float(0.5)),
      measure = twiceArea.mul(0.5).toVar(),
      weight = etaH.mul(measure).mul(2).toVar(),
      xx = mul(add(mul(ux, float(2)), vy), weight),
      yy = mul(add(ux, mul(vy, float(2))), weight),
      xy = mul(shear, weight),
      firstX = add(mul(xx, g1x), mul(xy, g1y)),
      firstY = add(mul(xy, g1x), mul(yy, g1y)),
      secondX = mul(xy, g2y),
      secondY = mul(yy, g2y),
      a1 = axes.map((axis) => add(mul(firstX, t[axis]), mul(firstY, u[axis]))),
      a2 = axes.map((axis) => add(mul(secondX, t[axis]), mul(secondY, u[axis]))),
      a0 = a1.map((v, k) => add(v, a2[k]).negate()),
      divergence = add(ux, vy),
      dissipation = calculatePower
        ? mul(
            add(
              add(product(ux, ux), product(vy, vy)),
              add(mul(product(shear, shear), float(2)), product(divergence, divergence)),
            ),
            weight,
          )
        : vec2(0);
    for (const pair of [ux, vy, shear, ...a0, ...a1, ...a2, dissipation])
      valid.andAssign(finite(pair).all());
    If(valid, () => {
      for (let k = 0; k < 3; k++) {
        strain[k].assign([ux, vy, shear][k]);
        action[0][k].assign(a0[k]);
        action[1][k].assign(a1[k]);
        action[2][k].assign(a2[k]);
      }
      power.assign(dissipation);
      area.assign(measure);
    });
  });
  return {
    strain,
    divergence: addFloatPair(strain[0], strain[1]),
    action,
    power,
    area,
    valid,
    actionHigh: action.map((v) => vec3(v[0].x, v[1].x, v[2].x)),
    actionLow: action.map((v) => vec3(v[0].y, v[1].y, v[2].y)),
  };
}
