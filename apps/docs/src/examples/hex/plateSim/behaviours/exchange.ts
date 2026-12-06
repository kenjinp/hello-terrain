import { max, min } from "three/tsl";
import type { Node } from "three/webgpu";
import { SEA_LEVEL_CRUST, USUAL_EROSION } from "../constants";
import type { World } from "../world";
import type { Parcel } from "./parcel";
import type { Surroundings } from "./surroundings";

/**
 * Choose enough exchanges that all six edges together transfer less than
 * one column difference. The maximum crust column is measured after motion;
 * conservative diffusion cannot increase it during the exchanges. Rounding
 * upward to an odd count leaves the last exchange in the aging pass.
 */
export function exchangeSubsteps(
  world: World,
  years: number,
  maximumCrust: number,
  erosionRate: number,
) {
  const high = Math.max(maximumCrust - SEA_LEVEL_CRUST, 0);
  const erosion = Math.max(erosionRate, 0) / USUAL_EROSION;
  const rate =
    world.sharePerSpread *
    (erosion * world.spreads.sediment + world.spreads.creep + world.spreads.collapse * high ** 3);
  const required = Math.max(1, Math.ceil((6 * years * rate) / 0.9));
  if (!Number.isFinite(required)) throw new Error("Non-finite exchange stability bound");
  return required % 2 === 0 ? required + 1 : required;
}

/** Same finite-volume stability bound for the authoritative GPU scheduler. */
export function requiredExchangeCount(world: World, years: Node, maximumCrust: Node) {
  const high = max(maximumCrust.sub(SEA_LEVEL_CRUST), 0);
  const erosion = max(world.uniforms.erosionRate, 0).div(USUAL_EROSION);
  const rate = erosion
    .mul(world.spreads.sediment)
    .add(world.spreads.creep)
    .add(high.mul(high).mul(high).mul(world.spreads.collapse))
    .mul(world.sharePerSpread);
  return years.mul(rate).mul(6 / 0.9);
}

/** Loose sediment wears first; the uncovered bedrock supplies the rest. */
export function applyErosion(parcel: Parcel, around: Surroundings) {
  parcel.sediment.assign(max(parcel.sediment.add(around.silting), 0));
  const fromSediment = min(parcel.sediment, around.eroded).toVar();
  parcel.sediment.subAssign(fromSediment);
  parcel.continental.assign(max(parcel.continental.sub(around.eroded.sub(fromSediment)), 0));
}
