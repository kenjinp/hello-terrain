import {
  If,
  atomicAdd,
  clamp,
  cross,
  dot,
  float,
  length,
  max,
  normalize,
  select,
  uint,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_MAX_RATE } from "../constants";
import {
  CAUSE_COLLISION,
  CAUSE_UNDER_CONTINENT,
  CAUSE_UNDER_SEA_FLOOR,
  isContinent,
  isLand,
  kindOf,
  packPush,
  packKind,
  squeezeOf,
  turnBack,
} from "../crust";
import type { World } from "../world";
import { type Arrival, facingFrom } from "./arrivals";

/**
 * Subduction: where two plates overlap, the one underneath is lost and the
 * one on top is squeezed.
 *
 * How hard depends on how fast the lower plate is being driven under, and it
 * is hardest when continent meets continent. The squeeze is stored with the
 * upper parcel, along with what caused it and which way it came from; the
 * ageing pass spreads it inland and turns it into mountains or island arcs.
 */
export function subduct(world: World, center: Node, arrival: Arrival) {
  const upperPlate = arrival.rest.w;
  const relative = cross(
    world.plateSpin(arrival.underPlate).sub(world.plateSpin(upperPlate)),
    center,
  ).toVar();
  // From the lower plate's parcels towards the upper plate's.
  const facing = facingFrom(arrival.seen, center, upperPlate, arrival.underPlate);
  const closing = select(
    length(facing).greaterThan(world.cellAngle * 0.05),
    dot(relative, normalize(facing)),
    float(0),
  );
  const upperLand = isLand(arrival.crust.y);
  const lowerLand = isLand(arrival.underCrust.y);
  const squeeze = clamp(closing.div(PLATE_SIM_MAX_RATE), 0, 1)
    .mul(select(lowerLand, float(1), float(0.7)))
    .toVar();
  const upperKind = kindOf(arrival.crust.y);
  arrival.crust.y.assign(packKind(upperKind, max(squeezeOf(arrival.crust.y), squeeze)));

  const upperContinent = isContinent(arrival.crust.y);
  const lowerContinent = isContinent(arrival.underCrust.y);
  If(squeeze.greaterThan(0.02), () => {
    // Remember which way the push came from, in the plate's own frame so
    // that it turns with the plate. The extra 0.5 marks the overlap itself.
    const pushFrom = turnBack(
      world.plateRotation(upperPlate),
      facing.div(max(length(facing), 1e-6)),
    );
    arrival.tag.assign(
      vec4(
        select(
          upperContinent,
          select(lowerContinent, float(CAUSE_COLLISION + 0.5), float(CAUSE_UNDER_CONTINENT + 0.5)),
          float(CAUSE_UNDER_SEA_FLOOR + 0.5),
        ),
        packPush(pushFrom),
        arrival.tag.w,
      ),
    );
  });
  // Land pressed on land counts towards welding the two plates.
  If(lowerLand.and(upperLand).and(squeeze.greaterThan(0)), () => {
    atomicAdd(world.counters.node.element(world.counterRow(upperPlate)), uint(1));
    atomicAdd(world.counters.node.element(world.counterRow(arrival.underPlate)), uint(1));
  });
}
