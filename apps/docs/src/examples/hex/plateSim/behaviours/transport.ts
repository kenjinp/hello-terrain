import { materialPlate } from "../material";
import {
  If,
  cross,
  dot,
  float,
  exp,
  int,
  ivec2,
  max,
  min,
  normalize,
  pow,
  select,
  sign,
  vec3,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_MAX_RATE, PLANET_RADIUS_KM, WEDGE_SHARE } from "../constants";
import { CAUSE_UNDER_CONTINENT, elevationOf, isContinent, turn, unpackPush } from "../crust";
import { CAUSE_RIFT, tagCause, tagClosing, tagDistance } from "../tags";
import type { World } from "../world";
import { triangleVertex } from "./triangleVertex";
import { multiplyFloatPair } from "./pairedFloat";

/** An already prepared material-motion interval. Rates are held world-space
 * fields; the material-coordinate increment already includes the interval.
 * All callbacks share immutable published motion through this move pass. */
export type MaterialMotion = {
  restIncrement: (plate: Node, restPosition: Node) => Node;
  velocity: (plate: Node, position: Node) => Node;
  /** Paired outward angular-area rate, before×after pointing inward. */
  outwardFaceFlux: (plate: Node, before: Node, after: Node) => Node;
};
export type TransportEdge = {
  slot: Node;
  otherSlot: Node;
  center: Node;
  otherCenter: Node;
  before: Node;
  after: Node;
  rest: Node;
  crust: Node;
  tag: Node;
  otherRest: Node;
  otherCrust: Node;
  otherTag: Node;
};

/**
 * Deformation relative to a rigid plate, in its own frame (radians/Myr).
 * Stress-driven shortening carries existing crust inland. Its cubic stress
 * dependence confines deformation to the loaded margin; no crust is added.
 */
export function shorteningVelocity(world: World, crust: Node, tag: Node): Node {
  const active = isContinent(crust).and(tagCause(tag.x).equal(CAUSE_UNDER_CONTINENT));
  const shortening = select(
    active,
    pow(max(crust.y, 0), 3).mul(world.uniforms.mountainRate).mul(PLATE_SIM_MAX_RATE),
    float(0),
  );
  // Distributed extension over the thermal lithosphere's ~100-km width.
  // Near the join, each side lags its rigid plate by half the opening rate;
  // the gradient of that lag stretches and thins the existing rock.
  const extension = select(
    isContinent(crust).and(tagCause(tag.x).equal(CAUSE_RIFT)),
    tagClosing(tag.x)
      .mul(-0.5 / PLANET_RADIUS_KM)
      .mul(exp(tagDistance(tag.x).div(-100))),
    float(0),
  );
  return unpackPush(tag).mul(shortening.add(extension));
}

/**
 * Conservative transport of the three rock columns. Ownership and material
 * coordinates may choose a representative parcel, but rock is exchanged
 * across each edge once, with the same outgoing amount at its source and
 * incoming amount at its destination. A patched ownership hole therefore
 * receives rock from its neighbours, never a duplicate column.
 *
 * On a regular hexagon the edge-length/cell-area ratio is 2/(3*spacing).
 * A quadratic reconstruction with a monotone fallback at sharp contacts
 * reduces numerical spreading while keeping outgoing columns nonnegative. Nothing here is a rate per
 * cell: velocity is angular distance per Myr and the edge distance supplies
 * the spatial scale.
 */
