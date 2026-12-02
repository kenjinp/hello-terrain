import { LAND_METRES, PLAINS, type PlateSim, SEA_METRES } from "@/examples/hex/plateSim";
import { isSkirtVertex, type ElevationCallback } from "@hello-terrain/three";
import {
  Fn,
  If,
  abs,
  cameraPosition,
  clamp,
  dot,
  float,
  max,
  min,
  mix,
  mx_noise_float,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  select,
  smoothstep,
  varying,
  vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";

/** Authalic Earth radius, in metres. */
export const EARTH_RADIUS = 6_371_007;
/** The elevation callback returns metres divided by this. */
export const EARTH_ELEVATION_SCALE = 10_000;

/**
 * The sea is drawn as terrain: the sea floor is flattened to between
 * -1 m and -11 m, and the depth is recovered from that in the colour node.
 * Land never goes below `LAND_FLOOR` metres, so the two cannot be confused
 * even with float32 rounding at Earth's radius (about half a metre).
 */
const SEA_SURFACE = -1;
const SEA_DEPTH_SCALE = 0.002;
const LAND_FLOOR = 2;

/** Octaves of detail noise: wavelengths from 1,600 km down to about 24 m. */
const OCTAVES = 17;
const FIRST_WAVELENGTH = 0.25;
/** Octave where mountain ridges start (wavelength about 50 km). */
const RIDGE_OCTAVE = 5;
/** Octave where hills start (about 25 km). */
const HILL_OCTAVE = 6;
/**
 * Averages of a ridge octave (the first, then the rest) and of the factor it
 * passes to the next, measured over 65,536 points on the GPU.
 */
const ridgeMean = (octave: number) => (octave === RIDGE_OCTAVE ? 0.39 : 0.29);
const RIDGE_CARRY = 0.73;
/** Average of all the ridge octaves summed. */
const RIDGE_TOTAL = 0.39 + 0.29;
/** Octaves the colour node evaluates per pixel for far-away ground. */
const FAR_OCTAVES = 8;

export type TectonicEarthParams = {
  /** The plate simulation the terrain is built from. */
  sim: PlateSim;
  innerTileSegments: number;
  /** How far ridges and valleys depart from the simulation's height in the highest ranges, in metres. */
  ridgeHeight: number;
  /** Height of hills on quiet ground, in metres. */
  hillHeight: number;
  seed: number;
};

export type TectonicEarthColorParams = TectonicEarthParams & { skirtScale: number };

/** The simulation's poles are on z; the terrain examples keep north on y. */
export const toSimulation = (direction: Node) =>
  vec3(direction.x, direction.z.negate(), direction.y);

/**
 * Bend the lookup direction with low-frequency noise, so coastlines wander
 * by about a cell. Shared by the elevation pass and the colour node: both
 * must look up the same place.
 */
function warpDirection(direction: Node, sim: PlateSim, seed: number): Node {
  const amount = Math.max(0.012, sim.cellAngle);
  const offset = vec3(seed * 1.37, seed * 0.71, seed * 2.11);
  const p = direction.mul(5).add(offset).toVar();
  const broad = vec3(
    mx_noise_float(p),
    mx_noise_float(p.add(vec3(19.3, 7.1, 33.7))),
    mx_noise_float(p.add(vec3(41.2, 17.9, 5.3))),
  );
  const p2 = direction.mul(23).add(offset).toVar();
  const fine = vec3(
    mx_noise_float(p2.add(vec3(3.1, 55.4, 9.9))),
    mx_noise_float(p2.add(vec3(27.6, 2.2, 61.8))),
    mx_noise_float(p2.add(vec3(13.4, 44.1, 8.7))),
  );
  return normalize(direction.add(broad.mul(amount)).add(fine.mul(amount * 0.3)));
}

/**
 * Height in metres at a unit direction (negative under the sea).
 *
 * The simulation supplies the height of each 40 km or so of ground: where
 * the sea is, how deep, where the plates have built ranges and how high. That
 * is used as it stands, on the same scale as the simulation's elevation view.
 * Noise adds what is finer than a cell, and how much depends on the place:
 * ridges and valleys where the ground is high or being squeezed, gentle hills
 * elsewhere, next to nothing on the sea floor.
 *
 * Octaves of noise finer than `finestAngle` are faded out; `octaves` caps
 * how many are evaluated at all.
 */
function reliefHeight(
  params: TectonicEarthParams,
  direction: Node,
  finestAngle: Node | null,
  octaves: number,
): Node {
  const crust = params.sim.sampleCrust(warpDirection(direction, params.sim, params.seed));
  const elevation = crust.elevation.toVar();
  const offset = vec3(params.seed * 0.53, params.seed * 1.91, params.seed * 0.29);
  const base = select(
    elevation.greaterThan(0),
    max(elevation.sub(PLAINS), 0).mul(LAND_METRES),
    elevation.mul(SEA_METRES),
  );
  // Rugged where the plates have raised the ground, or are squeezing it now.
  const rugged = clamp(smoothstep(0.12, 0.6, elevation).add(crust.squeeze.mul(0.6)), 0, 1.3)
    .mul(crust.land)
    .toVar();

  // Three bands of noise, each starting at the scale it belongs to:
  // regional swells from 1,600 km, ridges from 50 km, hills from 25 km.
  const swells = float(0).toVar();
  const ridges = float(0).toVar();
  const hills = float(0).toVar();
  const carry = float(1).toVar();
  for (let o = 0; o < octaves; o++) {
    const wavelength = FIRST_WAVELENGTH / 2 ** o;
    const octave = (weight: Node | number) => {
      // Stretched to fill -1..1; the clamp also stops a stray NaN from the
      // noise becoming a hole in the mesh.
      const noise = clamp(
        mx_noise_float(direction.div(wavelength).add(offset)).mul(2.2),
        -1,
        1,
      ).toVar();
      if (o < RIDGE_OCTAVE + 1) swells.addAssign(noise.mul(weight).mul(0.5 ** o));
      if (o >= HILL_OCTAVE) hills.addAssign(noise.mul(weight).mul(0.6 ** (o - HILL_OCTAVE)));
      // Ridged multifractal: each octave is scaled by the one before, so
      // detail gathers on the ridges and the valleys stay smooth.
      if (o >= RIDGE_OCTAVE) {
        const ridge = float(1).sub(abs(noise)).toVar();
        ridge.mulAssign(ridge.mul(carry));
        // A ridge octave is never negative, so one that is faded out is
        // replaced by its average. Otherwise coarse tiles would sit lower
        // than fine ones and the ground would step at every tile edge.
        ridges.addAssign(mix(float(ridgeMean(o)), ridge, weight).mul(0.5 ** (o - RIDGE_OCTAVE)));
        carry.assign(
          mix(float(RIDGE_CARRY), clamp(ridge.mul(2.5), 0, 1).mul(0.6).add(0.4), weight),
        );
      }
    };
    const skipped = () => {
      if (o < RIDGE_OCTAVE) return;
      ridges.addAssign(ridgeMean(o) * 0.5 ** (o - RIDGE_OCTAVE));
      carry.assign(RIDGE_CARRY);
    };
    if (finestAngle === null) {
      octave(1);
    } else {
      const weight = smoothstep(2, 4, float(wavelength).div(finestAngle)).toVar();
      If(weight.greaterThan(0), () => octave(weight)).Else(skipped);
    }
  }
  // Octaves not evaluated at all count as their average too.
  for (let o = Math.max(octaves, RIDGE_OCTAVE); o < OCTAVES; o++)
    ridges.addAssign(ridgeMean(o) * 0.5 ** (o - RIDGE_OCTAVE));

  // Noise is scaled to the ground it sits on: low plains and shallow shelves
  // get little, or the plains would be pocked with lakes and the shelves
  // with islands.
  // The divisor is about what the swells and hills can add up to at most, so
  // they never take more than three quarters of the ground's own height.
  const inland = clamp(base.abs().div(1400), 0, 1);
  return (
    base
      .add(swells.mul(250).mul(inland))
      .add(
        hills
          .mul(mix(float(120), float(params.hillHeight), crust.land))
          .mul(rugged.add(0.45))
          .mul(inland),
      )
      // The simulation's height is the average; ridges stand above it and
      // valleys cut below it by the same amount overall.
      .add(rugged.mul(ridges.sub(RIDGE_TOTAL)).mul(params.ridgeHeight))
  );
}

/**
 * Elevation for an Earth-sized terrain built from the plate simulation as it
 * stands when a tile is made.
 */
export function createTectonicEarthElevation(params: TectonicEarthParams): ElevationCallback {
  return ({ worldPosition, tileLevel }) => {
    const direction = toSimulation(normalize(worldPosition)).toVar();
    // Angle between neighbouring vertices of this tile: octaves finer than a
    // few vertices are left out, so distant tiles do not alias.
    const vertexSpacing = float(Math.PI / 2 / params.innerTileSegments)
      .div(pow(float(2), float(tileLevel)))
      .toVar();
    const height = reliefHeight(params, direction, vertexSpacing, OCTAVES).toVar();
    const sea = min(height.negate(), 5000).mul(-SEA_DEPTH_SCALE).add(SEA_SURFACE);
    return select(height.greaterThan(0), max(height, LAND_FLOOR), sea).div(EARTH_ELEVATION_SCALE);
  };
}

const rgb = (hex: number) =>
  vec3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
const pick = (value: Node, threshold: number, below: Node, above: Node) =>
  select(value.lessThan(threshold), below, above);

/** Lowland colour from temperature (-2/3..1, 0 = freezing) and moisture (0..1). */
function biomeColor(temperature: Node, moisture: Node): Node {
  const hot = pick(moisture, 0.2, rgb(0xdcbf7c), pick(moisture, 0.5, rgb(0xb0aa55), rgb(0x1f6b33)));
  const mild = pick(
    moisture,
    0.15,
    rgb(0xd3bd88),
    pick(moisture, 0.45, rgb(0x86a94f), rgb(0x3d7a3a)),
  );
  const cool = pick(
    moisture,
    0.15,
    rgb(0xa9a66a),
    pick(moisture, 0.5, rgb(0x4d7550), rgb(0x355e45)),
  );
  const frozen = pick(moisture, 0.12, rgb(0x9aa58a), rgb(0xeef3f7));
  return pick(
    temperature,
    0,
    frozen,
    pick(temperature, 0.35, cool, pick(temperature, 0.7, mild, hot)),
  );
}

/**
 * Colours for the terrain above: vegetation by latitude and height, rock on
 * steep ground, snow where it is cold, and the sea by depth.
 *
 * The plate simulation has no climate, so temperature is latitude and
 * altitude only, and moisture is the usual belts (wet at the equator, dry in
 * the subtropics, wet again in the mid-latitudes) with some noise.
 */
export function createTectonicEarthColor(params: TectonicEarthColorParams) {
  // Recovered in the vertex stage: subtracting two ~6.4e6 m float32 values
  // per fragment would flicker.
  const rawHeight = positionWorld.length().sub(float(EARTH_RADIUS));
  const meshHeight = varying(
    select(isSkirtVertex(params.innerTileSegments), rawHeight.add(params.skirtScale), rawHeight),
  );

  return Fn(() => {
    const direction = toSimulation(normalize(positionWorld)).toVar();
    // Near the camera the mesh has the real height. Far away its vertices are
    // hundreds of kilometres apart, which would turn coastlines into
    // staircases, so there the broad octaves are evaluated per pixel instead.
    // Sea is anything the mesh put below zero. Its depth is recovered from
    // the flattened height, which float32 rounds to about half a metre at
    // this radius, so shallow water can decode to a depth of nothing or
    // less: it is kept at least a metre deep so it still reads as sea.
    const nearHeight = select(
      meshHeight.lessThan(0),
      min(meshHeight.sub(SEA_SURFACE).div(SEA_DEPTH_SCALE), -1),
      meshHeight,
    );
    const farHeight = reliefHeight(params, direction, null, FAR_OCTAVES);
    const distance = positionWorld.sub(cameraPosition).length();
    const height = mix(nearHeight, farHeight, smoothstep(60_000, 400_000, distance)).toVar();

    const kilometres = max(height, 0).div(1000);
    const latitude = direction.z;
    // A little noise so that belts, snow line and tree line are not contours.
    const fray = mx_noise_float(direction.mul(900)).mul(0.06);
    const patchy = mx_noise_float(direction.mul(9).add(vec3(params.seed, 0, 0)));
    // 6.5 °C per km, on a scale of 5/3 spanning about 70 °C.
    const temperature = float(1)
      .sub(latitude.mul(latitude).mul(1.75))
      .sub(kilometres.mul(0.155))
      .toVar();
    const moisture = clamp(
      float(0.45).add(latitude.abs().mul(9.5).cos().mul(0.3)).add(patchy.mul(0.5)),
      0,
      1,
    );

    const steep = float(1).sub(dot(normalize(normalWorld), normalize(positionWorld)));
    const ground = biomeColor(temperature.add(fray), moisture).toVar();
    // Thin air and thin soil: vegetation gives way to bare ground with height.
    ground.assign(mix(ground, rgb(0x8f8672), smoothstep(1.8, 3.6, kilometres.add(fray.mul(8)))));
    ground.assign(mix(ground, rgb(0x6f675e), smoothstep(0.18, 0.4, steep)));
    const snow = smoothstep(0.02, -0.06, temperature.add(fray)).mul(
      float(1).sub(smoothstep(0.45, 0.7, steep)),
    );
    ground.assign(mix(ground, rgb(0xf3f6f9), snow));
    // Beaches where warm land barely clears the sea.
    ground.assign(
      mix(rgb(0xd9cba0), ground, max(smoothstep(3, 25, height), smoothstep(0.1, 0, temperature))),
    );

    const depth = height.negate();
    const water = mix(rgb(0x2f86b8), rgb(0x0a2550), smoothstep(0, 3500, depth)).toVar();
    water.assign(mix(water, rgb(0x57b3c4), smoothstep(250, 0, depth).mul(0.6)));
    water.assign(select(temperature.lessThan(-0.05), rgb(0xdfe9f5), water));

    return select(height.lessThan(0), water, ground);
  })();
}
