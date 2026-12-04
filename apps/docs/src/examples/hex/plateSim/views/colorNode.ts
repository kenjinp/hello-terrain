import { Fn, float, int, max, mix, normalize, positionLocal, select, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { PLATE_SIM_VIEWS, type PlateSimView } from "../types";
import type { World } from "../world";
import { featuresColor } from "./features";
import {
  ageColor,
  crustColor,
  elevationColor,
  landColor,
  plateColor,
  stressColor,
  terrainColor,
} from "./palettes";
import { sampleWorld } from "./sample";
import { volcanismColor } from "./volcanism";

/**
 * The colour of the planet, for a unit sphere at the origin: samples the
 * simulation under each pixel and colours it by whichever view is selected.
 */
export function createColorNode(world: World): Node {
  return Fn(() => {
    const direction = normalize(positionLocal).toVar();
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
    };
    const color = vec3(0).toVar();
    PLATE_SIM_VIEWS.forEach((name, index) => {
      color.assign(select(world.uniforms.view.equal(index), views[name], color));
    });
    // The tile under the pointer is lifted towards white.
    const hovered = int(sample.slot).equal(world.uniforms.hoverSlot);
    color.assign(select(hovered, mix(color, vec3(1), 0.4), color));
    const light = normalize(vec3(0.5, -0.6, 0.65));
    return color.mul(max(direction.dot(light), float(0)).mul(0.4).add(0.65));
  })();
}
