import { clamp, float, max, min, mix, select, smoothstep, uint, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { noaaRampColor } from "../../noaaRamp";
import { LAND_METRES, SEA_METRES } from "../constants";
import { rgb } from "../crust";
import type { Sample } from "./sample";

/** New crust glows red and darkens as it cools. */
export const glowColor = ({ heat }: Sample) =>
  vec3(1, 0.22, 0.04)
    .mul(heat.pow(1.5))
    .add(vec3(0.9, 0.7, 0.2).mul(heat.pow(6)));

/** Crust: bare rock, lighter where higher on land and darker where older at sea, plus the glow. */
export function crustColor(sample: Sample): Node {
  const rock = mix(rgb(0x4a463f), rgb(0xb9b2a4), smoothstep(0.1, 0.7, sample.elevation));
  const basalt = mix(rgb(0x23262d), rgb(0x0e1014), smoothstep(0, 120, sample.age));
  return select(sample.land, rock, basalt).add(glowColor(sample));
}

/**
 * Land as it might look: lowlands green, uplands brown, high ground bare
 * rock, and snow only on the highest ranges (lower towards the poles).
 */
export function groundColor({ elevation, direction }: Sample): Node {
  const snowLine = float(0.8).sub(direction.z.mul(direction.z).mul(0.7));
  const green = mix(rgb(0x4f8a45), rgb(0xb9a56b), smoothstep(0.12, 0.35, elevation));
  return mix(
    mix(green, rgb(0x7b7268), smoothstep(0.35, 0.65, elevation)),
    rgb(0xf2f5f8),
    smoothstep(-0.04, 0.04, elevation.sub(snowLine)),
  );
}

/** Terrain: land as above, sea by depth (pale over shelves), ridges faintly aglow. */
export function terrainColor(sample: Sample): Node {
  const depth = sample.elevation.negate();
  const sea = mix(
    mix(rgb(0x7fd0e6), rgb(0x3f8fc9), smoothstep(0.03, 0.2, depth)),
    rgb(0x0a2452),
    smoothstep(0.2, 0.85, depth),
  );
  return select(sample.land, groundColor(sample), sea.add(glowColor(sample).mul(0.6)));
}

/** Land: everything above sea level as land, everything else one blue. */
export const landColor = (sample: Sample) =>
  select(sample.land, groundColor(sample), rgb(0x2f6fb3));

/** Plates: a stable colour for each, darker where it is sea floor. */
export function plateColor({ plate, land }: Sample): Node {
  const h = uint(plate).mul(uint(747796405)).add(uint(2891336453)).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(0x7feb352d)));
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x846ca68b)));
  h.assign(h.bitXor(h.shiftRight(uint(16))));
  const color = vec3(
    float(h.bitAnd(uint(255))),
    float(h.shiftRight(uint(8)).bitAnd(uint(255))),
    float(h.shiftRight(uint(16)).bitAnd(uint(255))),
  )
    .div(255)
    .mul(0.7)
    .add(0.25);
  return color.mul(select(land, float(1), float(0.5)));
}

/** Age: sea floor from red (new) to blue (old), in bands every 20 million years. */
export function ageColor({ age, land }: Sample): Node {
  const band = age.div(20).fract().mul(0.25).add(0.75);
  const ramp = mix(
    mix(rgb(0xd7301f), rgb(0xfdcc8a), smoothstep(0, 60, age)),
    rgb(0x2b6cb0),
    smoothstep(60, 180, age),
  );
  return select(land, rgb(0x5c5a56), ramp.mul(band));
}

/**
 * Elevation on geomancer's NOAA ramp. The simulation's units become metres:
 * untouched continent sits a couple of hundred metres up, the highest ranges
 * near 6 km, the deepest sea floor near 7 km down.
 */
export const elevationColor = ({ elevation, land }: Sample) =>
  noaaRampColor(
    select(land, max(elevation, 0.002).mul(LAND_METRES), min(elevation, -0.0001).mul(SEA_METRES)),
  );

/** Stress: how hard each place is being squeezed. */
export const stressColor = ({ land, squeeze }: Sample) =>
  mix(select(land, rgb(0x3a3936), rgb(0x15171c)), rgb(0xff5a2a), clamp(squeeze, 0, 1));

/**
 * Mantle: the heat under the plates (`systems/mantle.ts`), from blue where
 * it is cold and sinking through grey to orange where it is warm and
 * rising, in bands so that the way it flows, from warm to cold across the
 * bands, can be read. Land is a little lighter than sea.
 */
export function mantleColor({ land }: Sample, heat: Node): Node {
  const cold = rgb(0x2b6cb0);
  const even = rgb(0x4a4d55);
  const warm = rgb(0xe8662a);
  const ramp = mix(mix(cold, even, smoothstep(0.1, 0.5, heat)), warm, smoothstep(0.5, 0.9, heat));
  const band = heat.mul(20).fract().mul(0.2).add(0.8);
  return ramp.mul(band).mul(select(land, float(1.15), float(0.85)));
}
