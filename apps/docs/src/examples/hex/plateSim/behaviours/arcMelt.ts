import { exp, float, select } from "three/tsl";
import type { Node } from "three/webgpu";
import { LAND_METRES, SLAB_DEPTH_KM, SLAB_DEPTH_SPREAD_KM, SLAB_DIP_RADIANS } from "../constants";
import { CAUSE_UNDER_CONTINENT, CAUSE_UNDER_SEA_FLOOR } from "../crust";
import { tagCause, tagClosing, tagDistance } from "../tags";
import type { World } from "../world";
import type { Parcel } from "./parcel";

/**
 * Slab fluids generate mantle melt near 100 km depth. A 35-degree slab and
 * a 20-km dehydration-depth spread locate the feed, independently of grid
 * spacing. The normalized profile integrates to the boundary's supply.
 * 7 km oceanic crust times closing speed times a 0.12 mantle-melt yield
 * gives 42 km³/km/Myr at 5 cm/yr, within measured arc production ranges
 * (Dimalanta et al. 2002, doi:10.1016/S0012-821X(02)00761-6).
 */
export function arcMelt(world: World, parcel: Parcel, grain: Node) {
  const dip = Math.tan(SLAB_DIP_RADIANS);
  const centerKm = SLAB_DEPTH_KM / dip;
  const spreadKm = SLAB_DEPTH_SPREAD_KM / dip;
  const offset = tagDistance(parcel.tag.x).sub(centerKm).div(spreadKm);
  const profile = exp(offset.mul(offset).mul(-0.5)).div(Math.sqrt(2 * Math.PI) * spreadKm);
  const supply = tagClosing(parcel.tag.x)
    .mul(7 * 0.12)
    .mul(world.uniforms.arcRate.div(0.06));
  const cause = tagCause(parcel.tag.x);
  // Crustal permeability varies about one; it redirects the magma into
  // stronger and weaker vents without prescribing their final elevation.
  const permeability = grain.mul(1.5).add(1).clamp(0.1, 1.9);
  return select(
    cause.equal(CAUSE_UNDER_CONTINENT).or(cause.equal(CAUSE_UNDER_SEA_FLOOR)),
    supply
      .mul(profile)
      .mul(permeability)
      .mul(1000 / LAND_METRES),
    float(0),
  );
}
