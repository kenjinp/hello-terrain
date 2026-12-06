import { max, min } from "three/tsl";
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

/** Loose sediment wears first; the uncovered bedrock supplies the rest. */
export function applyErosion(parcel: Parcel, around: Surroundings) {
  parcel.sediment.assign(max(parcel.sediment.add(around.silting), 0));
  const fromSediment = min(parcel.sediment, around.eroded).toVar();
  parcel.sediment.subAssign(fromSediment);
  parcel.continental.assign(max(parcel.continental.sub(around.eroded.sub(fromSediment)), 0));
}
