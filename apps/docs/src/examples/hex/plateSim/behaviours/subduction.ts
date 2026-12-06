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
import {
  COUNTER_PULL,
  COUNTER_TRENCH,
  FORCE_SCALE,
  OROGENY_STRESS,
  PLATE_SIM_MAX_RATE,
  PLANET_RADIUS_KM,
  TYPICAL_CLOSING,
} from "../constants";
import {
  CAUSE_COLLISION,
  CAUSE_UNDER_CONTINENT,
  CAUSE_UNDER_SEA_FLOOR,
  isContinent,
  packPush,
  turnBack,
} from "../crust";
import { boundaryTag } from "../tags";
import type { World } from "../world";
import { type Arrival, facingFrom } from "./arrivals";
import { addTorque } from "./plateForces";
import type { MaterialMotion } from "./transport";

/**
 * Subduction: where two plates overlap, the one underneath is lost and the
 * one on top is squeezed.
 *
 * Under sea floor, how hard depends on how fast it is being driven under
 * (40% of top speed or more squeezes fully). Between continents it depends
 * on the stress across the join, and that is where squeeze is hardest. The squeeze is stored with the
 * upper parcel, along with what caused it and which way it came from; the
 * ageing pass spreads it inland and turns it into mountains or island arcs.
 *
 * It is also where the plates feel each other: the pull of a sinking slab
 * and the grip of colliding continents are added up here for each plate.
 */
export function subduct(world: World, center: Node, arrival: Arrival, motion?: MaterialMotion) {
  const upperPlate = arrival.rest.w;
  const relative = (
    motion
      ? motion.velocity(arrival.underPlate, center).sub(motion.velocity(upperPlate, center))
      : cross(world.plateSpin(arrival.underPlate).sub(world.plateSpin(upperPlate)), center)
  ).toVar();
  // From the lower plate's parcels towards the upper plate's.
  const facing = facingFrom(arrival.seen, center, upperPlate, arrival.underPlate);
  const closing = select(
    length(facing).greaterThan(world.cellAngle * 0.05),
    dot(relative, normalize(facing)),
    float(0),
  );
  const upperLand = arrival.land.greaterThan(0.5);
  const lowerLand = arrival.underLand.greaterThan(0.5);
  // Sea floor going under is squeezed by how fast it goes: the faster, the
  // more of it melts under the upper plate.
  const byRate = closing.div(PLATE_SIM_MAX_RATE * TYPICAL_CLOSING);
  // Colliding continents hold each other nearly still, so their speed says
  // little. What crumples them is the stress across the join: the load each
  // plate is putting on its collisions (see `systems/plateReactions.ts`), taken
  // across this boundary and averaged between the two.
  const stress = select(
    length(facing).greaterThan(world.cellAngle * 0.05),
    dot(
      cross(world.plateLoad(arrival.underPlate).sub(world.plateLoad(upperPlate)), center),
      normalize(facing),
    ).mul(0.5),
    float(0),
  );
  const force = select(lowerLand.and(upperLand), max(byRate, stress.div(OROGENY_STRESS)), byRate);
  const squeeze = clamp(force, 0, 1)
    .mul(select(lowerLand, float(1), float(0.7)))
    .toVar();
  arrival.crust.y.assign(max(arrival.crust.y, squeeze));

  const upperContinent = isContinent(arrival.crust);
  const lowerContinent = isContinent(arrival.underCrust);
  If(squeeze.greaterThan(0.02), () => {
    // Remember which way the push came from, in the plate's own frame so
    // that it turns with the plate. The extra 0.5 marks the overlap itself.
    const pushFrom = turnBack(
      world.plateRotation(upperPlate),
      facing.div(max(length(facing), 1e-6)),
    );
    arrival.tag.assign(
      vec4(
        boundaryTag(
          select(
            upperContinent,
            select(lowerContinent, float(CAUSE_COLLISION), float(CAUSE_UNDER_CONTINENT)),
            float(CAUSE_UNDER_SEA_FLOOR),
          ),
          float(1),
          float(0),
          max(closing, 0).mul(PLANET_RADIUS_KM),
        ),
        packPush(pushFrom),
        arrival.tag.w,
      ),
    );
  });

  // Rock crossing this boundary is counted and accreted by transportCrust.

  // The forces this meeting puts on the two plates (see `systems/plateReactions.ts`).
  // A cell stands for its own width of boundary, in thousands of km.
  const boundary = world.cellKm / 1000;
  If(squeeze.greaterThan(0), () => {
    If(lowerLand.and(upperLand), () => {
      // Legacy overlap count remains a diagnostic. Continental traction is
      // integrated over shared edges by boundaryForces, independently of closing speed.
      atomicAdd(world.counters.node.element(world.counterRow(upperPlate)), uint(1));
      atomicAdd(world.counters.node.element(world.counterRow(arrival.underPlate)), uint(1));
    }).ElseIf(lowerLand.not(), () => {
      // Sea floor going under: the sinking slab pulls the rest of its plate
      // towards the trench, harder the older and denser it is.
      const sinking = clamp(arrival.underCrust.w.div(80), 0.3, 1.5).mul(boundary).toVar();
      addTorque(
        world,
        arrival.underPlate,
        COUNTER_PULL,
        cross(center, facing.div(max(length(facing), 1e-6))).mul(sinking),
      );
      atomicAdd(
        world.counters.node.element(world.counterRow(arrival.underPlate).add(uint(COUNTER_TRENCH))),
        uint(sinking.mul(FORCE_SCALE)),
      );
    });
  });
}
