import { dot, float, mx_noise_float, select } from "three/tsl";
import type { Node } from "three/webgpu";
import { FOLD_STRETCH } from "../constants";
import { hasPush, unpackPush } from "../crust";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/**
 * Relief: rock is not uniform, so the same squeeze raises some places more
 * than others.
 *
 * Both patterns are looked up at the parcel's rest position, so they belong
 * to the crust and travel with the plate.
 *
 * - `grain` is plain noise, the same in every direction.
 * - `uplift` is how much squeezed continent rises here. Mountains fold into
 *   ridges that run along the boundary pushing on them, so where a push is
 *   recorded the pattern is stretched: it changes quickly in the direction
 *   of the push and slowly across it, with sharp crests and broad valleys.
 */
export function crustRelief(world: World, parcel: Parcel): { grain: Node; uplift: Node } {
  const position = parcel.rest.xyz;
  const grain = mx_noise_float(position.mul(world.grainFrequency)).toVar();
  const pushFrom = unpackPush(parcel.tag).toVar();
  const pushed = hasPush(parcel.tag);
  const folded = position
    .mul(world.foldFrequency / FOLD_STRETCH)
    .add(pushFrom.mul(dot(position, pushFrom)).mul(world.foldFrequency * (1 - 1 / FOLD_STRETCH)));
  const fold = float(1).sub(mx_noise_float(folded).mul(2.2).abs().min(1));
  const uplift = select(
    pushed,
    fold.mul(fold).mul(1.9).add(0.05),
    grain.mul(1.6).add(0.7).max(0.1),
  );
  return { grain, uplift };
}
