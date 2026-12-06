import { materialHeat, materialPlate } from "../material";
import { exp, select } from "three/tsl";
import type { Node } from "three/webgpu";
import { HEAT_FADE_YEARS, VOLCANIC_HEAT_FADE_YEARS } from "../constants";
import { elevationFrom, isContinent, one, restPosition } from "../crust";
import type { World } from "../world";

/** One cell's parcel of crust, unpacked into variables the ageing behaviours change. */
export type Parcel = {
  /** Where it sits on its plate, and which plate (number + 1). Not changed by ageing. */
  position: Node;
  plate: Node;
  packedPosition: Node;
  /** The column: continental crust, sediment and volcanic rock, as the height each adds. */
  continental: Node;
  /** Initial volcanic material in continental, sediment and volcanic reservoirs, in model column units. */
  provenance?: Node;
  /** Plate that supplied the dominant continental material, even below buoyancy. */
  origin: Node;
  sediment: Node;
  volcanism: Node;
  /** Million years since the plate underneath formed. */
  age: Node;
  /** Height above sea level as the column stands now (sea level is 0). */
  elevation: () => Node;
  /** 1 if it was continent when the pass began. */
  continent: Node;
  /** How hard it is being squeezed, 0..1. */
  squeeze: Node;
  /** 1 when new or freshly built on, fading to 0. */
  heat: Node;
  /** (cause of the squeeze, direction it came from). */
  tag: Node;
};

/** Read a parcel from the in-between state, one step older and a little cooler. */
export function readParcel(
  world: World,
  slot: Node,
  state: 0 | 1 = 1,
  years: Node = world.uniforms.years,
): Parcel {
  const rest = world.rest.read[state].element(slot).toVar();
  const crust = world.crust.read[state].element(slot).toVar();
  const tag = world.tag.read[state].element(slot).toVar();
  const continental = crust.x.toVar();
  const sediment = rest.z.toVar();
  const volcanism = tag.w.toVar();
  const age = crust.w.add(years).toVar();
  return {
    position: restPosition(rest).toVar(),
    plate: rest.w.toVar(),
    packedPosition: rest.xy.toVar(),
    continental,
    provenance: world.provenance?.element(state, slot).xyz.toVar(),
    origin: materialPlate(crust.z).toVar(),
    sediment,
    volcanism,
    age,
    elevation: () => elevationFrom(continental, age, sediment, volcanism, tag.x),
    continent: one(isContinent(crust)).toVar(),
    squeeze: crust.y.toVar(),
    heat: materialHeat(crust.z)
      .mul(
        exp(
          years.div(select(volcanism.greaterThan(0), -VOLCANIC_HEAT_FADE_YEARS, -HEAT_FADE_YEARS)),
        ),
      )
      .toVar(),
    tag,
  };
}
