import { If, atomicMax, float, floor, round, select, uint } from "three/tsl";
import type { Node } from "three/webgpu";
import { addWideInteger } from "./signedSum";

/** Add an integer represented by float32 to a signed two-word sum. Values may
 * exceed int32: split magnitude before unsigned conversion, then negate in
 * integer arithmetic. Caller bounds the total to prevent 64-bit overflow. */
export function addRoundedWideFloat(counter: Node, offset: Node, value: Node) {
  const magnitude = round(value.abs()).toVar();
  const high = uint(floor(magnitude.div(4294967296))).toVar();
  const low = uint(magnitude.sub(float(high).mul(4294967296))).toVar();
  const negative = value.lessThan(0);
  addWideInteger(
    counter,
    offset,
    select(negative, uint(0).sub(low), low),
    select(negative, uint(0xffffffff).sub(high).add(select(low.equal(0), uint(1), uint(0))), high),
  );
}

/** Force vector and symmetric first moment at position / reference radius.
 * Unit is 1e8 N; unlike a torque-only census this retains tensile force pairs
 * whose net torque cancels. Requires the caller's complete force contributions.
 * A shared failure flag prevents publication of a partial/incomplete result. */
export function accumulateForceMoment(
  counter: Node,
  offset: Node,
  errorOffset: Node,
  position: Node,
  forceN: Node,
  maximumContributions: number,
) {
  const r = position.toVar(),
    f = forceN.mul(1e-8).toVar();
  const values = [
    f.x,
    f.y,
    f.z,
    r.x.mul(f.x),
    r.y.mul(f.y),
    r.z.mul(f.z),
    r.x.mul(f.y).add(r.y.mul(f.x)).mul(0.5),
    r.x.mul(f.z).add(r.z.mul(f.x)).mul(0.5),
    r.y.mul(f.z).add(r.z.mul(f.y)).mul(0.5),
  ].map((v) => v.toVar());
  // Leave a factor-two margin below signed int64 range, accounting for all
  // contributions even if every term has the same sign. Limit also guarantees
  // exact high-word conversion from the input float's integer significand.
  const limit = Math.min(2 ** 52, 2 ** 62 / maximumContributions);
  const valid = values.reduce(
    (ok, v) => ok.and(v.equal(v)).and(v.abs().lessThan(limit)),
    uint(1).equal(1),
  );
  If(valid, () => {
    for (const [k, value] of values.entries())
      addRoundedWideFloat(counter, offset.add(k * 2), value);
  }).Else(() => {
    atomicMax(counter.element(errorOffset), uint(1));
  });
}
