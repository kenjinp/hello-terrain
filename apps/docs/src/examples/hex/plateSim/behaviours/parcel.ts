import { exp } from "three/tsl";
import type { Node } from "three/webgpu";
import { HEAT_FADE_YEARS, STRESS_SCALE } from "../constants";
import { kindOf, one } from "../crust";
import type { World } from "../world";

/** One cell's parcel of crust, unpacked into variables the ageing behaviours change. */
export type Parcel = {
  /** (rest position, plate number + 1). Not changed by ageing. */
  rest: Node;
  /** Height above sea level (sea level is 0). */
  elevation: Node;
  /** 0 sea floor, 1 continent, 2 volcanic island. */
  kind: Node;
  /** 1 if the parcel was land when the pass began. */
  land: Node;
  /** How hard it is being squeezed, 0..1. */
  squeeze: Node;
  /** 1 when new or freshly built on, fading to 0. */
  heat: Node;
  /** Million years since the crust formed. */
  age: Node;
  /** (cause of the squeeze, direction it came from). */
  tag: Node;
  /** Volcanic rock piled here, as height. */
  volcanism: Node;
};

/** Read a parcel from the in-between state, one step older and a little cooler. */
export function readParcel(world: World, slot: Node): Parcel {
  const { years } = world.uniforms;
  const crust = world.crust.read[1].element(slot).toVar();
  const kind = kindOf(crust.y).toVar();
  const tag = world.tag.read[1].element(slot).toVar();
  return {
    rest: world.rest.read[1].element(slot).toVar(),
    elevation: crust.x.toVar(),
    kind,
    land: one(kind.greaterThan(0.5)).toVar(),
    squeeze: crust.y.sub(kind).div(STRESS_SCALE).toVar(),
    age: crust.w.add(years).toVar(),
    heat: crust.z.mul(exp(years.div(-HEAT_FADE_YEARS))).toVar(),
    tag,
    volcanism: tag.w.toVar(),
  };
}
