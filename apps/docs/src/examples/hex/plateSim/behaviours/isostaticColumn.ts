import { If, bool, float, vec2, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  addFloatPair,
  divideFloatPairs,
  multiplyFloatPair,
  multiplyFloatPairs,
} from "./pairedFloat";

/** Four layers ordered from surface downwards, e.g. sediment, volcanic rock,
 * continental crust, basalt. Thicknesses are km; densities kg/m³. Additional
 * signed density moments are integral(deltaRho dz), integral(z*deltaRho dz),
 * with z measured down from this same surface. They may describe thermal or
 * compositional anomalies; their interpretation/offset is the caller's job.
 * The reference column shares the layer densities and has a specified elevation
 * relative to sea level (zero by default).
 * It must be the same reference throughout a connected physical model.
 * Input validity checks numerical range, not realizability of the supplied
 * anomaly moments; the caller owns the actual positive density profile.
 *
 * Local isostasy equates mass above a common plane below every density anomaly.
 * B=sum((rho_m-rho_i)*h_i)-anomaly0 is the buoyancy moment and
 * M=sum((rho_m-rho_i)*h_i*midDepth_i)-anomaly1 its first depth moment.
 * A reference at er sets B0=Bref-support(er)*er, where support is rho_m-rho_water
 * underwater and rho_m on land. Then e=(B-B0)/support(e).
 * The integrated horizontal pressure difference is
 * g*(M-Mref-[e*(B+B0)-er*(Bref+B0)]/2).
 * Terms containing the common compensation depth
 * cancel by isostasy, so no arbitrary depth/gauge or whole-column subtraction
 * remains. Paired arithmetic preserves weak differences between thick columns.
 *
 * This is local hydrostatic compensation, with constant gravity and densities;
 * flexural/dynamic support, compressibility and thermal evolution are not
 * inferred here. No ocean/continent mixture or reference geotherm is selected.
 * The caller must reject !valid; zero output on failure is scratch only.
 */
export function isostaticColumn(input: {
  thickness: Node;
  density: Node;
  anomaly: Node;
  referenceThickness: Node;
  referenceAnomaly: Node;
  referenceElevationKm?: Node;
  mantleDensity: Node;
  waterDensity: Node;
  gravity: Node;
}) {
  const {
    thickness,
    density,
    anomaly,
    referenceThickness,
    referenceAnomaly,
    referenceElevationKm,
    mantleDensity,
    waterDensity,
    gravity,
  } = input;
  const finite = (v: Node) => v.abs().lessThan(3.4028234e38),
    valid = bool(true).toVar(),
    result = vec4(0).toVar();
  for (const key of ["x", "y", "z", "w"] as const) {
    valid.andAssign(finite(thickness[key]).and(thickness[key].greaterThanEqual(0)));
    valid.andAssign(
      finite(referenceThickness[key]).and(referenceThickness[key].greaterThanEqual(0)),
    );
    valid.andAssign(finite(density[key]).and(density[key].greaterThan(0)));
  }
  for (const field of [anomaly, referenceAnomaly])
    valid.andAssign(finite(field.x).and(finite(field.y)));
  valid.andAssign(finite(mantleDensity).and(mantleDensity.greaterThan(0)));
  valid.andAssign(
    finite(waterDensity)
      .and(waterDensity.greaterThanEqual(0))
      .and(waterDensity.lessThan(mantleDensity)),
  );
  valid.andAssign(finite(gravity).and(gravity.greaterThan(0)));
  if (referenceElevationKm !== undefined) valid.andAssign(finite(referenceElevationKm));
  If(valid, () => {
    const moments = (h: Node, extra: Node) => {
      const depth = vec2(0).toVar(),
        buoyancy = vec2(extra.x.negate(), 0).toVar(),
        first = vec2(extra.y.negate(), 0).toVar();
      for (const key of ["x", "y", "z", "w"] as const) {
        const deficit = multiplyFloatPair(vec2(h[key], 0), mantleDensity.sub(density[key])).toVar(),
          middle = addFloatPair(depth, vec2(h[key].mul(0.5), 0)).toVar();
        buoyancy.assign(addFloatPair(buoyancy, deficit));
        first.assign(addFloatPair(first, multiplyFloatPairs(deficit, middle)));
        depth.assign(addFloatPair(depth, vec2(h[key], 0)));
      }
      return { buoyancy, first };
    };
    const current = moments(thickness, anomaly),
      reference = moments(referenceThickness, referenceAnomaly);
    const datum = reference.buoyancy.toVar();
    if (referenceElevationKm !== undefined) {
      const support = referenceElevationKm
        .lessThan(0)
        .select(mantleDensity.sub(waterDensity), mantleDensity);
      datum.assign(
        addFloatPair(
          reference.buoyancy,
          multiplyFloatPair(vec2(referenceElevationKm, 0), support).negate(),
        ),
      );
    }
    const difference = addFloatPair(current.buoyancy, datum.negate()).toVar(),
      submerged = difference.x.add(difference.y).lessThan(0),
      support = submerged.select(mantleDensity.sub(waterDensity), mantleDensity),
      elevation = divideFloatPairs(difference, vec2(support, 0)).toVar(),
      firstDifference = addFloatPair(current.first, reference.first.negate()).toVar(),
      shift = multiplyFloatPairs(elevation, addFloatPair(current.buoyancy, datum)).toVar();
    if (referenceElevationKm !== undefined)
      shift.assign(
        addFloatPair(
          shift,
          multiplyFloatPair(addFloatPair(reference.buoyancy, datum), referenceElevationKm).negate(),
        ),
      );
    const pressureMoment = addFloatPair(
        firstDifference,
        multiplyFloatPair(shift, float(-0.5)),
      ).toVar(),
      // km² -> m², N/m -> TN/m. Gravity is supplied in m/s².
      pressure = multiplyFloatPair(multiplyFloatPair(pressureMoment, gravity), float(1e-6)).toVar();
    for (const value of [elevation, pressure])
      valid.andAssign(finite(value.x).and(finite(value.y)));
    If(valid, () => result.assign(vec4(elevation, pressure)));
  });
  return {
    elevationKm: result.x.add(result.y),
    pressureTN: result.z.add(result.w),
    elevationPair: result.xy,
    pressurePair: result.zw,
    valid,
  };
}
