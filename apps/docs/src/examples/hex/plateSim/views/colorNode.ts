import {
  Fn,
  atan,
  cos,
  exp,
  float,
  int,
  max,
  mix,
  normalize,
  positionLocal,
  select,
  sin,
  uv,
  vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_VIEWS, type PlateSimView } from "../types";
import type { Mantle } from "../systems/mantle";
import type { World } from "../world";
import { featuresColor } from "./features";
import { lithologyColor } from "./lithology";
import {
  ageColor,
  crustColor,
  elevationColor,
  landColor,
  mantleColor,
  plateColor,
  stressColor,
  terrainColor,
} from "./palettes";
import { sampleWorld } from "./sample";
import { volcanismColor } from "./volcanism";

/** The highest latitude a square Mercator map reaches, in degrees. */
export const MERCATOR_MAX_LATITUDE = 85.0511;

/** The point on the planet under a place on a square Mercator map (u, v from 0 to 1), z up. */
export function mercatorDirection(u: number, v: number): [number, number, number] {
  const longitude = (u - 0.5) * 2 * Math.PI;
  const latitude = 2 * Math.atan(Math.exp((v - 0.5) * 2 * Math.PI)) - Math.PI / 2;
  return [
    Math.cos(latitude) * Math.cos(longitude),
    Math.cos(latitude) * Math.sin(longitude),
    Math.sin(latitude),
  ];
}

/**
 * The colour of the planet: samples the simulation under each pixel and
 * colours it by whichever view is selected. As a globe it is for a unit
 * sphere at the origin, lit from one side; as a map it is for a square with
 * the usual texture coordinates, in the Mercator projection, unlit; as a
 * window it is for the same square, looking straight down on one place.
 */
export function createColorNode(
  world: World,
  mantle: Mantle,
  projection: "globe" | "mercator" | "window" = "globe",
): Node {
  return Fn(() => {
    const globe = projection === "globe";
    const longitude = uv()
      .x.sub(0.5)
      .mul(2 * Math.PI);
    const latitude = atan(
      exp(
        uv()
          .y.sub(0.5)
          .mul(2 * Math.PI),
      ),
    )
      .mul(2)
      .sub(Math.PI / 2);
    // The window looks straight down on one place: a flat square touching
    // the planet there, each point of it seen from the planet's centre.
    const { windowCenter, windowRight, windowUp, windowTan } = world.uniforms;
    const across = uv().sub(0.5).mul(2).mul(windowTan);
    const direction = (
      globe
        ? normalize(positionLocal)
        : projection === "window"
          ? normalize(windowCenter.add(windowRight.mul(across.x)).add(windowUp.mul(across.y)))
          : vec3(
              cos(latitude).mul(cos(longitude)),
              cos(latitude).mul(sin(longitude)),
              sin(latitude),
            )
    ).toVar();
    const sample = sampleWorld(world, direction);
    const views: Record<PlateSimView, Node> = {
      crust: crustColor(sample),
      terrain: terrainColor(sample),
      plates: plateColor(sample),
      age: ageColor(sample),
      elevation: elevationColor(sample),
      stress: stressColor(sample),
      features: featuresColor(world, sample),
      land: landColor(sample),
      volcanism: volcanismColor(world, sample),
      mantle: mantleColor(sample, mantle.heatAt(direction)),
      lithology: lithologyColor(world, sample),
    };
    const color = vec3(0).toVar();
    PLATE_SIM_VIEWS.forEach((name, index) => {
      color.assign(select(world.uniforms.view.equal(index), views[name], color));
    });
    // The tile under the pointer is lifted towards white.
    const hovered = int(sample.slot).equal(world.uniforms.hoverSlot);
    color.assign(select(hovered, mix(color, vec3(1), 0.4), color));
    if (!globe) return color;
    const light = normalize(vec3(0.5, -0.6, 0.65));
    return color.mul(max(direction.dot(light), float(0)).mul(0.4).add(0.65));
  })();
}
