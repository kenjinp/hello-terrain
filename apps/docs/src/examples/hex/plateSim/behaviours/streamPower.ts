import { max, min, sqrt } from "three/tsl";
import type { Node } from "three/webgpu";

/**
 * Dimensionless implicit incision coefficient for K sqrt(A) S.
 * A: km²; channel length: km; K: Myr^-1; time: Myr.
 * Channel width 0.01 sqrt(A) km is the existing hydraulic-geometry calibration.
 * Channel plan area / cell area converts channel incision to cell-mean lowering.
 */
export function streamPowerWeight(
  areaKm2: Node,
  lengthKm: Node,
  cellAreaKm2: number,
  years: Node,
  erodibility: Node,
) {
  const rootArea = sqrt(max(areaKm2, 0));
  const channelFraction = min(rootArea.mul(0.01).mul(lengthKm).div(cellAreaKm2), 1);
  return max(erodibility, 0)
    .mul(max(years, 0))
    .mul(rootArea)
    .mul(channelFraction)
    .div(max(lengthKm, 1e-9));
}
