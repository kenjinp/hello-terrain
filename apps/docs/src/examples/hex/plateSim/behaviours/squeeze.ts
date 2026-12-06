import { If, clamp, exp, float, max, select, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { CAUSE_UNDER_CONTINENT, isContinent, settledTag } from "../crust";
import { tagCause, tagFresh } from "../tags";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/**
 * Squeeze: pressure from a plate boundary travels into the plate and fades.
 *
 * Subduction and docking mark the parcels on a boundary as squeezed. Here
 * that passes from parcel to parcel within a plate, losing a little each
 * cell: far through continent, only a short way through sea floor. What
 * caused it and which way it came from travel with it. Once nothing feeds
 * it, squeeze relaxes in about ten million years.
 */
export function surveySqueeze(world: World, parcel: Parcel) {
  const { landCarry } = world.uniforms;
  const { years } = world;
  const incoming = float(0).toVar();
  const incomingTag = vec4(0).toVar();
  return {
    /** Call for each neighbour. */
    visit(theirRest: Node, theirCrust: Node, theirTag: Node) {
      If(theirRest.w.equal(parcel.plate), () => {
        const bothLand = parcel.continent.greaterThan(0.5).and(isContinent(theirCrust));
        // Squeeze from sea floor sinking under a continent reaches a third
        // as far inland as squeeze from a collision: an Andes is a narrow
        // range, a Tibet a broad one.
        const theirCause = tagCause(theirTag.x);
        const overSlab = theirCause.equal(CAUSE_UNDER_CONTINENT);
        const throughLand = select(overSlab, landCarry.mul(landCarry).mul(landCarry), landCarry);
        const carried = theirCrust.y.mul(select(bothLand, throughLand, world.seaCarry));
        If(carried.greaterThan(incoming), () => {
          incoming.assign(carried);
          incomingTag.assign(settledTag(theirTag));
        });
      });
    },
    /** After the last neighbour: settle the parcel's squeeze and tag. */
    settle() {
      const lingering = parcel.squeeze.mul(exp(years.div(-10))).toVar();
      // Squeeze that arrived from next door brings its cause along with it,
      // unless this parcel is itself on the overlap.
      If(incoming.greaterThan(lingering).and(tagFresh(parcel.tag.x).not()), () => {
        parcel.tag.assign(vec4(incomingTag.xyz, parcel.tag.w));
      });
      parcel.squeeze.assign(clamp(max(lingering, incoming), 0, 1));
      If(parcel.squeeze.lessThan(0.03), () => {
        parcel.tag.x.assign(0);
      });
    },
  };
}
