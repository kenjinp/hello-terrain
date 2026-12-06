import {
  If,
  asin,
  atomicAdd,
  cross,
  int,
  max,
  min,
  normalize,
  round,
  sqrt,
  uint,
  vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import {
  COUNTER_CONTACTS,
  COUNTER_RESIST,
  FORCE_SCALE,
  PLANET_RADIUS_KM,
  CRUST_KM_PER_HEIGHT,
  SURFACE_KM_PER_HEIGHT,
} from "../constants";
import { elevationOf, isContinent } from "../crust";
import type { World } from "../world";
import { accumulatePlateContact, plateContactPair, PLATE_CONTACT_WORDS } from "./plateContact";
import { lithostaticForceTN } from "./lithostaticForce";

import type { TransportEdge } from "./transport";

/** Integrate equal/opposite continental tractions once per shared spherical edge. */
export function accumulateBoundaryForces(world: World, edge: TransportEdge) {
  const {
    slot,
    otherSlot,
    center,
    otherCenter,
    before,
    after,
    rest,
    crust,
    tag,
    otherRest,
    otherCrust,
    otherTag,
  } = edge;
  If(
    slot
      .lessThan(otherSlot)
      .and(rest.w.notEqual(otherRest.w))
      .and(rest.w.greaterThan(0))
      .and(otherRest.w.greaterThan(0))
      .and(isContinent(crust))
      .and(isContinent(otherCrust)),
    () => {
      const middle = normalize(center.add(otherCenter)).toVar();
      const along = normalize(after.sub(before)).toVar();
      const edgeKm = asin(min(after.sub(before).length().mul(0.5), 1))
        .mul(2 * PLANET_RADIUS_KM)
        .toVar();
      // The raw tensor stores a weighted axis; the consumer restores 2*cellKm.
      // At every supported grid level the dual edge is shorter than this bound.
      const axis = cross(middle, along)
        .mul(sqrt(edgeKm.div(2 * world.cellKm)))
        .toVar();
      const pair = plateContactPair(rest.w.sub(1), otherRest.w.sub(1));
      accumulatePlateContact(
        world.counters.node,
        pair.mul(PLATE_CONTACT_WORDS).add(COUNTER_CONTACTS),
        axis,
      );

      // Interpolate depth-integrated lithostatic pressure to the face.
      // Contact traction persists at zero relative speed and during unloading;
      // it disappears when continental columns no longer share an edge.
      const pressureOf = (r: Node, c: Node, t: Node) =>
        lithostaticForceTN(
          vec3(
            c.x.mul(CRUST_KM_PER_HEIGHT),
            r.z.mul(SURFACE_KM_PER_HEIGHT),
            t.w.mul(SURFACE_KM_PER_HEIGHT),
          ),
          elevationOf(r, c, t).mul(SURFACE_KM_PER_HEIGHT),
        );
      const pressure = max(
        pressureOf(rest, crust, tag)
          .add(pressureOf(otherRest, otherCrust, otherTag))
          .mul(0.5),
        0,
      );
      // A barycentric dual face is not generally normal to the line between
      // its cell centers. The exact spherical pressure torque is proportional
      // to (before-after). Quantize its vertex potential before differencing:
      // constant pressure then cancels exactly around a closed plate, including
      // folded grid seams. Pair publication is exactly equal/opposite.
      const scale = pressure.mul((PLANET_RADIUS_KM / 1000) * FORCE_SCALE).toVar();
      const start = before.mul(scale).toVar(),
        end = after.mul(scale).toVar();
      const first = world.counterRow(rest.w).add(COUNTER_RESIST);
      const second = world.counterRow(otherRest.w).add(COUNTER_RESIST);
      for (const component of ["x", "y", "z"] as const) {
        const k = { x: 0, y: 1, z: 2 }[component];
        const amount = int(round(start[component]))
          .sub(int(round(end[component])))
          .toVar();
        atomicAdd(world.counters.node.element(first.add(k)), uint(amount));
        atomicAdd(world.counters.node.element(second.add(k)), uint(amount.negate()));
      }
    },
  );
}
