/** Every fixed number the simulation is tuned with, in one place. */

export const PLATE_SIM_MAX_PLATES = 48;
/** Fastest a plate turns, in radians per million years (about 10 cm a year on Earth). */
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
export const COUNTERS_PER_PLATE = 32;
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
/** The ages of a plate's sea-floor cells added up, in units of `SEA_AGE_UNIT` million years. */
export const COUNTER_SEA_AGE = 16;
export const SEA_AGE_UNIT = 8;
/** Rock that erosion took off the land, sediment laid at coasts, and cells of coast with room for it (`behaviours/rivers.ts`). */
export const COUNTER_RIVER_LOAD = 17;
export const COUNTER_RIVER_LAID = 18;
export const COUNTER_COAST = 19;
/** Units of river load in one unit of height: about a metre and a half each. */
export const RIVER_SCALE = 4096;
/** Sediment on a plate's sea floor before and after each move, and what arcs give back (`behaviours/arcs.ts`). */
export const COUNTER_SEA_SEDIMENT_SETTLED = 20;
export const COUNTER_SEA_SEDIMENT_MOVED = 21;
export const COUNTER_ARC_LAID = 22;
export const COUNTER_ARC_SITES = 23;
/** Arc sites are counted in whole numbers of 1/`ARC_SITE_SCALE` of a cell. */
export const ARC_SITE_SCALE = 16;
export const SEA_SEDIMENT_SCALE = 4096;
/** Crust handed back to a plate's collision belts, in units of `RIVER_SCALE` (`behaviours/mountains.ts`). */
export const COUNTER_CRUST_LAID = 24;
/** Sea-floor sediment taken back off to keep the books straight (see `behaviours/seaFloor.ts`), in `RIVER_SCALE` units. */
export const COUNTER_SEA_FIXED = 25;
/** The pull on a plate of sea floor towards its trenches, where old floor sinks under it: x, y, z (`plates/backArc.ts`). */
export const COUNTER_SUCTION = 26;
/** Where those trenches are: the place of each, weighted the same way and added up, x, y, z. */
export const COUNTER_SUCTION_AT = 29;
/**
 * After every plate's totals, one more for each pair of plates: cells where
 * the continent of one pressed on the continent of the other
 * (`plates/welding.ts`). The pair (a, b), a below b, is at
 * `COUNTER_PAIRS + a * PLATE_SIM_MAX_PLATES + b`.
 */
export const COUNTER_PAIRS = PLATE_SIM_MAX_PLATES * COUNTERS_PER_PLATE;
export const COUNTERS_IN_ALL = COUNTER_PAIRS + PLATE_SIM_MAX_PLATES * PLATE_SIM_MAX_PLATES;
/** Collision belts are counted in whole numbers of 1/`JOIN_SCALE` of a cell. */
export const JOIN_SCALE = 256;
/**
 * Continental crust is counted in whole numbers of 1/`CRUST_COUNT_SCALE`:
 * fine enough that the thin crust drawn out over sea floor counts too. The
 * totals wrap round many times over; only the difference between the two
 * of them is ever used, and that comes out right (`plates/census.ts`).
 */
export const CRUST_COUNT_SCALE = 4096;
export const FORCE_SCALE = 4096;

/** Plates closing at this share of top speed or more squeeze the crust fully. */
export const TYPICAL_CLOSING = 0.4;
/**
 * Stress across a collision that squeezes the crust fully: a plate of 10
 * million square km of sea floor's worth of hold, short of its speed by
 * 30% of top speed, bearing on 1000 km of front.
 */
export const OROGENY_STRESS = 3;
/**
 * How hard a mountain belt pushes back, on the scale of `PULL_GAIN`: high
 * ground bears outward with a force that goes as its height squared, per
 * 1000 km of front. It is the one number that ties the simulation's forces
 * to real ones, set so that a large plate driven hard into another is held
 * by a belt about 5 km high, as India is by Tibet.
 */
