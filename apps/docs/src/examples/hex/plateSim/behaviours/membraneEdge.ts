import { If, asin, cross, float, normalize, sin, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair, multiplyFloatPairs } from "./pairedFloat";

/** Great-circle pressure geometry, oriented from before to after. The conormal
 * points along before×after. Endpoints are distinct unit vectors separated by
 * less than pi. This subset avoids computing unused resistance moments. */
export function membraneEdgePressureGeometry(before: Node, after: Node) {
  // Refine the approximate reciprocal-square-root normalization additively.
  // Multiplying by (1+correction) would round a half-ulp correction away.
  const unit = (v: Node) => {
    const n = normalize(v).toVar();
    return n.add(n.mul(float(1).sub(n.dot(n)).mul(0.5))).toVar();
  };
  const difference = after.sub(before).toVar(),
    chord = difference.length().toVar(),
    middle = unit(before.add(after)).toVar(),
    normal = unit(cross(middle, difference)).toVar();
  return { before, after, chord, middle, normal };
}

/** With r=m*cos(s)+t*sin(s), s in [-theta/2,theta/2], a mode's along-edge speed
 * is a+b*cos(2s)+c*sin(2s). Its variance is retained explicitly: directly
 * subtracting mean squares would lose the small finite-edge dissipation. */
export function membraneEdgeGeometry(before: Node, after: Node) {
  const frame = membraneEdgePressureGeometry(before, after),
    { chord, middle, normal } = frame,
    angle = asin(chord.mul(0.5)).mul(2).toVar(),
    initialTangent = normalize(cross(normal, middle)).toVar(),
    tangent = initialTangent
      .add(initialTangent.mul(float(1).sub(initialTangent.dot(initialTangent)).mul(0.5)))
      .toVar();
  const square = angle.mul(angle).toVar();
  const meanCosine = vec2(1, 0).toVar(),
    cosineVariance = float(0).toVar(),
    sineSquare = float(0).toVar();
  // Taylor polynomials on [0,2] retain positive small variances without a
  // subtraction of order-one values. The omitted term is <3e-10 at theta=2.
  const polynomial = (coefficients: number[]) =>
    coefficients
      .slice(0, -1)
      .reverse()
      .reduce<Node>((sum, c) => sum.mul(square).add(c), float(coefficients.at(-1)!));
  If(square.lessThan(4), () => {
    meanCosine.assign(
      addFloatPair(
        vec2(1, 0),
        vec2(
          square.mul(
            polynomial([
              -0.16666666666666666, 0.008333333333333333, -0.0001984126984126984,
              2.7557319223985893e-6, -2.505210838544172e-8, 1.6059043836821613e-10,
              -7.647163731819816e-13, 2.8114572543455206e-15,
            ]),
          ),
          0,
        ),
      ),
    );
    sineSquare.assign(
      square.mul(
        polynomial([
          0.3333333333333333, -0.06666666666666667, 0.006349206349206349, -0.0003527336860670194,
          1.282667949334616e-5, -3.2888921777810664e-7, 6.264556529106794e-9,
          -9.212583131039402e-11, 1.0774951030455441e-12, -1.0261858124243278e-14,
        ]),
      ),
    );
    cosineVariance.assign(
      square
        .mul(square)
        .mul(
          polynomial([
            0.022222222222222223, -0.0031746031746031746, 0.00021164021164021165,
            -8.551119662230774e-6, 2.3492086984150475e-7, -4.698417396830095e-9,
            7.165342435252869e-11, -8.619960824364353e-13, 8.396065738017227e-15,
          ]),
        ),
    );
  }).Else(() => {
    meanCosine.assign(vec2(sin(angle).div(angle), 0));
    const cosineSquare = sin(angle.mul(2)).div(angle.mul(2)).add(1).mul(0.5).toVar();
    sineSquare.assign(float(1).sub(cosineSquare));
    cosineVariance.assign(cosineSquare.sub(meanCosine.x.mul(meanCosine.x)));
  });
  return {
    ...frame,
    angle,
    tangent,
    meanCosine,
    cosineVariance,
    sineSquare,
  };
}

