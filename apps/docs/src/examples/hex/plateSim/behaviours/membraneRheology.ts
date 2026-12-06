import { Fn, If, exp, float, log, max, min, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair } from "./pairedFloat";

export type MembraneRheologyConfig = {
  /** Newtonian ductile branch and regularizing plastic damper, Pa s. */
  viscosityPaS: number;
  plasticViscosityPaS: number;
  cohesionPa: number;
  weakenedCohesionPa: number;
  frictionDegrees: number;
  weakenedFrictionDegrees: number;
  weakeningStart: number;
  weakeningEnd: number;
};

/**
 * Isothermal incompressible viscous + Drucker-Prager overstress membrane.
 * Horizontal stress resultants / thickness give two principal stresses; the
 * vertical excess stress is zero. Hydrostatic confining pressure is separate.
 * The plastic damper makes strain rate finite above yield, as in regularized
 * viscoplastic lithosphere models. This is not a thermal or fracture solver.
 *
 * Yield stress interpolates linearly between strong/weak Drucker-Prager values
 * over accumulated plastic strain. With held applied stress and pressure the
 * scalar evolution is piecewise constant/exponential, integrated exactly below.
 * This avoids timestep-dependent weakening from explicit Euler integration.
 * Plastic history is a normalized (high, low) float pair. The returned increment
 * is accumulated directly, so sub-ulp work is not lost to state subtraction.
 */
export function createMembraneRheology(config: MembraneRheologyConfig) {
  const c = config;
  if (
    Object.values(c).some((v) => !Number.isFinite(v)) ||
    c.viscosityPaS <= 0 ||
    c.plasticViscosityPaS <= 0 ||
    c.cohesionPa < 0 ||
    c.weakenedCohesionPa < 0 ||
    c.weakenedCohesionPa > c.cohesionPa ||
    c.frictionDegrees < 0 ||
    c.frictionDegrees >= 90 ||
    c.weakenedFrictionDegrees < 0 ||
    c.weakenedFrictionDegrees > c.frictionDegrees ||
    c.weakeningStart < 0 ||
    c.weakeningEnd <= c.weakeningStart
  )
    throw new Error("Invalid membrane rheology parameters");
  const secondsPerMyr = 365.25 * 24 * 60 * 60 * 1e6;
  const yieldCoefficients = (cohesion: number, degrees: number) => {
    const phi = (degrees * Math.PI) / 180,
      factor = 6 / (Math.sqrt(3) * (3 + Math.sin(phi)));
    return [factor * cohesion * Math.cos(phi), factor * Math.sin(phi)];
  };
  const strong = yieldCoefficients(c.cohesionPa, c.frictionDegrees);
  const weak = yieldCoefficients(c.weakenedCohesionPa, c.weakenedFrictionDegrees);
  return (
    principalNPerM: Node,
    thicknessKm: Node,
    pressurePa: Node,
    plasticStrain: Node,
    years: Node,
  ) => {
    const horizontal = principalNPerM.div(thicknessKm.mul(1000)).toVar();
    const mean = horizontal.x.add(horizontal.y).div(3).toVar();
    const deviator = vec3(horizontal.x.sub(mean), horizontal.y.sub(mean), mean.negate()).toVar();
    const stress = deviator.dot(deviator).mul(0.5).sqrt().toVar();
    const y0 = pressurePa.mul(strong[1]).add(strong[0]).toVar();
    const y1 = pressurePa.mul(weak[1]).add(weak[0]).toVar();
    const increment = float(0).toVar(),
      remaining = years.toVar();
    const mobility = secondsPerMyr / (2 * c.plasticViscosityPaS);
    const integrate = Fn(() => {
      If(plasticStrain.x.sub(c.weakeningStart).add(plasticStrain.y).lessThan(0), () => {
        const rate = max(stress.sub(y0), 0).mul(mobility).toVar();
        If(rate.greaterThan(0), () => {
          const gap = float(c.weakeningStart).sub(plasticStrain.x).sub(plasticStrain.y).toVar();
          const duration = min(remaining, gap.div(rate)).toVar();
          increment.addAssign(min(rate.mul(duration), gap));
          remaining.subAssign(duration);
        }).Else(() => remaining.assign(0));
      });
      If(
        remaining
          .greaterThan(0)
          .and(plasticStrain.x.sub(c.weakeningEnd).add(plasticStrain.y).add(increment).lessThan(0)),
        () => {
          const slope = y0
            .sub(y1)
            .div(c.weakeningEnd - c.weakeningStart)
            .toVar();
          const currentYield = y0
            .sub(
              slope.mul(plasticStrain.x.sub(c.weakeningStart).add(plasticStrain.y).add(increment)),
            )
            .toVar();
          const rate = max(stress.sub(currentYield), 0).mul(mobility).toVar();
          If(rate.greaterThan(0), () => {
            const growth = slope.mul(mobility).toVar();
            const gap = float(c.weakeningEnd)
              .sub(plasticStrain.x)
              .sub(plasticStrain.y)
              .sub(increment)
              .toVar();
            const duration = remaining.toVar();
            If(growth.greaterThan(0), () => {
              const ratio = growth.mul(gap).div(rate).toVar();
              // log1p/expm1 series avoid subtractive loss for tiny increments.
              const logRatio = log(ratio.add(1)).toVar();
              If(ratio.lessThan(1e-3), () =>
                logRatio.assign(
                  ratio.mul(float(1).sub(ratio.mul(0.5)).add(ratio.mul(ratio).div(3))),
                ),
              );
              duration.assign(min(remaining, logRatio.div(growth)));
              const exponent = growth.mul(duration).toVar();
              const change = exp(exponent).sub(1).toVar();
              If(exponent.lessThan(1e-3), () =>
                change.assign(
                  exponent.mul(float(1).add(exponent.mul(0.5)).add(exponent.mul(exponent).div(6))),
                ),
              );
              increment.addAssign(min(rate.mul(change).div(growth), gap));
            }).Else(() => {
              duration.assign(min(remaining, gap.div(rate)));
              increment.addAssign(min(rate.mul(duration), gap));
            });
            remaining.subAssign(duration);
          }).Else(() => remaining.assign(0));
        },
      );
      If(remaining.greaterThan(0), () =>
        increment.addAssign(max(stress.sub(y1), 0).mul(mobility).mul(remaining)),
      );
      return increment;
    })();
    const plasticIncrement = integrate.toVar();
    const nextPlastic = addFloatPair(plasticStrain, vec2(plasticIncrement, 0)).toVar();
    const ductileIncrement = stress
      .mul(secondsPerMyr / (2 * c.viscosityPaS))
      .mul(years)
      .toVar();
    const total = plasticIncrement.add(ductileIncrement).toVar();
    return {
      plasticStrain: nextPlastic,
      plasticIncrement,
      strainIncrement: deviator.mul(total.div(max(stress, 1e-30))),
      dissipationJPerM3: stress.mul(total).mul(2),
      yieldPa: y0.sub(
        y0.sub(y1).mul(
          nextPlastic.x
            .sub(c.weakeningStart)
            .add(nextPlastic.y)
            .div(c.weakeningEnd - c.weakeningStart)
            .clamp(0, 1),
        ),
      ),
    };
  };
}
