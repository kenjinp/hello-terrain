import { If, exp, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "./pairedFloat";

/** Zeroth and first depth moments of the normalized temperature deficit
 * u=1-T/Tm for an initially hot plate, surface T=0 and fixed base T=Tm.
 * Inputs: age Myr, plate thickness km, diffusivity km²/Myr. Outputs are
 * integral(u dz) in km and integral(z*u dz) in km², measured from the surface.
 * Multiplying by rho_m*alpha*Tm gives the thermal density moments needed by
 * BOTH local isostasy and depth-integrated pressure. No reference elevation,
 * oceanic crust model or continental geotherm is chosen by this helper.
 *
 * Fourier number F=kappa*t/H². Integrating the plate temperature series gives
 * I0/H=1/2-4/pi² sum_odd exp(-pi²*n²*F)/n² and
 * I1/H²=1/6+2/pi² sum_all (-1)^n exp(-pi²*n²*F)/n².
 * At F<=.01, half-space moments avoid cancellation; the finite-base correction
 * is exponentially small. At larger F, 16 modes suffice (first omitted
 * exponential <=exp(-pi²*.01*17²)). At F>=16 all transients are below float32
 * precision. These are accuracy-controlled evaluations of one heat equation.
 *
 * The caller must reject !valid. Invalid inputs return zero scratch values,
 * never a substitute physical age/thickness. This is an isolated constitutive
 * helper; it does not modify the existing live GDH1 elevation or pressure.
 * Model and parameters: Cadio & Korenaga (2012), section 3 and Table 1,
 * https://doi.org/10.1029/2012JB009524 . */
export function plateCoolingMoments(age: Node, thickness: Node, diffusivity: Node) {
  const squared = thickness.mul(thickness).toVar(),
    elapsed = diffusivity.mul(age).toVar(),
    valid = age
      .greaterThanEqual(0)
      .and(thickness.greaterThan(0))
      .and(diffusivity.greaterThan(0))
      .and(squared.greaterThan(0))
      .and(squared.lessThan(3.4028234e38))
      .and(elapsed.greaterThanEqual(0))
      .and(elapsed.lessThan(3.4028234e38))
      .and(diffusivity.lessThan(3.4028234e38))
      .toVar(),
    moments = vec2(0).toVar();
  If(valid, () => {
    const fourier = elapsed.div(squared).toVar();
    If(fourier.lessThanEqual(0.01), () => {
      moments.assign(vec2(elapsed.div(Math.PI).sqrt().mul(2), elapsed));
    })
      .ElseIf(fourier.greaterThanEqual(16), () => {
        moments.assign(vec2(thickness.mul(0.5), squared.div(6)));
      })
      .Else(() => {
        const pair = (value: number) => vec2(Math.fround(value), value - Math.fround(value)),
          zeroth = pair(0.5).toVar(),
          first = pair(1 / 6).toVar();
        for (let n = 1; n <= 16; n++) {
          const transient = exp(fourier.mul(-(Math.PI ** 2) * n * n)).toVar();
          if (n % 2)
            zeroth.assign(
              addFloatPair(zeroth, multiplyFloatPair(pair(-4 / (Math.PI * n) ** 2), transient)),
            );
          first.assign(
            addFloatPair(
              first,
              multiplyFloatPair(pair((n % 2 ? -2 : 2) / (Math.PI * n) ** 2), transient),
            ),
          );
        }
        moments.assign(
          vec2(zeroth.x.add(zeroth.y).mul(thickness), first.x.add(first.y).mul(squared)),
        );
      });
  });
  return { massDepth: moments.x, firstMoment: moments.y, valid };
}
