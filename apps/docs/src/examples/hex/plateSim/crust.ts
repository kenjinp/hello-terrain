import {
  abs,
  cross,
  exp,
  float,
  floor,
  max,
  normalize,
  select,
  sign,
  sqrt,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { CONTINENT_MIN, RIDGE_HEIGHT, SEA_LEVEL_CRUST } from "./constants";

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
 * - `crust`: (continental crust, squeeze 0..1, heat 0..1, age)
 * - `tag`:   (what is squeezing it, + 0.5 while right on the overlap;
 *            the direction the push came from as two numbers; volcanic rock)
 */

export const SEA_FLOOR = 0;
export const CONTINENT = 1;
/** Volcanic land: sea floor whose pile of volcanic rock breaks the surface. */
export const ISLAND = 2;

/** What is squeezing a parcel. */
export const CAUSE_COLLISION = 1;
export const CAUSE_UNDER_CONTINENT = 2;
export const CAUSE_UNDER_SEA_FLOOR = 3;
/** Sea floor bending down towards the trench it is about to go under. */
export const CAUSE_SINKING = 4;

/**
 * A direction as two numbers and back (the octahedral map). The rest
 * position never changes once a parcel exists, so nothing is lost by
 * packing it; it frees the number the sediment is kept in.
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
 * How deep bare sea floor of an age lies: new and hot at a ridge (2,400 m
 * down), sinking as it cools, and levelling off near 5,700 m once it is
 * older than about 100 million years, as Earth's does.
 */
const COOLED_DEPTH = 0.41;
const COOLING_MYR = 45;
export const oceanDepth = (age: Node) =>
  float(RIDGE_HEIGHT).sub(float(COOLED_DEPTH).mul(float(1).sub(exp(age.div(-COOLING_MYR)))));
export const oceanDepthCpu = (age: number) =>
  RIDGE_HEIGHT - COOLED_DEPTH * (1 - Math.exp(-age / COOLING_MYR));

/**
 * Height above sea level, from the column. Crust floats: continental crust
 * of the thickness that stands at sea level is `SEA_LEVEL_CRUST`, and more
 * or less than that stands higher or lower by the difference, though never
 * lower than bare sea floor of its age. Sediment and volcanic rock lie on
 * top, each kept as the height it adds. (The rock under a pile of sediment
 * sinks beneath its weight, so the pile is thicker than the height it
 * adds: see `SEDIMENT_FLOATS`.)
 * Sea floor about to go under another plate is bent down by `bend`
 * (`trenchBend`).
 */
export const elevationFrom = (
  continental: Node,
  age: Node,
  sediment: Node,
  volcanic: Node,
  bend: Node,
) => max(oceanDepth(age), continental.sub(SEA_LEVEL_CRUST)).add(sediment).add(volcanic).sub(bend);
/** `flex` is how far the plate under the column is bent up or down (`systems/flex.ts`). */
export const elevationOf = (rest: Node, crust: Node, tag: Node, flex: Node | number = 0) =>
  elevationFrom(crust.x, crust.w, rest.z, tag.w, trenchBend(tag.x, crust.y)).add(flex);
export const elevationCpu = (
  continental: number,
  age: number,
  sediment: number,
  volcanic: number,
  bend: number,
) => Math.max(oceanDepthCpu(age), continental - SEA_LEVEL_CRUST) + sediment + volcanic - bend;

/**
 * A trench. A plate going under another is bent down as it nears the edge:
 * deepest at the edge itself, by about 2,800 m, and back to its own level a
 * couple of hundred km out. The squeeze on sinking floor says how near the
 * edge it is (`squeeze.ts`): it is 1 at the edge and fades with distance.
 */
const TRENCH_DEPTH = 0.35;
export const trenchBend = (cause: Node, squeeze: Node) =>
  select(
    floor(cause).equal(CAUSE_SINKING),
    squeeze.mul(squeeze).mul(squeeze).mul(TRENCH_DEPTH),
    float(0),
  );
export const trenchBendCpu = (cause: number, squeeze: number) =>
  Math.floor(cause) === CAUSE_SINKING ? squeeze ** 3 * TRENCH_DEPTH : 0;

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

/** Turn a vector by a quaternion, and by its inverse. */
export const turn = (q: Node, v: Node) =>
  v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
export const turnBack = (q: Node, v: Node) => turn(vec4(q.xyz.negate(), q.w), v);

export const one = (condition: Node) => select(condition, float(1), float(0));
export const rgb = (hex: number) =>
  vec3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
