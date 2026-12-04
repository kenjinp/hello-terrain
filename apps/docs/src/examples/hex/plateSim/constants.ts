/** Every fixed number the simulation is tuned with, in one place. */

export const PLATE_SIM_MAX_PLATES = 48;
/** Fastest a plate turns, in radians per million years (about 10 cm a year on Earth). */
export const PLATE_SIM_MAX_RATE = 0.0157;
export const PLATE_SIM_MAX_HOTSPOTS = 12;

/**
 * Running totals the GPU keeps for each plate, in this order: cells where its
 * land pressed on another plate's land; cells; continental cells; length of
 * trench its sea floor is sinking at; then the turning force (x, y, z) from
 * slab pull, and from continents gripping each other. Lengths and forces are
 * whole numbers of 1/`FORCE_SCALE`.
 */
export const COUNTERS_PER_PLATE = 10;
export const COUNTER_CRASHES = 0;
export const COUNTER_AREA = 1;
export const COUNTER_CONTINENT = 2;
export const COUNTER_TRENCH = 3;
export const COUNTER_PULL = 4;
export const COUNTER_GRIP = 7;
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
/**
 * Speed slab pull adds, as a share of top speed, for each 1000 km of trench
 * per million square kilometres of plate. A plate the size of South America
 * with a trench down one side comes out near top speed.
 */
export const PULL_GAIN = 3.6;
/** The same for continents gripping each other, per unit of their speed past each other. Stiff. */
export const GRIP_GAIN = 1500;

/** Used to turn cells into kilometres, so the sliders read in Earth's units. */
export const PLANET_RADIUS_KM = 6371;
/** Squeeze (0..1) is stored in the same number as the kind of crust, scaled by this. */
export const STRESS_SCALE = 0.45;
/** Elevation of brand-new sea floor at a ridge (sea level is 0). */
export const RIDGE_HEIGHT = -0.3;
/** Time for new crust to lose about two thirds of its glow, in million years. */
export const HEAT_FADE_YEARS = 12;
/** Depth of the shallow end of a continental shelf (sea level is 0). */
export const SHELF_TOP = -0.04;
/** How much faster than erosion wears mountains it fills enclosed water. */
export const SEDIMENT_FILL = 6;
/** How many times finer the fold pattern is along the push than across it. */
export const FOLD_STRETCH = 5;
/** How high a volcanic island builds (continents sit at about 0.1 and up). */
export const ISLAND_HEIGHT = 0.09;
/** The tallest pile of volcanic rock the sea floor carries: enough to reach the surface from the deeps. */
export const SEAMOUNT_HEIGHT = 1.2;
/** The tallest volcanic field a hotspot builds on a continent. */
export const VOLCANIC_FIELD_HEIGHT = 0.3;

/** Metres per unit of elevation, above and below sea level, for the NOAA ramp. */
export const LAND_METRES = 6500;
export const SEA_METRES = 8000;
/** Elevation of untouched continent, which the ramp shows as low plains. */
export const PLAINS = 0.08;
/** How far above the plains the hardest squeeze can hold the ground. */
export const SUPPORTED_HEIGHT = 0.9;