function membraneDeviator(rate: [Node, Node, Node]) {
  const gauge = rate[0].x.add(rate[1].y).add(rate[2].z).div(3).toVar();
  return rate.map((row, k) =>
    row.sub(vec3(k === 0 ? gauge : 0, k === 1 ? gauge : 0, k === 2 ? gauge : 0)).toVar(),
  );
}

function pressureFlux(
  edge: ReturnType<typeof membraneEdgePressureGeometry>,
  rotation: Node,
  midpointRate: Node,
) {
  // The rigid term telescopes around each closed cell; the deformation term
  // uses the exact great-circle integral of position, chord*midpoint.
  return addFloatPair(
    vec2(rotation.dot(edge.before.sub(edge.after)), 0),
    multiplyFloatPair(vec2(edge.normal.dot(midpointRate), 0), edge.chord),
  ).toVar();
}

/** Pressure needs no tangent, arc length or along-edge resistance moments.
 * Keeping that work out of this builder avoids emitting unused TSL statements
 * for every pressure face. The flux arithmetic is shared with contact modes. */
export function membraneEdgePressureMode(
  edge: ReturnType<typeof membraneEdgePressureGeometry>,
  rotation: Node,
  rate: [Node, Node, Node],
) {
  const deviator = membraneDeviator(rate),
    midpointRate = vec3(
      deviator[0].dot(edge.middle),
      deviator[1].dot(edge.middle),
      deviator[2].dot(edge.middle),
    ).toVar();
  return pressureFlux(edge, rotation, midpointRate);
}

export function membraneEdgeMode(
  edge: ReturnType<typeof membraneEdgeGeometry>,
  rotation: Node,
  rate: [Node, Node, Node],
) {
  const deviator = membraneDeviator(rate);
  const em = vec3(
      deviator[0].dot(edge.middle),
      deviator[1].dot(edge.middle),
      deviator[2].dot(edge.middle),
    ).toVar(),
    et = vec3(
      deviator[0].dot(edge.tangent),
      deviator[1].dot(edge.tangent),
      deviator[2].dot(edge.tangent),
    ).toVar();
  const constant = rotation.dot(edge.normal).toVar(),
    cosine = edge.tangent.dot(em).toVar(),
    sine = edge.tangent.dot(et).sub(edge.middle.dot(em)).mul(0.5).toVar();
  const mean = addFloatPair(vec2(constant, 0), multiplyFloatPair(edge.meanCosine, cosine)).toVar();
  // Integral phi·n dtheta. The rotation term is a vertex difference, preserving
  // the exact telescoping structure of constant-pressure torque on a closed rim.
  const pressure = pressureFlux(edge, rotation, em);
  return { mean, cosine, sine, pressure };
}

/** Integral of two along-edge velocity modes, in radians. Multiply by
 * (eta_b/eta_a)*H*h*R/(w*A_cell) for dimensionless contact resistance.
 * Pressure's generalized load uses T*secondsPerMyr/((eta_a/h)*A_cell).
 * Slip resistance is nonnegative and equal/opposite between the two plates;
 * this constitutive law supplies tangential resistance, not normal cohesion. */
export function membraneEdgeProduct(
  edge: ReturnType<typeof membraneEdgeGeometry>,
  first: ReturnType<typeof membraneEdgeMode>,
  second: ReturnType<typeof membraneEdgeMode>,
) {
  const cosine = multiplyFloatPair(
    multiplyFloatPair(vec2(first.cosine, 0), second.cosine),
    edge.cosineVariance,
  );
  const sine = multiplyFloatPair(
    multiplyFloatPair(vec2(first.sine, 0), second.sine),
    edge.sineSquare,
  );
  return multiplyFloatPair(
    addFloatPair(multiplyFloatPairs(first.mean, second.mean), addFloatPair(cosine, sine)),
    edge.angle,
  );
}
