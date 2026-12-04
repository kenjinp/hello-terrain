import { abs, cross, float, floor, max, select, sqrt, uint, vec2, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { STRESS_SCALE } from "./constants";

/**
 * How a parcel of crust is packed into its buffers, and how to unpack it.
 *
 * `crust.y` holds two things in one number: the kind of crust as its whole
 * part, and how hard it is being squeezed (0..1, scaled by `STRESS_SCALE`)
 * as its fraction.
 *
 * `tag.x` holds what is doing the squeezing as its whole part, plus 0.5
 * while the parcel sits right on the overlap. `tag.yz` is the direction the
 * push came from, in the plate's rest frame so that it turns with the plate
 * (see `packPush`). `tag.w` is the volcanic rock piled on the parcel, as
 * height (see `behaviours/volcanism.ts`).
 */

export const SEA_FLOOR = 0;
export const CONTINENT = 1;
/** Volcanic land: islands built on sea floor by an arc or a hotspot. */
export const ISLAND = 2;

/** What is squeezing a parcel. */
export const CAUSE_COLLISION = 1;
export const CAUSE_UNDER_CONTINENT = 2;
export const CAUSE_UNDER_SEA_FLOOR = 3;

export const kindOf = (packed: Node) => floor(packed.add(0.25));
export const isLand = (packed: Node) => packed.greaterThan(0.5);
export const isContinent = (packed: Node) => kindOf(packed).equal(CONTINENT);
export const squeezeOf = (packed: Node) => packed.sub(kindOf(packed)).div(STRESS_SCALE);
export const packKind = (kind: Node, squeeze: Node) => kind.add(squeeze.mul(STRESS_SCALE));

/** A tag as carried from step to step: the cause, without the "on the overlap" mark. */
export const settledTag = (tag: Node) => vec4(floor(tag.x), tag.yzw);

/**
 * A push direction as two numbers. Folds look the same pushed from either
 * side, so only the line matters: the direction is stored pointing up
 * (z >= 0) and z is left out. (0, 0) means no push.
 */
export const packPush = (direction: Node) => {
  const d = vec3(direction).toVar();
  const up = select(d.z.lessThan(0), d.negate(), d).toVar();
  const flat = abs(up.x).add(abs(up.y)).lessThan(1e-3);
  return vec2(select(flat, float(1e-3), up.x), up.y);
};
export const hasPush = (tag: Node) => abs(tag.y).add(abs(tag.z)).greaterThan(5e-4);
export const unpackPush = (tag: Node) =>
  vec3(tag.y, tag.z, sqrt(max(float(1).sub(tag.y.mul(tag.y)).sub(tag.z.mul(tag.z)), 0)));

/**
 * Which plate is the upper one where two of the same kind meet. Decided per
 * plate, not per cell, or the two would interleave and shred each other.
 */
export const plateRank = (plate: Node) =>
  float(uint(plate).mul(uint(2654435761)).shiftRight(uint(20)));

/** Turn a vector by a quaternion, and by its inverse. */
export const turn = (q: Node, v: Node) =>
  v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
export const turnBack = (q: Node, v: Node) => turn(vec4(q.xyz.negate(), q.w), v);

export const one = (condition: Node) => select(condition, float(1), float(0));
export const rgb = (hex: number) =>
  vec3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
