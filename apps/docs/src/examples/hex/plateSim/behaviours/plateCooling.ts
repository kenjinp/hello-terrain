import { If, cos, exp, float, sin, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "./pairedFloat";

/** Zeroth and first depth moments of the normalized temperature deficit
 * u=1-T/Tm for an initially hot plate, surface T=0 and fixed base T=Tm.
 * Inputs: age Myr, plate thickness km, diffusivity km²/Myr. Optional depth km
 * limits the integrals to [0, depth], with 0 <= depth <= thickness. Outputs are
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
export function plateCoolingMoments(age: Node, thickness: Node, diffusivity: Node, depth?: Node) {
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
  if (depth !== undefined)
    valid.andAssign(depth.greaterThanEqual(0).and(depth.lessThanEqual(thickness)));
  If(valid, () => {
    const fourier = elapsed.div(squared).toVar();
    if (depth !== undefined) {
      partialCoolingMoments(moments, depth, thickness, squared, elapsed, fourier);
      return;
    }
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

/** Integrated versions of the same heat solution. Small arguments use the
 * integrated erf power series (DLMF 7.6.1); the middle half-space branch uses
 * A&S 7.1.26 (erfc absolute error <1.5e-7). Beyond q=8 its omitted tail is
 * below float32 precision. The small-angle cos-sinc series avoids cancellation
 * for thin layers in the Fourier branch. These switches control numerical
 * accuracy, not the physical cooling rate or a layer's thickness.
 * https://dlmf.nist.gov/7.6.E1
 * https://personal.math.ubc.ca/~cbm/aands/page_299.htm */
function partialCoolingMoments(
  result: Node,
  depth: Node,
  thickness: Node,
  squared: Node,
  elapsed: Node,
  fourier: Node,
) {
  If(elapsed.greaterThan(0).and(depth.greaterThan(0)), () => {
    If(fourier.lessThanEqual(0.01), () => {
      const root = elapsed.sqrt().toVar();
      If(depth.greaterThanEqual(root.mul(16)), () => {
        result.assign(vec2(root.mul(2 / Math.sqrt(Math.PI)), elapsed));
      }).Else(() => {
        const q = depth.div(root.mul(2)).toVar(),
          q2 = q.mul(q).toVar();
        If(q.lessThanEqual(0.5), () => {
          const series = (moment: 0 | 1) => {
            let factorial = 1;
            const coefficients = Array.from({ length: 8 }, (_, k) => {
              if (k) factorial *= k;
              return (k % 2 ? -1 : 1) / (factorial * (2 * k + 1) * (2 * k + 2 + moment));
            });
            let value: Node = float(coefficients[7]);
            for (let k = 6; k >= 0; k--) value = value.mul(q2).add(coefficients[k]);
            return value.mul(q).mul(2 / Math.sqrt(Math.PI));
          };
          result.assign(
            vec2(depth.mul(series(0).oneMinus()), depth.mul(depth).mul(float(0.5).sub(series(1)))),
          );
        }).Else(() => {
          const gaussian = exp(q2.negate()).toVar(),
            t = q.mul(0.3275911).add(1).reciprocal().toVar(),
            erfc = t
              .mul(1.061405429)
              .sub(1.453152027)
              .mul(t)
              .add(1.421413741)
              .mul(t)
              .sub(0.284496736)
              .mul(t)
              .add(0.254829592)
              .mul(t)
              .mul(gaussian)
              .toVar();
          result.assign(
            vec2(
              root.mul(
                q
                  .mul(erfc)
                  .mul(2)
                  .add(gaussian.oneMinus().mul(2 / Math.sqrt(Math.PI))),
              ),
              elapsed.mul(
                q2
                  .mul(2)
                  .sub(1)
                  .mul(erfc)
                  .add(1)
                  .sub(q.mul(gaussian).mul(2 / Math.sqrt(Math.PI))),
              ),
            ),
          );
        });
      });
    }).Else(() => {
      const r = depth.div(thickness).toVar(),
        r2 = r.mul(r).toVar(),
        mass = vec2(r.mul(r.mul(-0.5).add(1)), 0).toVar(),
        first = vec2(r2.mul(r.div(-3).add(0.5)), 0).toVar();
      If(fourier.lessThan(16), () => {
        const pair = (value: number) => vec2(Math.fround(value), value - Math.fround(value));
        for (let n = 1; n <= 16; n++) {
          const angle = r.mul(Math.PI * n).toVar(),
            transient = exp(fourier.mul(-((Math.PI * n) ** 2))).toVar(),
            halfSin = sin(angle.mul(0.5)).toVar(),
            cosMinusSinc = float(0).toVar();
          // First omitted term at angle=1 is 14/15! <1.1e-11.
          If(angle.lessThanEqual(1), () => {
            const a2 = angle.mul(angle).toVar();
            cosMinusSinc.assign(
              a2.mul(
                a2
                  .mul(
                    a2
                      .mul(
                        a2
                          .mul(a2.mul(a2.div(518918400).sub(1 / 3991680)).add(1 / 45360))
                          .sub(1 / 840),
                      )
                      .add(1 / 30),
                  )
                  .sub(1 / 3),
              ),
            );
          }).Else(() => cosMinusSinc.assign(cos(angle).sub(sin(angle).div(angle))));
          mass.assign(
            addFloatPair(
              mass,
              multiplyFloatPair(pair(-4 / (Math.PI * n) ** 2), halfSin.mul(halfSin).mul(transient)),
            ),
          );
          first.assign(
            addFloatPair(
              first,
              multiplyFloatPair(pair(2 / (Math.PI * n) ** 2), r.mul(cosMinusSinc).mul(transient)),
            ),
          );
        }
      });
      result.assign(vec2(mass.x.add(mass.y).mul(thickness), first.x.add(first.y).mul(squared)));
    });
  });
}
