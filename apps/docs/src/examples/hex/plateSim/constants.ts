/** Every fixed number the simulation is tuned with, in one place. */

export const PLATE_SIM_MAX_PLATES = 48;
/** Reference angular rate (rad/Myr, about 10 cm/year); solved motion is not capped. */
export const PLATE_SIM_MAX_RATE = 0.0157;
export const PLATE_SIM_MAX_HOTSPOTS = 12;

/**
 * Running totals the GPU keeps for each plate, in this order: cells where its
 * land pressed on another plate's land; cells; continental cells; length of
 * trench its sea floor is sinking at; then the turning force (x, y, z) from
 * slab pull, from continents gripping each other, and from mountain belts
 * pushing back; then its continental crust before each move and after it,
 * and how much collision belt it has to hand crust back to (see
 * `plates/ledger.ts`). Lengths and forces are
 * whole numbers of 1/`FORCE_SCALE`.
 */
export const COUNTERS_PER_PLATE = 16;
/** One shared reduction word after the per-plate counters; no extra binding. */
export const COUNTER_MAX_CRUST = PLATE_SIM_MAX_PLATES * COUNTERS_PER_PLATE;
/** Packed two-word contact tensors follow the existing per-plate/CFL counters. */
export const COUNTER_CONTACTS = COUNTER_MAX_CRUST + 1;
/** Round the maximum column upward for the exchange stability bound. */
export const MAX_CRUST_SCALE = 1024;
export const COUNTER_CRASHES = 0;
export const COUNTER_AREA = 1;
export const COUNTER_CONTINENT = 2;
export const COUNTER_TRENCH = 3;
export const COUNTER_PULL = 4;
export const COUNTER_GRIP = 7;
export const COUNTER_RESIST = 10;
export const COUNTER_CRUST_SETTLED = 13;
export const COUNTER_CRUST_MOVED = 14;
export const COUNTER_JOINS = 15;
/** Collision belts are counted in whole numbers of 1/`JOIN_SCALE` of a cell. */
export const JOIN_SCALE = 256;
/** Continental crust is counted in whole numbers of 1/`CRUST_COUNT_SCALE`. */
export const CRUST_COUNT_SCALE = 16;
export const FORCE_SCALE = 4096;

/** Plates closing at this share of top speed or more squeeze the crust fully. */
export const TYPICAL_CLOSING = 0.4;
/**
 * Stress across a collision that squeezes the crust fully: a plate of 10
 * million square km of sea floor's worth of hold, short of its speed by
 * 30% of top speed, bearing on 1000 km of front.
 */
export const OROGENY_STRESS = 3;
/** How much harder the mantle holds a cell of continent, with its deep root, than one of sea floor. */
export const CONTINENT_DRAG = 3;
/** Isotropic spherical mean of I-r*rᵀ; exact for uniform hemispheres. */
export const BASAL_ANGULAR_DRAG_FACTOR = 2 / 3;
/**
 * Speed slab pull adds, as a share of top speed, for each 1000 km of trench
 * per million square kilometres of plate. A plate the size of South America
 * with a trench down one side comes out near top speed.
 */
export const PULL_GAIN = 3.6;
/** Reference mantle Couette layer; see the force-model derivation in GPU_SYSTEMS.md. */
export const MANTLE_VISCOSITY_PA_S = 1e20;
export const MANTLE_SHEAR_DEPTH_KM = 200;
/** Constant-viscosity deep-shell background, distinct from the weak basal layer. */
export const MANTLE_BACKGROUND_VISCOSITY_PA_S = 1e22;
export const MANTLE_CORE_RADIUS_KM = 3480;
/** Prescribed ±100 K buoyancy anomaly: density * expansion * temperature. */
export const MANTLE_DENSITY_ANOMALY_KG_M3 = 3300 * 3e-5 * 100;
/** Effective viscous weak zone; viscosity/width together set slip resistance. */
export const BOUNDARY_VISCOSITY_PA_S = 1e20;
export const BOUNDARY_SHEAR_WIDTH_KM = 30;
/** Nominal depth of a vertical continental shear zone, not a resolved thermal field. */
export const BOUNDARY_LITHOSPHERE_KM = 100;
/**
 * Boundary shear relative to basal drag: eta_b H h / (eta_m w), in 1000 km.
 * Basal areas use million km² and contact lengths use thousand km, hence
 * the final /1000. Along-boundary slip dissipates energy at finite strength;
 * normal collision resistance still comes from crustal gravitational loading.
 */
export const GRIP_GAIN =
  (BOUNDARY_VISCOSITY_PA_S / MANTLE_VISCOSITY_PA_S) *
  ((BOUNDARY_LITHOSPHERE_KM * MANTLE_SHEAR_DEPTH_KM) / (BOUNDARY_SHEAR_WIDTH_KM * 1000));

