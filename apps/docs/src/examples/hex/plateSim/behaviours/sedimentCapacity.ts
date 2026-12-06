import { abs, float, max, min, select, sqrt } from "three/tsl";
import type { Node } from "three/webgpu";
import { SEDIMENT_LAND_RESPONSE, SEDIMENT_SEA_RESPONSE } from "./rockColumns";

/** Local linear branch of Airy loading, including signed Newton trial columns. */
export function sedimentLoadingBranch(bare: Node, bulk: Node) {
  const submerged = bare.lessThan(0).and(bulk.lessThan(bare.negate().div(SEDIMENT_SEA_RESPONSE)));
  const response = select(submerged, float(SEDIMENT_SEA_RESPONSE), float(SEDIMENT_LAND_RESPONSE));
  const intercept = select(
    submerged,
    bare,
    min(bare, 0)
      .mul(SEDIMENT_LAND_RESPONSE / SEDIMENT_SEA_RESPONSE)
      .add(max(bare, 0)),
  );
  return { response, intercept, height: intercept.add(response.mul(bulk)) };
}

/**
 * Smooth continuation of q=min(available,max(k*heightDifference,0)). At smoothing
 * zero this is the original capacity/supply law exactly. Smoothing is a solver
 * device only; no physical state may be committed without the unsmoothed check.
 * Returns derivatives with respect to available and the capacity gradient, plus
 * the affine intercept of that local Newton equation.
 */
export function sedimentCapacity(available: Node, gradient: Node, smoothing: Node) {
  const squared = smoothing.mul(smoothing).toVar();
  const radius = sqrt(gradient.mul(gradient).add(squared)).toVar();
  const capacity = max(gradient, 0)
    .add(squared.div(max(radius.add(abs(gradient)).mul(2), 1e-30)))
    .toVar();
  const capacityDerivative = select(
    smoothing.greaterThan(0),
    float(0.5).add(gradient.div(max(radius, 1e-30)).mul(0.5)),
    select(gradient.greaterThan(0), float(1), float(0)),
  ).toVar();
  const difference = available.sub(capacity).toVar();
  const distance = sqrt(difference.mul(difference).add(squared)).toVar();
  const flow = min(available, capacity)
    .sub(squared.div(max(distance.add(abs(difference)).mul(2), 1e-30)))
    .toVar();
  const supplyDerivative = select(
    smoothing.greaterThan(0),
    float(0.5).sub(difference.div(max(distance, 1e-30)).mul(0.5)),
    select(available.lessThan(capacity), float(1), float(0)),
  ).toVar();
  const gradientDerivative = float(1).sub(supplyDerivative).mul(capacityDerivative).toVar();
  return {
    flow,
    supplyDerivative,
    gradientDerivative,
    intercept: flow.sub(supplyDerivative.mul(available)).sub(gradientDerivative.mul(gradient)),
  };
}