export const RESIST_GAIN = 30;
/** How much harder the mantle holds a cell of continent, with its deep root, than one of sea floor. */
export const CONTINENT_DRAG = 3;
/**
 * Speed slab pull adds, as a share of top speed, for each 1000 km of trench
 * per million square kilometres of plate. A plate the size of South America
 * with a trench down one side comes out near top speed.
 */
export const PULL_GAIN = 3.6;
/**
 * The same for continents gripping each other, per unit of their speed past
 * each other along the join. Stiff: a join does not slide. It is not what
 * stops a collision; the mountains do that.
 */
export const GRIP_GAIN = 1500;

/** Used to turn cells into kilometres, so the sliders read in Earth's units. */
export const PLANET_RADIUS_KM = 6371;
/** Elevation of brand-new sea floor at a ridge (sea level is 0). */
export const RIDGE_HEIGHT = -0.3;
/** Time for new crust to lose about two thirds of its glow, in million years. */
export const HEAT_FADE_YEARS = 9;
/**
 * How fast things spread sideways, in square km per million years, so that
 * they cover the same ground at every level of the grid (see
 * `sharePerSpread` in `world.ts`).
 *
 * - Sediment transport is for the erosion slider at its usual 0.004 and
 *   scales with it.
 * - Collapse is how readily thick crust spreads under its own weight, for
 *   crust standing a full unit (6.5 km) above the sea; it goes as the cube
 *   of the height, so low ground does not move and a high plateau flattens
 *   and widens.
 * - Creep is the slow sagging of any continental crust towards the
 *   continent beside it.
 */
/**
 * How long land takes to lose all but 1/e of its height above the level its
 * rivers can cut to,
 * in million years, at the usual erosion setting. Rivers lower a range at a
 * rate that goes with its relief (about 0.15 mm a year for each km), and
 * the crust below floats back up for most of what is taken, so the height
 * itself falls some six times more slowly: by half in about 50 million
 * years, whatever the width of the range or the size of a cell.
 */
export const EROSION_MYR = 70;
/**
 * The slope a river keeps once it has finished cutting, in metres of rise
 * for each km inland: the grade of a large lowland river. Land is not worn
 * below the level this gives it (`systems/grade.ts`), so a continent's
 * interior 1,000 km from the sea settles near 500 m and its coasts near
 * sea level.
 */
export const RIVER_GRADE = 0.5;
export const SEDIMENT_SPREAD = 15000;
export const COLLAPSE_SPREAD = 12000;
export const CREEP_SPREAD = 12;
/** The erosion slider's usual setting, which the two rates above are for. */
export const USUAL_EROSION = 0.004;
/** The share of the sediment on a sinking plate that is scraped onto the upper plate; the rest goes down. */
export const WEDGE_SHARE = 0.5;
/** How many times finer the fold pattern is along the push than across it. */
export const FOLD_STRETCH = 5;
/** How high a volcanic island builds (about 1,200 m; continents sit at about 0.1 and up). */
export const ISLAND_HEIGHT = 0.18;
/** The tallest pile of volcanic rock the sea floor carries: enough to reach the surface from the deeps. */
export const SEAMOUNT_HEIGHT = 1.2;
/** The tallest volcanic field a hotspot builds on a continent. */
export const VOLCANIC_FIELD_HEIGHT = 0.3;

/** Metres per unit of elevation, above and below sea level, for the NOAA ramp. */
/**
 * How much of a pile of sediment shows as height. The rest is the rock
 * beneath sinking under the load: sediment is about two thirds as dense as
 * the mantle that gives way under it. The simulation keeps sediment as the
 * height it adds; its thickness is that divided by this (`SEDIMENT_METRES`).
 */
export const SEDIMENT_FLOATS = 0.45;
export const LAND_METRES = 6500;
/** Metres of sediment in a pile that adds a height of 1. */
export const SEDIMENT_METRES = LAND_METRES / SEDIMENT_FLOATS;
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
export const SEA_METRES = 8000;
