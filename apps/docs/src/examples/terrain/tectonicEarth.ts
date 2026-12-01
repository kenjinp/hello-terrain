import type { Tectonics } from "@/examples/hex/hexTectonics";
import { tectonicBiomeColor } from "@/examples/hex/hexTectonics";
import { isSkirtVertex, type ElevationCallback } from "@hello-terrain/three";
import {
  Fn,
  If,
  abs,
  cameraPosition,
  clamp,
  dot,
  exp,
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
/** Octave where mountain ranges start (wavelength about 50 km). */
const RIDGE_OCTAVE = 5;
/** Octave where hills start (about 25 km). */
const HILL_OCTAVE = 6;
/**
 * Averages of a ridge octave (the first, then the rest) and of the factor it
 * passes to the next, measured over 65,536 points on the GPU.
 */
const ridgeMean = (octave: number) => (octave === RIDGE_OCTAVE ? 0.39 : 0.29);
const RIDGE_CARRY = 0.73;
/** Largest value the summed ridge octaves reach in practice. */
const RIDGE_PEAK = 1.6;

export type TectonicEarthParams = {
  tectonics: Tectonics;
  innerTileSegments: number;
  /** Half-width of a mountain belt beside a stressed boundary, in km. */
  beltWidthKm: number;
  /** Height of the tallest ranges above their surroundings, in metres. */
  mountainHeight: number;
  /** Height of hills away from any boundary, in metres. */
  hillHeight: number;
  seed: number;
};

/** Octaves the colour node evaluates per pixel for far-away ground. */
const FAR_OCTAVES = 8;

/**
 * Bend the lookup direction with low-frequency noise, so coastlines and
 * plate borders stop following the hex cells. Shared by the elevation pass
 * and the colour node: both must look up the same place.
 */
function warpDirection(direction: Node, tectonics: Tectonics, seed: number): Node {
  const amount = Math.max(0.012, tectonics.cellAngle);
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

/** Height of a point in the simulation's units -> metres, before any noise. */
const macroHeight = (elevation: Node) =>
  select(elevation.greaterThan(0), elevation.mul(1500), elevation.mul(5000));

/** The simulation's poles are on z; the terrain examples keep north on y. */
const toSimulation = (direction: Node) => vec3(direction.x, direction.z.negate(), direction.y);

type ReliefParams = {
  tectonics: Tectonics;
  beltWidthKm: number;
  mountainHeight: number;
  hillHeight: number;
  seed: number;
};

/**
 * Height in metres at a unit direction (negative under the sea).
 *
 * `surface` is the simulation sampled there. Octaves of noise finer than
 * `finestAngle` are faded out; `octaves` caps how many are evaluated at all.
 */
function reliefHeight(
  params: ReliefParams,
  direction: Node,
  surface: Node,
  finestAngle: Node | null,
  octaves: number,
): Node {
  const cellKm = (params.tectonics.cellAngle * EARTH_RADIUS) / 1000;
  const offset = vec3(params.seed * 0.53, params.seed * 1.91, params.seed * 0.29);
  const elevation = surface.x;
  const boundaryKm = surface.y.mul(cellKm);
  const pressure = surface.z;
  const shear = surface.w;

  // Closing boundaries build the most, sliding ones less, parting ones least.
  const stress = max(pressure, 0).add(shear.mul(0.6)).add(max(pressure.negate(), 0).mul(0.3));
  const belt = exp(boundaryKm.div(params.beltWidthKm).pow(2).negate());
  // Mountains: a stressed boundary nearby, and ground that is already high.
  const orogeny = clamp(stress.mul(belt), 0, 1.3)
    .mul(smoothstep(0.02, 0.5, elevation))
    .add(smoothstep(0.35, 0.9, elevation).mul(0.12))
    .toVar();

  // Three bands of noise, each starting at the scale it belongs to:
  // continental swells from 1,600 km, ranges from 50 km, hills from 25 km.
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

  const land = smoothstep(-0.05, 0.1, elevation);
  // Noise is held back near sea level, or low coasts would be pocked with
  // basins that dip below it.
  const inland = smoothstep(0, 0.3, elevation.abs()).mul(0.8).add(0.2);
  return (
    macroHeight(elevation)
      .add(swells.mul(450).mul(elevation.abs().add(0.35)).mul(inland))
      // Rougher ground where the crust is being worked.
      .add(
        hills
          .mul(mix(float(120), float(params.hillHeight), land))
          .mul(orogeny.add(0.45))
          .mul(inland),
      )
      // A broad uplift under the whole belt, with the ranges standing on it.
      .add(orogeny.mul(ridges).mul(params.mountainHeight / RIDGE_PEAK))
  );
}

/**
 * Elevation for an Earth-sized terrain, driven by a tectonic simulation.
 *
 * The simulation supplies the continental picture: which parts are land, how
 * high the plates sit, and where plate boundaries are under stress. Noise
 * supplies everything finer, and how much of it there is depends on the
 * simulation: ridged mountains grow where a stressed boundary is close and
 * the ground is already high, gentle hills everywhere else.
 */
export function createTectonicEarthElevation(params: TectonicEarthParams): ElevationCallback {
  return ({ worldPosition, tileLevel }) => {
    const direction = toSimulation(normalize(worldPosition)).toVar();
    const surface = params.tectonics
      .sampleCells(warpDirection(direction, params.tectonics, params.seed))
      .surface()
      .toVar();
    // Angle between neighbouring vertices of this tile: octaves finer than a
    // few vertices are left out, so distant tiles do not alias.
    const vertexSpacing = float(Math.PI / 2 / params.innerTileSegments)
      .div(pow(float(2), float(tileLevel)))
      .toVar();
    const height = reliefHeight(params, direction, surface, vertexSpacing, OCTAVES).toVar();
    const sea = min(height.negate(), 5000).mul(-SEA_DEPTH_SCALE).add(SEA_SURFACE);
    return select(height.greaterThan(0), max(height, LAND_FLOOR), sea).div(EARTH_ELEVATION_SCALE);
  };
}

export type TectonicEarthColorParams = ReliefParams & {
  innerTileSegments: number;
  skirtScale: number;
  /** 0 = terrain colours, 1 = the simulation's own view. */
  simulationView: Node;
};

/** Biomes, rock, snow and sea for the terrain above. */
export function createTectonicEarthColor(params: TectonicEarthColorParams) {
  const { tectonics } = params;
  // Recovered in the vertex stage: subtracting two ~6.4e6 m float32 values
  // per fragment would flicker (see `skirtAwareElevation` in earthTerrain.ts).
  const rawHeight = positionWorld.length().sub(float(EARTH_RADIUS));
  const meshHeight = varying(
    select(isSkirtVertex(params.innerTileSegments), rawHeight.add(params.skirtScale), rawHeight),
  );
  const simulation = tectonics.createColorNode(toSimulation(positionWorld));
  const rgb = (hex: number) =>
    vec3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);

  return Fn(() => {
    const direction = toSimulation(normalize(positionWorld)).toVar();
    const warped = warpDirection(direction, tectonics, params.seed).toVar();
    const cells = tectonics.sampleCells(warped);
    const surface = cells.surface().toVar();
    // Near the camera the mesh has the real height. Far away its vertices are
    // hundreds of kilometres apart, which would turn coastlines into
    // staircases, so there the broad octaves are evaluated per pixel instead.
    const nearHeight = select(
      meshHeight.lessThan(0),
      meshHeight.sub(SEA_SURFACE).div(SEA_DEPTH_SCALE),
      meshHeight,
    );
    const farHeight = reliefHeight(params, direction, surface, null, FAR_OCTAVES);
    const distance = positionWorld.sub(cameraPosition).length();
    const height = mix(nearHeight, farHeight, smoothstep(60_000, 400_000, distance)).toVar();
    const climate = cells.climate().toVar();
    const moisture = climate.z;
    const kilometres = max(height, 0).div(1000);
    // The simulation cooled its own, smoother, heights; swap in the real one.
    // 6.5 °C per km, with the article's scale of 5/3 spanning about 70 °C.
    const temperature = climate.w
      .add(max(surface.x, 0).mul(0.55))
      .sub(kilometres.mul(0.155))
      .toVar();

    // A little noise on the snow line and tree line so they are not contours.
    const fray = mx_noise_float(direction.mul(900)).mul(0.06);
    const steep = float(1).sub(dot(normalize(normalWorld), normalize(positionWorld)));
    const ground = tectonicBiomeColor(temperature.add(fray), moisture).toVar();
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

    const color = select(height.lessThan(0), water, ground);
    return mix(color, simulation, float(params.simulationView));
  })();
}
