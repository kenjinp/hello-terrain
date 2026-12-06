import { cross, float, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "./pairedFloat";

/** Fixed float32 geometry shared by matrix-free action and cached stiffness.
 * Consumers must check valid before using the frame. Invalid geometry can
 * produce nonfinite intermediate coefficients, which must never be published. */
export function triangleMembraneFrame(position: [Node, Node, Node]) {
  const edge1 = position[1].sub(position[0]).toVar(),
    edge2 = position[2].sub(position[0]).toVar(),
    normalArea = cross(edge1, edge2).toVar(),
    twiceArea = normalArea.length().toVar(),
    length = edge1.length().toVar(),
    finite = (v: Node) => v.abs().lessThan(3.4028234e38),
    valid = finite(twiceArea)
      .and(twiceArea.greaterThan(0))
      .and(finite(length))
      .and(length.greaterThan(0))
      .toVar();
  for (const p of position) valid.andAssign(finite(p).all());
  const t = edge1.div(length).toVar(),
    normal = normalArea.div(twiceArea).toVar(),
    u = cross(normal, t).toVar(),
    x = edge2.dot(t).toVar(),
    y = twiceArea.div(length).toVar(),
    g1x = float(1).div(length).toVar(),
    g2y = float(1).div(y).toVar(),
    g1y = x.negate().mul(g1x).mul(g2y).toVar();
  return { t, u, g1x, g1y, g2y, area: twiceArea.mul(0.5), valid };
}

/** B times the supplied three nodal velocities. Keeping both difference
 * contributions separate is essential at corner zero: rounding g1+g2 first
 * would define a different matrix. No force, material law or power is added. */
export function triangleMembraneStrain(
  frame: ReturnType<typeof triangleMembraneFrame>,
  high: [Node, Node, Node],
  low: [Node, Node, Node],
) {
  const axes = ["x", "y", "z"] as const,
    add = (a: Node, b: Node) => addFloatPair(a, b).toVar(),
    mul = (a: Node, b: Node) => multiplyFloatPair(a, b).toVar(),
    dot = (v: Node[], direction: Node) =>
      v.reduce<Node>((sum, component, k) => add(sum, mul(component, direction[axes[k]])), vec2(0)),
    first = axes.map((axis) =>
      add(vec2(high[1][axis], low[1][axis]), vec2(high[0][axis], low[0][axis]).negate()),
    ),
    second = axes.map((axis) =>
      add(vec2(high[2][axis], low[2][axis]), vec2(high[0][axis], low[0][axis]).negate()),
    ),
    firstT = dot(first, frame.t).toVar(),
    firstU = dot(first, frame.u).toVar(),
    secondT = dot(second, frame.t).toVar(),
    secondU = dot(second, frame.u).toVar(),
    ux = mul(firstT, frame.g1x),
    vx = mul(firstU, frame.g1x),
    uy = add(mul(firstT, frame.g1y), mul(secondT, frame.g2y)),
    vy = add(mul(firstU, frame.g1y), mul(secondU, frame.g2y)),
    shear = mul(add(uy, vx), float(0.5));
  return { ux, vy, shear };
}
