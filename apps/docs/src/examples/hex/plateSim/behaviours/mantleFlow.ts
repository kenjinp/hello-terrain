import { dot, float, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";

export type MantleFlowConfig = {
  innerRadiusKm: number;
  outerRadiusKm: number;
  viscosityPaS: number;
  gravityMPerSecond2: number;
  innerBoundary: "free-slip" | "no-slip";
  outerBoundary: "free-slip" | "no-slip";
};

/** Diagonal (xx,yy,zz) and off-diagonal (xy,xz,yz) density anomaly, kg/m³.
 * The isotropic part is hydrostatic and removed. The remaining quadrupole is
 * constant with radius; this is prescribed buoyancy, not thermal evolution.
 */
export type MantleDensity = { diagonal: Node; offDiagonal: Node };

/**
 * Constant-viscosity incompressible Stokes flow in a spherical shell, driven
 * by a degree-two density anomaly. No radial flow at either boundary; either
 * zero tangential velocity or zero tangential traction may be selected.
 *
 * P(r)=A r²+B/r³+C r⁴+D/r-r³/24, with dimensionless radius. Solving four
 * static boundary equations initializes the analytic radial response. GPU
 * evaluation owns all spatial sampling; no evolving state is read on CPU.
 * Derivation: Kramer, Davies & Wilson (2021), doi:10.5194/gmd-14-1899-2021,
 * equations 27–49. This is a reduced background-flow model, not a coupled
 * convection/plate-boundary solution or a thermal-advection calculation.
 */
export function createMantleFlow(config: MantleFlowConfig) {
  const { innerRadiusKm, outerRadiusKm, viscosityPaS, gravityMPerSecond2 } = config;
  if (
    ![innerRadiusKm, outerRadiusKm, viscosityPaS, gravityMPerSecond2].every(
      (x) => Number.isFinite(x) && x > 0,
    ) ||
    innerRadiusKm >= outerRadiusKm
  )
    throw new Error("Invalid spherical mantle geometry or material constants");
  const inner = innerRadiusKm / outerRadiusKm;
  const powers = [2, -3, 4, -1],
    particular = -1 / 24;
  const matrix: number[][] = [];
  for (const [radius, boundary] of [
    [inner, config.innerBoundary],
    [1, config.outerBoundary],
  ] as const) {
    matrix.push([...powers.map((n) => radius ** n), -particular * radius ** 3]);
    if (boundary === "no-slip")
      matrix.push([...powers.map((n) => n * radius ** (n - 1)), -3 * particular * radius ** 2]);
    else
      matrix.push([
        ...powers.map((n) => n * (n - 1) * radius ** (n - 2)),
        -6 * particular * radius,
      ]);
  }
  // Static four-equation boundary solve, with partial pivoting.
  for (let column = 0; column < 4; column++) {
    let pivot = column;
    for (let row = column + 1; row < 4; row++)
      if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
    [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
    const divisor = matrix[column][column];
    if (Math.abs(divisor) < 1e-14) throw new Error("Ill-conditioned spherical mantle boundaries");
    for (let k = column; k <= 4; k++) matrix[column][k] /= divisor;
    for (let row = 0; row < 4; row++) {
      if (row === column) continue;
      const factor = matrix[row][column];
      for (let k = column; k <= 4; k++) matrix[row][k] -= factor * matrix[column][k];
    }
  }
  const [a, b, c, d] = matrix.map((row) => row[4]);
  // Factor out both impermeable boundaries to avoid cancellation of radial
  // velocity at r=inner and r=1 in float32. Descending powers of r³ P(r).
  const divideRoot = (coefficients: number[], root: number) => {
    const quotient = [coefficients[0]];
    for (let k = 1; k < coefficients.length - 1; k++)
      quotient.push(coefficients[k] + root * quotient[k - 1]);
    return quotient;
  };
  const coefficients = divideRoot(divideRoot([c, particular, a, 0, 0, d, 0, b], 1), inner);
  const outerMetres = outerRadiusKm * 1000;
  const secondsPerMyr = 365.25 * 24 * 60 * 60 * 1e6;
  const velocityScale =
    (((gravityMPerSecond2 * outerMetres ** 2) / viscosityPaS) * secondsPerMyr) / 1000;
  const pressureScale = gravityMPerSecond2 * outerMetres;
  const angular = (direction: Node, density: MantleDensity) => {
    const diagonal = density.diagonal.sub(dot(density.diagonal, vec3(1 / 3))).toVar();
    const off = density.offDiagonal;
    const qr = vec3(
      dot(vec3(diagonal.x, off.x, off.y), direction),
      dot(vec3(off.x, diagonal.y, off.z), direction),
      dot(vec3(off.y, off.z, diagonal.z), direction),
    ).toVar();
    const anomaly = dot(direction, qr).toVar();
    return { anomaly, gradient: qr.sub(direction.mul(anomaly)).mul(2) };
  };
  return {
    /** Dimensionless homogeneous radial coefficients, for diagnostics. */
    coefficients: [a, b, c, d] as const,
    /** Velocity in km/Myr at a position in km. Only shell points are physical. */
    velocity(positionKm: Node, density: MantleDensity): Node {
      const radius = positionKm.length().div(outerRadiusKm).toVar();
      const direction = positionKm.div(radius.mul(outerRadiusKm)).toVar();
      const q = float(coefficients[0]).toVar(),
        derivative = float(0).toVar();
      for (const coefficient of coefficients.slice(1)) {
        derivative.assign(derivative.mul(radius).add(q));
        q.assign(q.mul(radius).add(coefficient));
      }
      const inverse = radius.reciprocal().toVar();
      const f = q.mul(inverse.mul(inverse).mul(inverse)).toVar();
      const fPrime = derivative.mul(inverse.mul(inverse).mul(inverse)).sub(f.mul(inverse).mul(3));
      const z = radius.sub(inner).mul(radius.sub(1)).toVar();
      const p = z.mul(f).toVar();
      const pPrime = radius
        .mul(2)
        .sub(inner + 1)
        .mul(f)
        .add(z.mul(fPrime));
      const { anomaly, gradient } = angular(direction, density);
      return direction
        .mul(p.mul(inverse).mul(-6).mul(anomaly))
        .sub(gradient.mul(p.mul(inverse).add(pPrime)))
        .mul(velocityScale);
    },
    /** Dynamic pressure anomaly in Pa, with an arbitrary zero mean. */
    pressure(positionKm: Node, density: MantleDensity): Node {
      const radius = positionKm.length().div(outerRadiusKm).toVar();
      const direction = positionKm.div(radius.mul(outerRadiusKm)).toVar();
      const { anomaly } = angular(direction, density);
      return radius
        .mul(radius)
        .mul(-42 * c)
        .add(radius.pow(-3).mul(-12 * d))
        .add(radius.mul(0.5))
        .mul(anomaly)
        .mul(pressureScale);
    },
  };
}
