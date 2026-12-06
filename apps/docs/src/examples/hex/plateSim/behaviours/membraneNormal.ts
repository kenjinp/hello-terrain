import { cross, float, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import type { membraneEdgeGeometry } from "./membraneEdge";
import { addFloatPair, multiplyFloatPair, multiplyFloatPairs } from "./pairedFloat";

/** Normal velocity on a great-circle edge is U*cos(s)+V*sin(s), for
 * r=m*cos(s)+t*sin(s). The constant edge conormal is perpendicular to r, so
 * projection of E*r onto the tangent plane does not change its normal speed. */
export function membraneNormalMode(
  edge: ReturnType<typeof membraneEdgeGeometry>,
  rotation: Node,
  rate: [Node, Node, Node],
) {
  const gauge = rate[0].x.add(rate[1].y).add(rate[2].z).div(3).toVar();
  const rows = rate.map((row, k) =>
    row.sub(vec3(k === 0 ? gauge : 0, k === 1 ? gauge : 0, k === 2 ? gauge : 0)).toVar(),
  );
  const velocity = (at: Node) => {
    const er = vec3(rows[0].dot(at), rows[1].dot(at), rows[2].dot(at)).toVar();
    return addFloatPair(
      vec2(cross(rotation, at).dot(edge.normal), 0),
      vec2(er.dot(edge.normal), 0),
    ).toVar();
  };
  return { cosine: velocity(edge.middle), sine: velocity(edge.tangent) };
}

/** Integral of normal velocity products, in radians. A thin incompressible
 * Newtonian strip with width w and thickness H has resistance 4*eta*H/w
 * to normal velocity jumps and eta*H/w to tangential jumps: Dnn=un/w,
 * Dzz=-Dnn and Dnt=ut/(2w), giving 2*eta*H*(D:D)=eta*H*(4un²+ut²)/w².
 * This is a plane-stress viscous strip approximation, not a cohesive law.
 * It follows from the thin-sheet constitutive equations B1–B2 of Lamb (2015):
 * https://academic.oup.com/gji/article/201/2/552/570539
 *
 * Multiply this integral by 4*(eta_b/eta_a)*H*h*R/(w*A_cell) for that strip's
 * dimensionless normal resistance. The caller supplies its material inputs.
 * Paired (1-sinc(theta))/2 retains the positive theta³ weak normal mode;
 * subtracting single-precision numbers near one would erase it. */
export function membraneNormalProduct(
  edge: ReturnType<typeof membraneEdgeGeometry>,
  first: ReturnType<typeof membraneNormalMode>,
  second: ReturnType<typeof membraneNormalMode>,
) {
  const cosineWeight = multiplyFloatPair(
      addFloatPair(vec2(1, 0), edge.meanCosine),
      float(0.5),
    ).toVar(),
    sineWeight = multiplyFloatPair(
      addFloatPair(vec2(1, 0), edge.meanCosine.negate()),
      float(0.5),
    ).toVar();
  return multiplyFloatPair(
    addFloatPair(
      multiplyFloatPairs(multiplyFloatPairs(first.cosine, second.cosine), cosineWeight),
      multiplyFloatPairs(multiplyFloatPairs(first.sine, second.sine), sineWeight),
    ),
    edge.angle,
  );
}
