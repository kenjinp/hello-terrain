import { float, max } from "three/tsl";
import type { Node } from "three/webgpu";
import { CRUST_DENSITY, MANTLE_DENSITY, NORMAL_CRUST_KM } from "../constants";
import { SEDIMENT_BULK_DENSITY, WATER_DENSITY } from "./rockColumns";

/**
 * Depth-integrated lithostatic pressure relative to a flat normal continent,
 * in TN/m. Columns are physical km (solid C, bulk S, solid V), elevation km.
 * The reference plane is fixed in space, not attached to the moving surface.
 * Integration of pressure equals g times the density's first moment above
 * that plane. Layer order is mantle, crust, volcanic rock, sediment, water.
 * The current rigid volcanic support is inherited, not silently compensated.
 */
export function lithostaticForceTN(
  columns: Node,
  elevationKm: Node,
  referenceDepthKm = float(100),
) {
  const top = elevationKm.add(referenceDepthKm).toVar();
  const sedimentBase = top.sub(columns.y).toVar();
  const crustBase = sedimentBase.sub(columns.z).sub(columns.x).toVar();
  // Use density jumps and factored square differences, avoiding subtraction
  // of two nearly equal whole-lithosphere pressures at small relief.
  const difference = (height: Node, reference: Node) => {
    const a = max(height, 0).toVar(),
      b = max(reference, 0).toVar();
    return a.sub(b).mul(a.add(b));
  };
  const anomaly = difference(crustBase, referenceDepthKm.sub(NORMAL_CRUST_KM))
    .mul(MANTLE_DENSITY - CRUST_DENSITY)
    .add(difference(sedimentBase, referenceDepthKm).mul(CRUST_DENSITY - SEDIMENT_BULK_DENSITY))
    .add(difference(top, referenceDepthKm).mul(SEDIMENT_BULK_DENSITY - WATER_DENSITY))
    .add(difference(max(top, referenceDepthKm), referenceDepthKm).mul(WATER_DENSITY));
  // km² -> m², and N/m -> 10^12 N/m; constant terrestrial gravity 9.81 m/s².
  return anomaly.mul(0.5 * 9.81e-6);
}
