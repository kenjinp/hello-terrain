import { If, float, max, min } from "three/tsl";
import type { Node } from "three/webgpu";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/**
 * Volcanism: each parcel keeps count of the volcanic rock piled on it, and
 * its elevation follows that count.
 *
 * - Fed (by a plume through a vent, or by an arc), the pile grows, slower as
 *   it nears the most that kind of crust can carry.
 * - Unfed, it wears away at its own pace, and the ground comes back down
 *   with it. So a continent that has passed over a hotspot is left with a
 *   fading string of old volcanoes, not a permanent welt, and a seamount
 *   outlasts the plume that built it but not for ever.
 * - A pile that is growing is warm: that, with the count, is how the
 *   features view tells an active volcano from an old one.
 *
 * `feed` is height per million years; `tallest` the tallest pile here;
 * `wear` height lost per million years when unfed. Returns the height added
 * this step.
 */
export function erupt(
  world: World,
  parcel: Parcel,
  feed: Node,
  tallest: number,
  wear: Node,
  room: Node = float(1),
): Node {
  const { years } = world.uniforms;
  const { volcanism, elevation, heat } = parcel;
  const before = volcanism.toVar();
  volcanism.addAssign(
    feed
      .mul(years)
      .mul(room)
      .mul(max(float(1).sub(volcanism.div(tallest)), 0)),
  );
  If(feed.lessThan(0.004), () => {
    volcanism.assign(max(volcanism.sub(wear.mul(years)), 0));
  });
  elevation.addAssign(volcanism.sub(before));
  const rise = max(volcanism.sub(before), 0).toVar();
  heat.assign(min(heat.add(rise.mul(6)), max(heat, 0.9)));
  return rise;
}
