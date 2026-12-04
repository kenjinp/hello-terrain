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
  COUNTER_GRIP,
  COUNTER_PULL,
  COUNTER_RESIST,
  COUNTER_TRENCH,
  FORCE_SCALE,
  OROGENY_STRESS,
  PLATE_SIM_MAX_RATE,
  SEA_LEVEL_CRUST,
  TYPICAL_CLOSING,
} from "../constants";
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
import { addTorque } from "./plateForces";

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
  // Sea floor going under is squeezed by how fast it goes: the faster, the
  // more of it melts under the upper plate.
  const byRate = closing.div(PLATE_SIM_MAX_RATE * TYPICAL_CLOSING);
  // Colliding continents hold each other nearly still, so their speed says
  // little. What crumples them is the stress across the join: the load each
  // plate is putting on its collisions (see `plates/forces.ts`), taken
  // across this boundary and averaged between the two.
  const stress = select(
    length(facing).greaterThan(world.cellAngle * 0.05),
    dot(
      cross(world.plateLoad(arrival.underPlate).sub(world.plateLoad(upperPlate)), center),
      normalize(facing),
    ).mul(0.5),
    float(0),
  );
  const force = select(
    lowerLand.and(upperLand),
    max(byRate, stress.div(OROGENY_STRESS)),
    byRate,
  );
  const squeeze = clamp(force, 0, 1)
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

  // Continent cannot sink, so what arrives at a collision stays: the crust
  // carried into the join thickens the crust already there, and by
  // isostasy that is what raises it. Each side of the join takes half.
  If(lowerContinent.and(upperContinent).and(closing.greaterThan(0)), () => {
    const cellsPerStep = clamp(closing.mul(world.uniforms.years).div(world.cellAngle), 0, 0.5);
    const arriving = max(arrival.underCrust.x, 0).add(SEA_LEVEL_CRUST);
    arrival.crust.x.addAssign(arriving.mul(cellsPerStep).mul(0.5));
  });

  // The forces this meeting puts on the two plates (see `plates/forces.ts`).
  // A cell stands for its own width of boundary, in thousands of km.
  const boundary = world.cellKm / 1000;
  If(squeeze.greaterThan(0), () => {
    If(lowerLand.and(upperLand), () => {
      // Land pressed on land. The join is strong against sliding: each
      // drags on the other in proportion to how fast they are moving past
      // each other along it. Closing head on is not held back this way;
      // that is the mountains' job, below.
      const towards = facing.div(max(length(facing), 1e-6)).toVar();
      const sliding = relative.sub(towards.mul(max(dot(relative, towards), 0)));
      const grip = cross(center, sliding.div(PLATE_SIM_MAX_RATE)).mul(boundary).toVar();
      addTorque(world, upperPlate, COUNTER_GRIP, grip);
      addTorque(world, arrival.underPlate, COUNTER_GRIP, grip.negate());
      // And the belt pushes back: high ground bears outward on both plates
      // with a force that goes as its height squared. This is what brings a
      // collision to a halt, once the mountains are high enough.
      const height = max(arrival.crust.x, 0);
      const outward = cross(center, towards)
        .mul(height.mul(height).mul(boundary))
        .toVar();
      addTorque(world, upperPlate, COUNTER_RESIST, outward);
      addTorque(world, arrival.underPlate, COUNTER_RESIST, outward.negate());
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
        world.counters.node.element(
          world.counterRow(arrival.underPlate).add(uint(COUNTER_TRENCH)),
        ),
        uint(sinking.mul(FORCE_SCALE)),
      );
    });
  });
}
