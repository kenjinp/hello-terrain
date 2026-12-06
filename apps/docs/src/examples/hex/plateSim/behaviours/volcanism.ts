import { If, float, max, min } from "three/tsl";
import type { Node } from "three/webgpu";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import { SEDIMENT_SOLID_FRACTION } from "./rockColumns";

/**
 * Volcanism: the volcanic rock piled on a parcel, one layer of its column.
 *
 * - Fed (by a plume through a vent, or by an arc), the pile grows, slower as
 *   it nears the most that kind of crust can carry.
 * - Unfed, it wears away at the rate its environment allows. Continental
 *   volcanic fields erode; sea-floor callers limit wear to exposed rock,
 *   preserving submerged seamounts after the plume has passed. Worn rock
 *   becomes loose sediment for rivers and marine transport to carry away.
 * - A pile that is growing is warm: that, with the pile, is how the views
 *   tell an active volcano from an old one.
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
  const { years } = world;
  const { volcanism, heat } = parcel;
  const before = volcanism.toVar();
  volcanism.addAssign(
    feed
      .mul(years)
      .mul(room)
      .mul(max(float(1).sub(volcanism.div(tallest)), 0)),
  );
  If(feed.lessThan(0.004), () => {
    const beforeWear = volcanism.toVar();
    volcanism.subAssign(min(volcanism, max(wear.mul(years), 0)));
    const weathered = beforeWear.sub(volcanism).toVar();
    if (parcel.provenance) {
      const traced = weathered
        .mul(parcel.provenance.z.div(max(beforeWear, 1e-20)).clamp(0, 1))
        .toVar();
      parcel.provenance.z.subAssign(traced);
      parcel.provenance.y.addAssign(traced.div(SEDIMENT_SOLID_FRACTION));
    }
    parcel.sediment.addAssign(weathered.div(SEDIMENT_SOLID_FRACTION));
  });
  const rise = max(volcanism.sub(before), 0).toVar();
  heat.assign(min(heat.add(rise.mul(6)), max(heat, 0.9)));
  return rise;
}