/** Used to turn cells into kilometres, so the sliders read in Earth's units. */
export const PLANET_RADIUS_KM = 6371;
/** Convert boundary force in TN/m into the torque balance's normalized units. */
export const RESIST_GAIN =
  1e12 /
  ((MANTLE_VISCOSITY_PA_S / (MANTLE_SHEAR_DEPTH_KM * 1000)) *
    ((PLATE_SIM_MAX_RATE * PLANET_RADIUS_KM * 1000) / (365.25 * 24 * 60 * 60 * 1e6)) *
    (1e12 / 1e6));
/** Time for new crust to lose about two thirds of its glow, in million years. */
export const HEAT_FADE_YEARS = 12;
/** Surface lava cools faster than the oceanic lithosphere beneath it (Myr). */
export const VOLCANIC_HEAT_FADE_YEARS = 9;
/**
 * How fast things spread sideways, in square km per million years, so that
 * they cover the same ground at every level of the grid (see
 * `sharePerSpread` in `world.ts`).
 *
 * - Marine sediment transport is for the erosion slider at its usual
 *   0.004 and scales with it. EROSION_SPREAD retains the former erosion
 *   control's reference value; rivers use its ratio to scale erodibility
 *   instead of applying a land diffusion pass.
 * - Collapse is how readily thick crust spreads under its own weight, for
 *   crust standing a full unit (6.5 km) above the sea; it goes as the cube
 *   of the height, so low ground does not move and a high plateau flattens
 *   and widens.
 * - Creep is the slow sagging of any continental crust towards the
 *   continent beside it.
 */
export const EROSION_SPREAD = 3000;
export const SEDIMENT_SPREAD = 15000;
export const COLLAPSE_SPREAD = 12000;
export const CREEP_SPREAD = 12;
/** The erosion slider's usual setting, which the two rates above are for. */
export const USUAL_EROSION = 0.004;
/** The share of the sediment on a sinking plate that is scraped onto the upper plate; the rest goes down. */
export const WEDGE_SHARE = 0.5;
/** How many times finer the fold pattern is along the push than across it. */
export const FOLD_STRETCH = 5;
/** The tallest pile of volcanic rock the sea floor carries: enough to reach the surface from the deeps. */
export const SEAMOUNT_HEIGHT = 1.2;
/** Shared idealised slab geometry for the loaded slab and dehydration melt. */
export const SLAB_DIP_RADIANS = (35 * Math.PI) / 180;
export const SLAB_DEPTH_KM = 100;
export const SLAB_DEPTH_SPREAD_KM = 20;
/** The tallest volcanic field a hotspot builds on a continent. */
export const VOLCANIC_FIELD_HEIGHT = 0.3;

/** Metres per unit of elevation, above and below sea level, for the NOAA ramp. */
export const LAND_METRES = 6500;
/** One common physical elevation scale above and below sea level. */
export const SEA_METRES = LAND_METRES;
/** Kilometres per stored sediment bulk or volcanic solid column unit. */
export const SURFACE_KM_PER_HEIGHT = LAND_METRES / 1000;
/** Elevation of brand-new sea floor at a ridge (sea level is 0). */
export const RIDGE_HEIGHT = -2600 / LAND_METRES;
/**
 * Crust floats on the mantle (isostasy), so the height of a continent follows
 * its thickness: normal crust stands at sea level, and extra thickness shows
 * as extra height in the ratio the two densities give, about 1 km for every
 * 6.6 km.
 */
export const CRUST_DENSITY = 2800;
export const MANTLE_DENSITY = 3300;
export const NORMAL_CRUST_KM = 35;
/** Kilometres of crust under each unit of elevation. */
export const CRUST_KM_PER_HEIGHT = LAND_METRES / 1000 / (1 - CRUST_DENSITY / MANTLE_DENSITY);
/** The thickness of crust standing at sea level, as the elevation that much extra crust would add. */
export const SEA_LEVEL_CRUST = NORMAL_CRUST_KM / CRUST_KM_PER_HEIGHT;
/**
 * The least continental crust that makes a parcel continent: about 15 km.
 * Thinner than this it is sea floor with a little continental rock in it.
 * Between this and `SEA_LEVEL_CRUST` it is continent standing under water:
 * a stretched margin.
 */
export const CONTINENT_MIN = 0.35;
/** Elevation of untouched continent, which the ramp shows as low plains. */
export const PLAINS = 0.08;
/** How far above the plains the hardest squeeze can hold the ground. */
export const SUPPORTED_HEIGHT = 0.9;
