import { Fn, If, dot, instanceIndex, mx_noise_float, vec4 } from "three/tsl";
import type { World } from "../world";

/**
 * Split a plate in two: every parcel of plate `splitFrom` on one side of a
 * plane through the planet's centre is handed to plate `splitTo`.
 *
 * The plane is given in rest positions, and wobbles so that the rift is not
 * a ruled line. Run once when the plates decide to rift (see `plates/rift.ts`).
 */
export function createSplitPlate(world: World) {
  const { splitFrom, splitTo, splitNormal, splitOffset } = world.uniforms;
  const rest = world.rest.write[0];
  return Fn(() => {
    const parcel = rest.element(instanceIndex).toVar();
    If(parcel.w.equal(splitFrom), () => {
      const wobble = mx_noise_float(parcel.xyz.mul(4)).mul(0.25);
      If(dot(parcel.xyz, splitNormal).add(wobble).greaterThan(splitOffset), () => {
        rest.element(instanceIndex).assign(vec4(parcel.xyz, splitTo));
      });
    });
  })()
    .compute(world.slotCount)
    .setName(`plateSimSplit${world.level}`);
}
