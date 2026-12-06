import { If, abs, cos, cross, dot, float, length, normalize, sin, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

/** Quaternion exponential of a world-space angular velocity (rad/Myr). */
export function rotateRigidPlate(rotation: Node, spin: Node, years: Node) {
  const next = rotation.toVar();
  const rate = length(spin).toVar();
  If(rate.greaterThan(0), () => {
    const halfAngle = rate.mul(years).mul(0.5).toVar();
    const sineOverRate = float(0).toVar(),
      cosine = float(0).toVar();
    // GPU sin has an absolute error allowance that can erase tiny angles.
    // Evaluate sinc and cos by Taylor series in this numerically small regime;
    // the first omitted term at |angle|=1/8 is <1.5e-12, below float32 rounding.
    If(abs(halfAngle).lessThanEqual(0.125), () => {
      const x2 = halfAngle.mul(halfAngle).toVar();
      sineOverRate.assign(
        years
          .mul(0.5)
          .mul(float(1).add(x2.mul(float(-1 / 6).add(x2.mul(float(1 / 120).sub(x2.div(5040))))))),
      );
      cosine.assign(
        float(1).add(x2.mul(float(-1 / 2).add(x2.mul(float(1 / 24).sub(x2.div(720)))))),
      );
    }).Else(() => {
      sineOverRate.assign(sin(halfAngle).div(rate));
      cosine.assign(cos(halfAngle));
    });
    const step = vec4(spin.mul(sineOverRate), cosine).toVar();
    // World-space spin left-multiplies the current material-to-world pose.
    next.assign(
      normalize(
        vec4(
          step.w.mul(rotation.xyz).add(rotation.w.mul(step.xyz)).add(cross(step.xyz, rotation.xyz)),
          step.w.mul(rotation.w).sub(dot(step.xyz, rotation.xyz)),
        ),
      ),
    );
  });
  return next;
}
