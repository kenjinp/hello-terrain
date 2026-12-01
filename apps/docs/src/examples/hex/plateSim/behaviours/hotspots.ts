import { If, dot, float, max, uint } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_MAX_HOTSPOTS } from "../constants";
import type { World } from "../world";

/**
 * Hotspots: fixed points in space where the mantle wells up.
 *
 * The plates slide over them. Returns the strength of the plume under a
 * point (0 if none); what the plume does to the crust above it is up to the
 * behaviour for that kind of crust.
 */
export function plumeAt(world: World, direction: Node): Node {
  const plume = float(0).toVar();
  for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
    const hotspot = world.hotspots.node.element(uint(h)).toVar();
    If(
      hotspot.w.greaterThan(0).and(dot(direction, hotspot.xyz).greaterThan(world.hotspotReach)),
      () => {
        plume.assign(max(plume, hotspot.w));
      },
    );
  }
  return plume;
}
