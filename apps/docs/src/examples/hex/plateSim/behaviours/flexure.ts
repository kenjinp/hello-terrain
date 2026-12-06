import { cos, exp, max, min, pow, select, sin, sqrt, float } from "three/tsl";
import type { Node } from "three/webgpu";
import { SEA_METRES, SLAB_DEPTH_KM, SLAB_DIP_RADIANS } from "../constants";
import {
  CAUSE_LOWER_SLAB,
  NO_TRENCH_KM,
  tagCause,
  tagCauseCpu,
  tagDistance,
  tagDistanceCpu,
} from "../tags";

/**
 * Elastic line-load response of the incoming oceanic plate. Rigidity is
 * E Te³/[12(1-v²)], alpha⁴=4D/[(rho_m-rho_w)g]. The slab's thermal density
 * excess supplies its load; no trench elevation is prescribed. This is an
 * idealised elastic response, without plastic yielding or slab dynamics.
 * Load includes the slab to the same 100-km vertical depth used for melt:
 * its along-slab length is depth/sin(35 degrees), not the vertical depth.
 * See Angevine et al. (1990), Basin Analysis, chapter 5, equation 5.6.
 */
export function slabFlexure(age: Node, word: Node): Node {
  const elapsed = min(max(age, 5), 180);
  const elasticMetres = sqrt(elapsed.div(100)).mul(25_000);
  const rigidity = pow(elasticMetres, 3).mul(70e9 / (12 * (1 - 0.25 ** 2)));
  const alpha = pow(rigidity.mul(4 / (2300 * 9.81)), 0.25);
  const thermalMetres = sqrt(elapsed.mul(1e-6 * 1e6 * 365.25 * 86400)).mul(2);
  const load = thermalMetres.mul(80 * 9.81 * ((SLAB_DEPTH_KM * 1000) / Math.sin(SLAB_DIP_RADIANS)));
  const distance = tagDistance(word).mul(1000).div(alpha);
  const deflection = load
    .mul(pow(alpha, 3))
    .div(rigidity.mul(8))
    .mul(exp(distance.negate()))
    .mul(cos(distance).add(sin(distance)))
    .div(-SEA_METRES);
  return select(
    tagCause(word).equal(CAUSE_LOWER_SLAB).and(tagDistance(word).lessThan(NO_TRENCH_KM)),
    deflection,
    float(0),
  );
}

/** Same calculation for snapshots, measurements, inspection and drainage. */
export function slabFlexureCpu(age: number, word: number) {
  if (tagCauseCpu(word) !== CAUSE_LOWER_SLAB || tagDistanceCpu(word) >= NO_TRENCH_KM) return 0;
  const elapsed = Math.min(Math.max(age, 5), 180);
  const elasticMetres = 25_000 * Math.sqrt(elapsed / 100);
  const rigidity = (70e9 * elasticMetres ** 3) / (12 * (1 - 0.25 ** 2));
  const alpha = ((4 * rigidity) / (2300 * 9.81)) ** 0.25;
  const thermalMetres = 2 * Math.sqrt(1e-6 * elapsed * 1e6 * 365.25 * 86400);
  const load = 80 * 9.81 * thermalMetres * ((SLAB_DEPTH_KM * 1000) / Math.sin(SLAB_DIP_RADIANS));
  const distance = (tagDistanceCpu(word) * 1000) / alpha;
  return (
    (((-load * alpha ** 3) / (8 * rigidity)) *
      Math.exp(-distance) *
      (Math.cos(distance) + Math.sin(distance))) /
    SEA_METRES
  );
}
