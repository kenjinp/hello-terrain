import { float, max, min, select, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { CRUST_DENSITY, MANTLE_DENSITY, NORMAL_CRUST_KM } from "../constants";

/**
 * Physical column model shared by live elevation, material conversion and GPU rivers.
 * All solid grains use the existing crystalline density. Saturated sediment has
 * fixed bulk density 2200 kg/m³; water 1000 kg/m³. This corresponds to porosity
 * 1/3, not to equal volumes of bedrock and deposited bulk sediment. Compaction
 * and porewater evolution are outside this approximation.
 *
 * A 2200 kg/m³ sediment load is used, for example, by Patton et al. (2024),
 * Earth-Science Reviews 258, 104936, Table 2. This is a bulk loading parameter,
 * not a terrain-height target. Model assumptions are recorded in GPU_SYSTEMS.
 * https://doi.org/10.1016/j.earscirev.2024.104936
 */
export const WATER_DENSITY = 1000;
export const SEDIMENT_BULK_DENSITY = 2200;
export const SEDIMENT_POROSITY =
  (CRUST_DENSITY - SEDIMENT_BULK_DENSITY) / (CRUST_DENSITY - WATER_DENSITY);
export const SEDIMENT_SOLID_FRACTION = 1 - SEDIMENT_POROSITY;
export const CONTINENT_SURFACE_RESPONSE = 1 - CRUST_DENSITY / MANTLE_DENSITY;
export const CONTINENT_SEA_RESPONSE =
  (MANTLE_DENSITY - CRUST_DENSITY) / (MANTLE_DENSITY - WATER_DENSITY);
export const SEDIMENT_LAND_RESPONSE = 1 - SEDIMENT_BULK_DENSITY / MANTLE_DENSITY;
export const SEDIMENT_SEA_RESPONSE =
  (MANTLE_DENSITY - SEDIMENT_BULK_DENSITY) / (MANTLE_DENSITY - WATER_DENSITY);

/**
 * Bare continental/oceanic basement in physical km. The same Airy balance
 * includes displaced water below sea level. Ocean cooling supplies the other
 * basement endmember; zero continental rock cannot impose a phantom root.
 * Volcanic rock keeps the explicitly stated rigid-support approximation.
 */
export function bareRockElevationKm(
  continentalSolidKm: Node,
  volcanicSolidKm: Node,
  oceanBasementKm: Node,
  flexureKm: Node = float(0),
) {
  const excess = continentalSolidKm.sub(NORMAL_CRUST_KM);
  const continentalHeight = excess.mul(
    select(
      excess.greaterThanEqual(0),
      float(CONTINENT_SURFACE_RESPONSE),
      float(CONTINENT_SEA_RESPONSE),
    ),
  );
  return max(oceanBasementKm, continentalHeight).add(volcanicSolidKm).add(flexureKm);
}

/** Continuous Airy response across emergence. Inputs and result are physical km. */
export function sedimentLoadedElevation(bareHeightKm: Node, bulkSedimentKm: Node) {
  const underwater = max(bareHeightKm.negate(), 0).div(SEDIMENT_SEA_RESPONSE);
  const submergedThickness = min(max(bulkSedimentKm, 0), underwater);
  const emergedThickness = max(bulkSedimentKm.sub(underwater), 0);
  return bareHeightKm
    .add(submergedThickness.mul(SEDIMENT_SEA_RESPONSE))
    .add(emergedThickness.mul(SEDIMENT_LAND_RESPONSE));
}

/** Solid-equivalent rock thickness; columns are (solid C, bulk S, solid V), km. */
export function solidRockKm(columns: Node) {
  return columns.x.add(columns.y.mul(SEDIMENT_SOLID_FRACTION)).add(columns.z);
}

/**
 * Convert subaerial surface lowering into removed solid and sediment load.
 * The caller must limit lowering to the land surface above sea level.
 * Loose cover goes first, then volcanic relief, then continental basement.
 * Volcanic relief retains the existing rigid-support approximation (response 1),
 * while continent and sediment use Airy responses. Volcanic flexure is omitted.
 *
 * Markers use solid-equivalent km in every reservoir. No value is a geometric
 * target: emitted bulk sediment is determined by removed solid / solid fraction.
 */
export function erodeRockColumns(columns: Node, loweringKm: Node, markers?: Node) {
  const before = columns.toVar();
  const after = before.toVar();
  const remaining = max(loweringKm, 0).toVar();
  const loose = min(after.y, remaining.div(SEDIMENT_LAND_RESPONSE)).toVar();
  after.y.subAssign(loose);
  remaining.assign(max(remaining.sub(loose.mul(SEDIMENT_LAND_RESPONSE)), 0));
  const lava = min(after.z, remaining).toVar();
  after.z.subAssign(lava);
  remaining.assign(max(remaining.sub(lava), 0));
  const basement = min(after.x, remaining.div(CONTINENT_SURFACE_RESPONSE)).toVar();
  after.x.subAssign(basement);
  // Account for the actual float32 column changes, including rounding at a
  // large stored thickness, rather than emitting the ideal requested amount.
  const removed = before.sub(after).toVar();
  const sedimentLoadKm = solidRockKm(removed).div(SEDIMENT_SOLID_FRACTION).toVar();
  const achievedLoweringKm = removed.x
    .mul(CONTINENT_SURFACE_RESPONSE)
    .add(removed.y.mul(SEDIMENT_LAND_RESPONSE))
    .add(removed.z)
    .toVar();
  const nextMarkers = markers ? vec3(0).toVar() : undefined;
  const markedLoadKm = markers ? vec3(0).toVar() : undefined;
  if (markers && nextMarkers && markedLoadKm) {
    for (const component of ["x", "y", "z"] as const) {
      const retained = select(
        after[component].greaterThan(0),
        // Compute from actual removal: x/x may round away from one on a GPU,
        // which would weather passive markers even when no rock was removed.
        max(float(1).sub(removed[component].div(max(before[component], 1e-30))), 0),
        0,
      );
      nextMarkers[component].assign(markers[component].mul(retained));
      markedLoadKm[component].assign(markers[component].sub(nextMarkers[component]));
    }
  }
  return {
    columns: after,
    markers: nextMarkers,
    sedimentLoadKm,
    markedLoadKm: markedLoadKm?.x.add(markedLoadKm.y).add(markedLoadKm.z),
    achievedLoweringKm,
    unfilledLoweringKm: max(loweringKm.sub(achievedLoweringKm), 0),
  };
}