export function transportCrust(
  world: World,
  slot: Node,
  cell: Node,
  center: Node,
  destinationPlate: Node,
  subducting: Node,
  visitEdge?: (edge: TransportEdge) => void,
  motion?: MaterialMotion,
) {
  const rest = world.rest.read[0].element(slot).toVar();
  const crust = world.crust.read[0].element(slot).toVar();
  const tag = world.tag.read[0].element(slot).toVar();
  const years = world.years;
  const deformation = (r: Node, c: Node, t: Node) =>
    turn(world.plateRotation(max(r.w, 1)), shorteningVelocity(world, c, t));
  const mine = motion ? undefined : deformation(rest, crust, tag).toVar();
  const columnOf = (r: Node, c: Node, t: Node) => vec3(c.x, r.z, t.w);
  const remaining = columnOf(rest, crust, tag).toVar();
  const rock = vec3(0).toVar();
  const provenance = world.provenance ? vec3(0).toVar() : undefined;
  const remainingTrace = world.provenance?.element(0, slot).xyz.toVar();
  const fraction = (trace: Node, column: Node) => trace.div(max(column, vec3(1e-20))).clamp(0, 1);
  const continentalShare = float(0).toVar();
  const continentalRest = vec4(rest).toVar();
  const continentalCrust = vec4(crust).toVar();
  const continentalTag = vec4(tag).toVar();

  const faceColumn = (at: Node, ahead: Node, column: Node, next: Node, courant: Node) => {
    // Only the reconstruction uses this upstream sample. On the folded
    // outer seam a clamped stencil falls back to a smaller slope. The edge
    // flux itself is identical at both ends, including at square cells.
    const behind = world.geometry.canonical(at.mul(2).sub(ahead).clamp(-world.n, world.n));
    const backSlot = world.slotOfCell(behind).toVar();
    const previous = columnOf(
      world.rest.read[0].element(backSlot),
      world.crust.read[0].element(backSlot),
      world.tag.read[0].element(backSlot),
    ).toVar();
    // Continental and sedimentary contacts use the monotone reconstruction.
    // Smooth volcanic piles can retain curvature, with the same fallback at
    // sharp contacts. Both choices exchange identical fluxes at each edge.
    const reconstruct = (p: Node, c: Node, n: Node, smoothPile = false) => {
      const left = c.sub(p).toVar();
      const right = n.sub(c).toVar();
      const curvature = right.sub(left).toVar();
      const slope = select(
        left.mul(right).greaterThan(0),
        sign(left).mul(min(left.abs().mul(2), right.abs().mul(2), left.add(right).abs().mul(0.5))),
        float(0),
      ).toVar();
      const linear = c.add(slope.mul(courant.oneMinus()).mul(0.5)).toVar();
      if (!smoothPile) return linear;
      const quadratic = c
        .add(n.sub(p).mul(0.25).mul(courant.oneMinus()))
        .add(curvature.mul(float(1).sub(courant.mul(3)).add(courant.mul(courant).mul(2))).div(12))
        .toVar();
      const smooth = curvature
        .abs()
        .lessThanEqual(p.abs().add(c.abs().mul(2)).add(n.abs()).mul(0.2))
        .and(quadratic.greaterThanEqual(min(c, n)))
        .and(quadratic.lessThanEqual(max(c, n)));
      return select(smooth, quadratic, linear).clamp(0, c.mul(1.5));
    };
    return vec3(
      reconstruct(previous.x, column.x, next.x),
      reconstruct(previous.y, column.y, next.y),
      reconstruct(previous.z, column.z, next.z, true),
    );
  };

  const deposit = (r: Node, c: Node, t: Node, amount: Node, traced?: Node) => {
    const column = amount.toVar();
    const retainedTrace = traced?.toVar();
    If(materialPlate(c.z).greaterThan(0).and(column.x.greaterThan(continentalShare)), () => {
      continentalShare.assign(column.x);
      continentalRest.assign(r);
      continentalCrust.assign(c);
      continentalTag.assign(t);
    });
    // Continental rock cannot be subducted. When ocean floor changes
    // owner, half its sediment is scraped off and an emerged volcanic
    // island is accreted; the rest of its cover goes down with the slab.
    If(subducting.and(r.w.notEqual(destinationPlate)).and(isContinent(c).not()), () => {
      // x records continental material, including a thin diluted fringe.
      // Buoyancy thresholds decide ownership, never whether this rock exists.
      column.y.mulAssign(WEDGE_SHARE);
      const island = select(elevationOf(r, c, t).greaterThan(0), 1, 0);
      column.z.mulAssign(island);
      if (retainedTrace) {
        retainedTrace.y.mulAssign(WEDGE_SHARE);
        retainedTrace.z.mulAssign(island);
      }
    });
    rock.addAssign(column);
    if (provenance && retainedTrace) provenance.addAssign(retainedTrace);
  };

  const neighbours = Array.from({ length: 6 }, (_, k) => {
    const neighbour = world.geometry.neighbor(cell, int(k)).toVar();
    const at = world.geometry.center(neighbour.xy).toVar();
    const edge = at.sub(center).toVar();
    return {
      cell: neighbour.xy,
      slot: world.slotOfCell(neighbour.xy).toVar(),
      valid: neighbour.z.equal(1),
      at,
      edge,
      direction: normalize(edge).toVar(),
    };
  });
  for (const neighbour of neighbours) {
    If(neighbour.valid, () => {
      const theirCell = ivec2(neighbour.cell);
      const theirSlot = world.slotOfCell(theirCell).toVar();
      const theirCenter = neighbour.at;
      const theirRest = world.rest.read[0].element(theirSlot).toVar();
      const theirCrust = world.crust.read[0].element(theirSlot).toVar();
      const theirTag = world.tag.read[0].element(theirSlot).toVar();
      const edge = neighbour.edge;
      const before = center.toVar();
      const after = center.toVar();
      const beforeSlot = slot.toVar();
      const afterSlot = slot.toVar();
      const beforeScore = float(-2).toVar();
      const afterScore = float(-2).toVar();
      for (const beside of neighbours) {
        if (beside === neighbour) continue;
        const score = dot(neighbour.direction, beside.direction).toVar();
        const side = dot(cross(edge, beside.edge), center).toVar();
        If(beside.valid.and(side.greaterThan(0)).and(score.greaterThan(afterScore)), () => {
          after.assign(beside.at);
          afterSlot.assign(beside.slot);
          afterScore.assign(score);
        });
        If(beside.valid.and(side.lessThan(0)).and(score.greaterThan(beforeScore)), () => {
          before.assign(beside.at);
          beforeSlot.assign(beside.slot);
          beforeScore.assign(score);
        });
      }
      // A rigid rotation has stream function spin · position. Its integral
      // through an edge is the difference at the edge's two vertices. These
      // differences telescope around a cell, so rigid rotation cannot change
      // a uniform column even where the spherical hexagons are distorted.
      const vertexAfter = triangleVertex(
        slot,
        center,
        theirSlot,
        theirCenter,
        afterSlot,
        after,
      ).toVar();
      const vertexBefore = triangleVertex(
        slot,
        center,
        theirSlot,
        theirCenter,
        beforeSlot,
        before,
      ).toVar();
      visitEdge?.({
        slot,
        otherSlot: theirSlot,
        center,
        otherCenter: theirCenter,
        before: vertexBefore,
        after: vertexAfter,
        rest,
        crust,
        tag,
        otherRest: theirRest,
        otherCrust: theirCrust,
        otherTag: theirTag,
      });
      const face = vertexAfter
        .sub(vertexBefore)
        .mul(world.cellCount / (4 * Math.PI))
        .toVar();
      const scale = years
        .mul(2 / 3)
        .div(max(dot(edge, edge), 1e-12))
        .toVar();
      const motionFraction = (plate: Node) => {
        const paired = multiplyFloatPair(
          multiplyFloatPair(
            motion!.outwardFaceFlux(max(plate, 1), vertexBefore, vertexAfter),
            years,
          ),
          float(world.cellCount / (4 * Math.PI)),
        ).toVar();
        return paired.x.add(paired.y);
      };
      const outgoing = max(
        motion
          ? motionFraction(rest.w)
          : dot(world.plateSpin(max(rest.w, 1)), face)
              .mul(years)
              .add(dot(mine!, edge).mul(scale)),
        0,
      ).toVar();
      const incoming = max(
        (motion
          ? motionFraction(theirRest.w)
          : dot(world.plateSpin(max(theirRest.w, 1)), face)
              .mul(years)
              .add(dot(deformation(theirRest, theirCrust, theirTag), edge).mul(scale))
        ).negate(),
        0,
      ).toVar();
      const myColumn = columnOf(rest, crust, tag).toVar();
      const theirColumn = columnOf(theirRest, theirCrust, theirTag).toVar();
      const sent = faceColumn(cell, theirCell, myColumn, theirColumn, outgoing.mul(1.5))
        .mul(outgoing)
        .toVar();
      const received = faceColumn(theirCell, cell, theirColumn, myColumn, incoming.mul(1.5))
        .mul(incoming)
        .toVar();
      remaining.subAssign(sent);
      if (remainingTrace && world.provenance)
        remainingTrace.subAssign(
          sent.mul(fraction(world.provenance.element(0, slot).xyz, myColumn)),
        );
      deposit(
        theirRest,
        theirCrust,
        theirTag,
        received,
        world.provenance
          ? received.mul(fraction(world.provenance.element(0, theirSlot).xyz, theirColumn))
          : undefined,
      );
    });
  }
  deposit(rest, crust, tag, remaining, remainingTrace);
  return { provenance, rock, continentalRest, continentalCrust, continentalTag };
}
