import { float, max, min, select, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { SEDIMENT_LAND_RESPONSE, SEDIMENT_SEA_RESPONSE } from "./rockColumns";
import { addFloatPair, multiplyFloatPair } from "./pairedFloat";

/**
 * Eliminate this cell's own loading from the capacity equation before Newton.
 * On a loading branch h=B+alpha*(A-q), the same physical equation is
 * q=clamp(k*(B+alpha*A-h_parent)/(1+alpha*k),0,A). Its derivatives are bounded
 * even for very large k. Select the continuous land/water branch at that local
 * solution; the global solve still checks the original, unscaled equations.
 */
export function localSedimentCapacity(
  bare: Node,
  supplyPair: Node,
  parentPair: Node,
  coefficient: Node,
) {
  const landBase = min(bare, 0)
    .mul(SEDIMENT_LAND_RESPONSE / SEDIMENT_SEA_RESPONSE)
    .add(max(bare, 0))
    .toVar();
  // At h=0, A+k*h_parent equals the bulk thickness that just fills to sea
  // level. Evaluate that test without rounding a nearly equal pair of heights.
  const atSea = addFloatPair(
    addFloatPair(
      multiplyFloatPair(supplyPair, float(SEDIMENT_SEA_RESPONSE)),
      multiplyFloatPair(multiplyFloatPair(parentPair, coefficient), float(SEDIMENT_SEA_RESPONSE)),
    ),
    vec2(bare, 0),
  ).toVar();
  const submerged = bare.lessThan(0).and(atSea.x.add(atSea.y).lessThan(0));
  const response = select(
    submerged,
    float(SEDIMENT_SEA_RESPONSE),
    float(SEDIMENT_LAND_RESPONSE),
  ).toVar();
  const intercept = select(submerged, bare, landBase).toVar();
  const inverse = float(1)
    .div(float(1).add(response.mul(coefficient)))
    .toVar();
  const parentWeight = coefficient.mul(inverse).toVar();
  // At q=A, the exposed basement alone determines capacity. At q=0, the
  // whole available load determines it. Test those bounds directly, rather
  // than classifying a rounded local target on an almost flat surface.
  const dryDifference = addFloatPair(vec2(bare, 0), parentPair.negate());
  const dryCapacity = addFloatPair(
    multiplyFloatPair(dryDifference, coefficient),
    supplyPair.negate(),
  ).toVar();
  const supplyLimited = supplyPair.x
    .add(supplyPair.y)
    .lessThanEqual(0)
    .or(dryCapacity.x.add(dryCapacity.y).greaterThanEqual(0))
    .toVar();
  const loadedDifference = addFloatPair(
    addFloatPair(vec2(intercept, 0), multiplyFloatPair(supplyPair, response)),
    parentPair.negate(),
  ).toVar();
  const interior = supplyLimited
    .not()
    .and(loadedDifference.x.add(loadedDifference.y).greaterThan(0))
    .toVar();
  const complement = select(supplyLimited, float(0), select(interior, inverse, float(1))).toVar();
  return {
    response,
    intercept,
    inverse,
    parentWeight,
    supplyLimited,
    interior,
    supplyDerivative: float(1).sub(complement),
    complement,
    parentDerivative: select(interior, parentWeight, float(0)),
  };
}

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
