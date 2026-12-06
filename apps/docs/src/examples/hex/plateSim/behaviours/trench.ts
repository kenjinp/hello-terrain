import { If, float, length, min, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLANET_RADIUS_KM } from "../constants";
import { CAUSE_UNDER_CONTINENT, CAUSE_UNDER_SEA_FLOOR } from "../crust";
import {
  boundaryTag,
  CAUSE_LOWER_SLAB,
  NO_TRENCH_KM,
  tagCause,
  tagClosing,
  tagDistance,
  tagFresh,
} from "../tags";
import type { Parcel } from "./parcel";

/** Propagate trench distance and boundary supply separately from decaying stress. */
export function surveyTrench(parcel: Parcel, center: Node) {
  const original = parcel.tag.toVar();
  const cause = tagCause(original.x).toVar();
  const upper = (kind: Node) =>
    kind.equal(CAUSE_UNDER_CONTINENT).or(kind.equal(CAUSE_UNDER_SEA_FLOOR));
  const fresh = tagFresh(original.x).and(upper(cause)).toVar();
  const distance = float(NO_TRENCH_KM).toVar();
  const closing = float(0).toVar();
  const nearest = vec4(0).toVar();
  If(fresh, () => {
    distance.assign(0);
    closing.assign(tagClosing(original.x));
    nearest.assign(original);
  });
  return {
    visit(theirCenter: Node, rest: Node, _crust: Node, tag: Node) {
      const theirs = tagCause(tag.x).toVar();
      const edgeKm = length(center.sub(theirCenter))
        .mul(0.5)
        .min(1)
        .asin()
        .mul(2 * PLANET_RADIUS_KM)
        .toVar();
      const onSamePlate = rest.w.equal(parcel.plate).toVar();
      const lower = parcel.continent.lessThan(0.5).toVar();
      // The incoming plate starts half an edge from the upper overlap.
      If(onSamePlate.not().and(lower).and(tagFresh(tag.x)).and(upper(theirs)), () => {
        const candidate = edgeKm.mul(0.5);
        If(candidate.lessThan(distance), () => {
          distance.assign(candidate);
          closing.assign(tagClosing(tag.x));
          nearest.assign(vec4(float(CAUSE_LOWER_SLAB), original.yzw));
        });
      });
      const sameSide = upper(theirs).or(theirs.equal(CAUSE_LOWER_SLAB).and(lower));
      const candidate = min(tagDistance(tag.x).add(edgeKm), NO_TRENCH_KM).toVar();
      If(onSamePlate.and(sameSide).and(candidate.lessThan(distance)), () => {
        distance.assign(candidate);
        closing.assign(tagClosing(tag.x));
        nearest.assign(tag);
      });
    },
    settle() {
      const otherFront = tagFresh(original.x).and(upper(cause).not());
      If(otherFront.not().and(distance.lessThan(NO_TRENCH_KM)), () => {
        parcel.tag.assign(
          vec4(
            boundaryTag(tagCause(nearest.x), float(fresh), distance, closing),
            nearest.yz,
            parcel.tag.w,
          ),
        );
      }).ElseIf(upper(cause).or(cause.equal(CAUSE_LOWER_SLAB)), () => {
        // Without an active source, neighbour distances grow each step and
        // eventually expire. A stale slab cannot keep loading or melting.
        parcel.tag.x.assign(boundaryTag(cause, float(0), float(NO_TRENCH_KM), float(0)));
      });
    },
  };
}
