import { If, cross, dot, float, length, max, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLANET_RADIUS_KM } from "../constants";
import {
  CAUSE_COLLISION,
  CAUSE_UNDER_CONTINENT,
  CAUSE_UNDER_SEA_FLOOR,
  isContinent,
  packPush,
  turnBack,
} from "../crust";
import {
  boundaryTag,
  CAUSE_RIFT,
  NO_TRENCH_KM,
  tagCause,
  tagClosing,
  tagDistance,
  tagFresh,
} from "../tags";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/**
 * Extension begins while continental crust still bridges a separating
 * plate boundary. Its distance and opening rate drive conservative strain
 * transport; the crust becomes ocean only when it has actually thinned.
 */
export function surveyExtension(world: World, parcel: Parcel, center: Node) {
  const distance = float(NO_TRENCH_KM).toVar();
  const opening = float(0).toVar();
  const nearest = parcel.tag.toVar();
  const facing = vec3(0).toVar();
  const otherSpin = vec3(0).toVar();
  const boundaryEdges = float(0).toVar();
  const edgeLength = float(0).toVar();
  return {
    visit(theirCenter: Node, rest: Node, crust: Node, tag: Node) {
      const edge = theirCenter.sub(center).toVar();
      const km = length(edge)
        .mul(0.5)
        .min(1)
        .asin()
        .mul(2 * PLANET_RADIUS_KM)
        .toVar();
      const same = rest.w.equal(parcel.plate);
      If(same.not().and(isContinent(crust)), () => {
        facing.addAssign(edge);
        otherSpin.addAssign(world.plateSpin(rest.w));
        boundaryEdges.addAssign(1);
        edgeLength.addAssign(km);
      });
      const candidate = tagDistance(tag.x).add(km).toVar();
      If(same.and(tagCause(tag.x).equal(CAUSE_RIFT)).and(candidate.lessThan(distance)), () => {
        distance.assign(candidate);
        opening.assign(tagClosing(tag.x));
        nearest.assign(tag);
      });
    },
    settle() {
      If(parcel.continent.greaterThan(0.5).and(tagFresh(parcel.tag.x).not()), () => {
        // Average the contact normal before measuring opening, so a straight
        // transform is not misread as alternating extension on diagonal edges.
        const normal = facing.div(max(length(facing), 1e-9)).toVar();
        const relative = cross(
          otherSpin.div(max(boundaryEdges, 1)).sub(world.plateSpin(parcel.plate)),
          center,
        ).toVar();
        const separates = dot(relative, normal).mul(PLANET_RADIUS_KM).toVar();
        If(
          boundaryEdges
            .greaterThan(0)
            .and(separates.greaterThan(0.5))
            .and(separates.greaterThan(length(relative).mul(PLANET_RADIUS_KM * 0.1))),
          () => {
            distance.assign(edgeLength.div(boundaryEdges).mul(0.5));
            opening.assign(separates);
            nearest.assign(
              vec4(
                float(CAUSE_RIFT),
                packPush(turnBack(world.plateRotation(parcel.plate), normal.negate())),
                parcel.tag.w,
              ),
            );
          },
        );
        // Competing boundaries partition a plate by physical distance. A
        // remote rift must not replace a nearer compressive margin merely
        // because extension is settled after trench propagation.
        const cause = tagCause(parcel.tag.x);
        const compression = cause
          .equal(CAUSE_COLLISION)
          .or(cause.equal(CAUSE_UNDER_CONTINENT))
          .or(cause.equal(CAUSE_UNDER_SEA_FLOOR));
        const nearer = compression.not().or(distance.lessThan(tagDistance(parcel.tag.x)));
        If(distance.lessThan(NO_TRENCH_KM).and(nearer), () => {
          parcel.tag.assign(
            vec4(
              boundaryTag(float(CAUSE_RIFT), float(0), distance, opening),
              nearest.yz,
              parcel.tag.w,
            ),
          );
        });
      });
    },
  };
}
