import {
  abs,
  cross,
  dot,
  exp,
  float,
  max,
  min,
  normalize,
  select,
  sign,
  sqrt,
  uint,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { slabFlexure, slabFlexureCpu } from "./behaviours/flexure";
import { settleTagWord } from "./tags";
import { CONTINENT_MIN, RIDGE_HEIGHT, SEA_LEVEL_CRUST, SEA_METRES } from "./constants";

/**
 * The crust column: what a parcel of crust is made of, how that is packed
 * into its three records, and what follows from it.
 *
 * A parcel is a column of rock. Three thicknesses are stored, all in the
 * same unit (the height they add to the surface; see `SEA_LEVEL_CRUST`):
 *
 * - continental crust (none under the open ocean; about 0.8 where a
 *   continent stands at sea level; more under mountains),
 * - sediment lying on top,
 * - volcanic rock piled on top,
 *
 * with the age of the plate underneath, which sets how deep bare sea floor
 * lies. Height above sea level and the kind of crust are not stored: they
 * are worked out from the column (`elevationOf`, `isContinent`), so no rule
 * can set them and leave the column disagreeing.
 *
 * The records:
 *
 * - `rest`:  (rest position as two numbers, sediment, plate number + 1)
 * - `crust`: (continental crust, squeeze 0..1, packed origin + heat, age)
 * - `tag`:   (packed boundary cause, freshness, distance and closing rate;
 *            the push direction as two numbers; volcanic rock)
 */

export const SEA_FLOOR = 0;
export const CONTINENT = 1;
/** Volcanic land: sea floor whose pile of volcanic rock breaks the surface. */
export const ISLAND = 2;

/** What is squeezing a parcel. */
export const CAUSE_COLLISION = 1;
export const CAUSE_UNDER_CONTINENT = 2;
export const CAUSE_UNDER_SEA_FLOOR = 3;

/**
 * A direction as two numbers and back (the octahedral map). Packing the
 * material coordinate frees the number the sediment is kept in.
 */
export const packDirection = (direction: Node) => {
  const d = vec3(direction).toVar();
  const p = d.xy.div(abs(d.x).add(abs(d.y)).add(abs(d.z))).toVar();
  const side = (v: Node) => select(v.greaterThanEqual(0), float(1), float(-1));
  return select(
    d.z.greaterThanEqual(0),
    p,
    vec2(float(1).sub(abs(p.y)).mul(side(p.x)), float(1).sub(abs(p.x)).mul(side(p.y))),
  );
};
export const unpackDirection = (packed: Node) => {
  const p = vec2(packed).toVar();
  const z = float(1).sub(abs(p.x)).sub(abs(p.y)).toVar();
  const fold = max(z.negate(), 0).toVar();
  return normalize(vec3(p.x.sub(sign(p.x).mul(fold)), p.y.sub(sign(p.y).mul(fold)), z));
};
/** The same two on the CPU. */
export function packDirectionCpu(x: number, y: number, z: number): [number, number] {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  const px = x / sum;
  const py = y / sum;
  if (z >= 0) return [px, py];
  return [(1 - Math.abs(py)) * (px >= 0 ? 1 : -1), (1 - Math.abs(px)) * (py >= 0 ? 1 : -1)];
}
export function unpackDirectionCpu(px: number, py: number): [number, number, number] {
  const z = 1 - Math.abs(px) - Math.abs(py);
  const fold = Math.max(-z, 0);
  const x = px - Math.sign(px) * fold;
  const y = py - Math.sign(py) * fold;
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

/** A parcel's rest record, and the parts of one. */
export const packRest = (position: Node, sediment: Node, plate: Node) =>
  vec4(packDirection(position), sediment, plate);
export const restPosition = (rest: Node) => unpackDirection(rest.xy);

/**
 * GDH1 plate cooling (Stein & Stein, 1992, doi:10.1038/359123a0).
 * Young lithosphere cools as a half-space; the finite plate approaches a
 * depth of 5,651 m instead of sinking indefinitely. Age is in Myr.
 */
export const oceanDepth = (age: Node) => {
  const elapsed = max(age, 0);
  return select(
    elapsed.lessThanEqual(20),
    float(RIDGE_HEIGHT).sub(sqrt(elapsed).mul(365 / SEA_METRES)),
    float(5651)
      .sub(exp(elapsed.mul(-0.0278)).mul(2473))
      .div(-SEA_METRES),
  );
};
export const oceanDepthCpu = (age: number) => {
  const elapsed = Math.max(age, 0);
  return elapsed <= 20
    ? RIDGE_HEIGHT - (365 * Math.sqrt(elapsed)) / SEA_METRES
    : -(5651 - 2473 * Math.exp(-0.0278 * elapsed)) / SEA_METRES;
};

/**
 * Height above sea level, from the column. Crust floats: continental crust
 * of the thickness that stands at sea level is `SEA_LEVEL_CRUST`, and more
 * or less than that stands higher or lower by the difference, though never
 * lower than bare sea floor of its age. Submerged sediment displaces water
 * and depresses its basement by half its thickness. Once the column reaches
 * sea level, no more water is displaced. Rock is retained in the column.
 */
export const elevationFrom = (
  continental: Node,
  age: Node,
  sediment: Node,
  volcanic: Node,
  boundary: Node = float(0),
) => {
  const basement = max(oceanDepth(age), continental.sub(SEA_LEVEL_CRUST))
    .add(volcanic)
    .add(slabFlexure(age, boundary));
  // Solving depression = 0.5 * submerged thickness includes the extra
  // accommodation the load itself creates; it does not depend on the grid.
  const depression = min(max(sediment, 0), max(basement.negate(), 0).mul(2)).mul(0.5);
  return basement.add(sediment).sub(depression);
};
export const elevationOf = (rest: Node, crust: Node, tag: Node) =>
  elevationFrom(crust.x, crust.w, rest.z, tag.w, tag.x);
export const elevationCpu = (
  continental: number,
  age: number,
  sediment: number,
  volcanic: number,
  boundary = 0,
) => {
  const basement =
    Math.max(oceanDepthCpu(age), continental - SEA_LEVEL_CRUST) +
    volcanic +
    slabFlexureCpu(age, boundary);
  const depression = Math.min(Math.max(sediment, 0), Math.max(-basement, 0) * 2) * 0.5;
  return basement + sediment - depression;
};

/** Continent: enough continental crust that it floats and cannot sink into the mantle. */
export const isContinent = (crust: Node) => crust.x.greaterThan(CONTINENT_MIN);
/** 0 sea floor, 1 continent, 2 volcanic island. */
export const kindFrom = (continent: Node, elevation: Node) =>
  select(
    continent,
    float(CONTINENT),
    select(elevation.greaterThan(0), float(ISLAND), float(SEA_FLOOR)),
  );

/** A tag as carried from step to step: the cause, without the "on the overlap" mark. */
export const settledTag = (tag: Node) => vec4(settleTagWord(tag.x), tag.yzw);

/**
 * A signed push direction as two numbers. Shortening needs its direction,
 * including the southern hemisphere. (0, 0) remains the no-push sentinel.
 */
export const packPush = (direction: Node) => {
  const d = vec3(direction).toVar();
  const packed = packDirection(select(dot(d, d).greaterThan(1e-12), d, vec3(0, 0, 1))).toVar();
  const polar = abs(packed.x).add(abs(packed.y)).lessThan(1e-3);
  return vec2(select(polar, float(1e-3), packed.x), packed.y);
};
export const hasPush = (tag: Node) => abs(tag.y).add(abs(tag.z)).greaterThan(5e-4);
export const unpackPush = (tag: Node) => unpackDirection(tag.yz);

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
