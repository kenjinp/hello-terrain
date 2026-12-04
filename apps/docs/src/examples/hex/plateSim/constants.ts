/** Every fixed number the simulation is tuned with, in one place. */

export const PLATE_SIM_MAX_PLATES = 48;
/** Fastest a plate turns, in radians per million years (about 10 cm a year on Earth). */
export const PLATE_SIM_MAX_RATE = 0.0157;
export const PLATE_SIM_MAX_HOTSPOTS = 12;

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
