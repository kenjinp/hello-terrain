import { hexCanonical, hexCenter, hexNeighbor } from "@hello-terrain/hex/tsl";
import {
  If,
  cross,
  dot,
  floor,
  float,
  int,
  ivec2,
  max,
  normalize,
  pow,
  select,
  vec3,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_MAX_RATE, WEDGE_SHARE } from "../constants";
import { CAUSE_UNDER_CONTINENT, elevationOf, isContinent, turn, unpackPush } from "../crust";
import type { World } from "../world";

/**
 * Deformation relative to a rigid plate, in its own frame (radians/Myr).
 * Stress-driven shortening carries existing crust inland. Its cubic stress
 * dependence confines deformation to the loaded margin; no crust is added.
 */
export function shorteningVelocity(world: World, crust: Node, tag: Node): Node {
  const active = isContinent(crust).and(floor(tag.x).equal(CAUSE_UNDER_CONTINENT));
  return select(
    active,
    unpackPush(tag)
      .mul(pow(max(crust.y, 0), 3))
      .mul(world.uniforms.mountainRate)
      .mul(PLATE_SIM_MAX_RATE),
    vec3(0),
  );
}

/**
 * Conservative transport of the three rock columns. Ownership and material
 * coordinates may choose a representative parcel, but rock is exchanged
 * across each edge once, with the same outgoing amount at its source and
 * incoming amount at its destination. A patched ownership hole therefore
 * receives rock from its neighbours, never a duplicate column.
 *
 * On a regular hexagon the edge-length/cell-area ratio is 2/(3*spacing).
 * A bounded quadratic reconstruction reduces the numerical spreading of
 * narrow volcanic columns while keeping every outgoing column nonnegative. Nothing here is a rate per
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
) {
  const rest = world.rest.read[0].element(slot).toVar();
  const crust = world.crust.read[0].element(slot).toVar();
  const tag = world.tag.read[0].element(slot).toVar();
  const years = world.uniforms.years;
  const deformation = (r: Node, c: Node, t: Node) =>
    turn(world.plateRotation(max(r.w, 1)), shorteningVelocity(world, c, t));
  const mine = deformation(rest, crust, tag).toVar();
  const columnOf = (r: Node, c: Node, t: Node) => vec3(c.x, r.z, t.w);
  const remaining = columnOf(rest, crust, tag).toVar();
  const rock = vec3(0).toVar();
  const continentalShare = float(0).toVar();
  const continentalRest = vec4(rest).toVar();
  const continentalCrust = vec4(crust).toVar();
  const continentalTag = vec4(tag).toVar();

  const faceColumn = (at: Node, ahead: Node, column: Node, next: Node, courant: Node) => {
    // Only the reconstruction uses this upstream sample. On the folded
    // outer seam a clamped stencil falls back to a smaller slope. The edge
    // flux itself is identical at both ends, including at square cells.
    const behind = hexCanonical(at.mul(2).sub(ahead).clamp(-world.n, world.n), int(world.level));
    const backSlot = world.slotOfCell(behind).toVar();
    const previous = columnOf(
      world.rest.read[0].element(backSlot),
      world.crust.read[0].element(backSlot),
      world.tag.read[0].element(backSlot),
    ).toVar();
    // Integrate the quadratic through the donor cell over this swept face.
    // At smooth extrema the curvature term preserves the peak instead of
    // reverting to first-order upwind. The bound limits a single face's
    // reconstruction to a nonnegative share of its donor column.
    const slope = next.sub(previous).mul(0.25).mul(courant.oneMinus());
    const curvature = next
      .sub(column.mul(2))
      .add(previous)
      .mul(float(1).sub(courant.mul(3)).add(courant.mul(courant).mul(2)))
      .div(12);
    return column.add(slope).add(curvature).clamp(vec3(0), column.mul(1.5));
  };

  const deposit = (r: Node, c: Node, t: Node, amount: Node) => {
    const column = amount.toVar();
    If(isContinent(c).and(column.x.greaterThan(continentalShare)), () => {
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
      column.z.mulAssign(select(elevationOf(r, c, t).greaterThan(0), 1, 0));
    });
    rock.addAssign(column);
  };

  const neighbours = Array.from({ length: 6 }, (_, k) => {
    const neighbour = hexNeighbor(cell, int(world.level), int(k)).toVar();
    const at = hexCenter(neighbour.xy, int(world.level)).toVar();
    const edge = at.sub(center).toVar();
    return {
      cell: neighbour.xy,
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
      const beforeScore = float(-2).toVar();
      const afterScore = float(-2).toVar();
      for (const beside of neighbours) {
        if (beside === neighbour) continue;
        const score = dot(neighbour.direction, beside.direction).toVar();
        const side = dot(cross(edge, beside.edge), center).toVar();
        If(beside.valid.and(side.greaterThan(0)).and(score.greaterThan(afterScore)), () => {
          after.assign(beside.at);
          afterScore.assign(score);
        });
        If(beside.valid.and(side.lessThan(0)).and(score.greaterThan(beforeScore)), () => {
          before.assign(beside.at);
          beforeScore.assign(score);
        });
      }
      // A rigid rotation has stream function spin · position. Its integral
      // through an edge is the difference at the edge's two vertices. These
      // differences telescope around a cell, so rigid rotation cannot change
      // a uniform column even where the spherical hexagons are distorted.
      const face = normalize(center.add(theirCenter).add(after))
        .sub(normalize(center.add(theirCenter).add(before)))
        .mul(world.cellCount / (4 * Math.PI))
        .toVar();
      const scale = years
        .mul(2 / 3)
        .div(max(dot(edge, edge), 1e-12))
        .toVar();
      const outgoing = max(
        dot(world.plateSpin(max(rest.w, 1)), face)
          .mul(years)
          .add(dot(mine, edge).mul(scale)),
        0,
      ).toVar();
      const incoming = max(
        dot(world.plateSpin(max(theirRest.w, 1)), face)
          .mul(years)
          .add(dot(deformation(theirRest, theirCrust, theirTag), edge).mul(scale))
          .negate(),
        0,
      ).toVar();
      const myColumn = columnOf(rest, crust, tag).toVar();
      const theirColumn = columnOf(theirRest, theirCrust, theirTag).toVar();
      remaining.subAssign(
        faceColumn(cell, theirCell, myColumn, theirColumn, outgoing.mul(1.5)).mul(outgoing),
      );
      deposit(
        theirRest,
        theirCrust,
        theirTag,
        faceColumn(theirCell, cell, theirColumn, myColumn, incoming.mul(1.5)).mul(incoming),
      );
    });
  }
  deposit(rest, crust, tag, remaining);
  return { rock, continentalRest, continentalCrust, continentalTag };
}
