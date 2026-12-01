import { hexCanonical, hexCellCount, hexCenter } from "@hello-terrain/hex";
import {
  hexCanonical as hexCanonicalNode,
  hexCellsEqual,
  hexCenter as hexCenterNode,
  hexLocateUV,
  hexNeighbor,
  octEncode,
} from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  atomicAdd,
  clamp,
  cross,
  dot,
  exp,
  float,
  floor,
  instanceIndex,
  int,
  ivec2,
  length,
  max,
  min,
  mix,
  mx_noise_float,
  normalize,
  positionLocal,
  select,
  smoothstep,
  storage,
  uint,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, Vector3 } from "three/webgpu";
import type { Node, WebGPURenderer } from "three/webgpu";
import { createHexJitter } from "./hexJitter";
import { noaaRampColor } from "./noaaRamp";

/**
 * Plate tectonics that keeps running: plates turn, crust rides on them,
 * sea floor is made where plates part and destroyed where they meet, and
 * continents that run into each other pile up into mountains.
 *
 * The grid stays fixed in space. What moves is the crust: every cell holds
 * one parcel of crust, and a parcel remembers where it sits on its plate
 * (its "rest position", the place it would be if the plate had never
 * moved). Each step a cell looks at the parcels in and around it, works out
 * where each one is now, and keeps the one that has arrived:
 *
 * - none has arrived and two plates are in sight: the plates have parted
 *   here. New sea floor is made, hot;
 * - one: it moves in;
 * - parcels of two plates: the plates overlap. The more buoyant parcel
 *   stays on top and the other is subducted and lost. Sea floor going under
 *   builds a volcanic arc; continent meeting continent piles up.
 *
 * Because a parcel carries its exact rest position, rounding to cells never
 * adds up: after any length of time a plate's interior is still its original
 * crust, each parcel within a cell of where it should be.
 */

export const PLATE_SIM_MAX_PLATES = 48;
/** Fastest a plate turns, in radians per million years (about 10 cm a year on Earth). */
export const PLATE_SIM_MAX_RATE = 0.0157;

export const PLATE_SIM_MAX_HOTSPOTS = 12;
/** Used to turn cells into kilometres, so the sliders read in Earth's units. */
const PLANET_RADIUS_KM = 6371;
/** Squeeze (0..1) is stored in the same number as land (0 or 1), scaled by this. */
const STRESS_SCALE = 0.45;
/** Depth of the shallow end of a continental shelf (sea level is 0). */
const SHELF_TOP = -0.04;
/** How much faster than erosion wears mountains it fills enclosed water. */
const SEDIMENT_FILL = 6;
/** Metres per unit of elevation, above and below sea level, for the NOAA ramp. */
const LAND_METRES = 6500;
/** Elevation of untouched continent, which the ramp shows as low plains. */
const PLAINS = 0.08;
const SEA_METRES = 8000;
/** How many times finer the fold pattern is along the push than across it. */
const FOLD_STRETCH = 5;
/** How high a volcanic island builds (continents sit at about 0.1 and up). */
const ISLAND_HEIGHT = 0.09;

export type PlateSimParams = {
  /** Height gained per million years by fully squeezed continent. */
  mountainRate: number;
  /** How far inland the squeeze reaches before it has faded by about two thirds, in km. */
  crumpleDepthKm: number;
  /** Height gained per million years by sea floor above a subducting plate. */
  arcRate: number;
  /** Share of a mountain's height above the plains lost per million years. */
  erosionRate: number;
  /** Width of the shallow shelf sediment builds off a quiet coast, in km. 0 for none. */
  shelfWidthKm: number;
  /** Number of hotspots, 0 to 12. */
  hotspots: number;
  /** Height gained per million years by sea floor over a hotspot. */
  hotspotRate: number;
};

export const DEFAULT_PARAMS: PlateSimParams = {
  mountainRate: 0.05,
  crumpleDepthKm: 900,
  arcRate: 0.06,
  erosionRate: 0.004,
  shelfWidthKm: 300,
  hotspots: 5,
  hotspotRate: 0.12,
};

/** Elevation of brand-new sea floor at a ridge (sea level is 0). */
const RIDGE_HEIGHT = -0.3;
/** Time for new crust to lose about two thirds of its glow, in million years. */
const HEAT_FADE_YEARS = 12;

export const PLATE_SIM_VIEWS = [
  "crust",
  "terrain",
  "plates",
  "age",
  "elevation",
  "stress",
  "features",
  "land",
] as const;

/** Colours of the features view, for drawing a legend. */
export const PLATE_SIM_FEATURES = [
  { name: "spreading ridge", color: "#ff3b1f", note: "sea floor less than 6 million years old" },
  { name: "subduction front", color: "#b04cff", note: "where sea floor is going under right now" },
  { name: "continental arc", color: "#ff9d2e", note: "sea floor sinking under a continent" },
  { name: "island arc", color: "#ffe14a", note: "sea floor sinking under sea floor" },
  { name: "collision belt", color: "#ffffff", note: "continent pressed into continent" },
  { name: "hotspot", color: "#22e3d0", note: "fixed plume under the plates" },
  { name: "volcanic islands", color: "#2f9e8f", note: "built by a hotspot or an arc" },
  { name: "transform boundary", color: "#4ddb6a", note: "plates sliding past each other" },
  {
    name: "other plate boundary",
    color: "#8a8f98",
    note: "plates barely moving against each other",
  },
] as const;
export type PlateSimView = (typeof PLATE_SIM_VIEWS)[number];

export type PlateSimOptions = {
  plates: number;
  /** Share of the surface that starts as continent, 0 to 1. */
  land: number;
  seed: number;
};

export type PlateSimStatus = {
  /** Simulated time, in millions of years. */
  time: number;
  plates: number;
  steps: number;
  /** Share of the surface that is continental crust, 0 to 1 (updated now and then). */
  land: number;
};

export type PlateSim = {
  level: number;
  bytes: number;
  colorNode: Node;
  setView: (view: PlateSimView) => void;
  setJitter: (on: boolean) => void;
  /** Change how the crust responds. Takes effect from the next step. */
  setParams: (params: Partial<PlateSimParams>) => void;
  reset: (options: PlateSimOptions) => void;
  /** Advance by `years` million years, in as many steps as stability needs. */
  advance: (renderer: WebGPURenderer, years: number) => void;
  /**
   * Read the plate statistics back and let plates react: slow down when
   * their continents collide, pick new headings, split, retire. Resolves when
   * done; call it every so often, one call at a time.
   */
  reorganise: (renderer: WebGPURenderer) => Promise<void>;
  status: () => PlateSimStatus;
  dispose: () => void;
};

type Plate = {
  active: boolean;
  /** Rotation from rest positions to where the plate is now (x, y, z, w). */
  rotation: [number, number, number, number];
  /** Angular velocity, radians per million years. */
  spin: [number, number, number];
  /** Rate the plate was given; it is re-aimed once collisions have slowed it well below. */
  cruise: number;
  /** A rest position somewhere inside the plate, used to aim splits. */
  anchor: [number, number, number];
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDirection(random: () => number): [number, number, number] {
  const z = random() * 2 - 1;
  const phi = random() * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(phi), s * Math.sin(phi), z];
}

/** Smooth value noise in 3D, about -1..1, for laying out the first continents. */
function createNoise(seed: number) {
  const hash = (x: number, y: number, z: number) => {
    let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d) ^ seed;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 2147483648 - 1;
  };
  const fade = (t: number) => t * t * (3 - 2 * t);
  const single = (x: number, y: number, z: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = fade(x - ix);
    const fy = fade(y - iy);
    const fz = fade(z - iz);
    let value = 0;
    for (let c = 0; c < 8; c++) {
      const dx = c & 1;
      const dy = (c >> 1) & 1;
      const dz = c >> 2;
      value +=
        hash(ix + dx, iy + dy, iz + dz) *
        (dx ? fx : 1 - fx) *
        (dy ? fy : 1 - fy) *
        (dz ? fz : 1 - fz);
    }
    return value;
  };
  return (x: number, y: number, z: number, frequency: number, octaves: number) => {
    let value = 0;
    let amplitude = 0.5;
    for (let o = 0; o < octaves; o++) {
      const f = frequency * 2 ** o;
      value += single(x * f + o * 17.3, y * f + o * 5.1, z * f + o * 29.7) * amplitude;
      amplitude *= 0.5;
    }
    return value;
  };
}

export function createPlateSim(level: number): PlateSim {
  const n = 2 ** level;
  const width = 2 * n + 1;
  const slotCount = width * width;
  const cellCount = hexCellCount(level);
  const jitterNodes = createHexJitter(level);
  const { cellAngle, slotOfCell } = jitterNodes;
  // A parcel can stand in for a cell centre up to this far away. Generous on
  // purpose: too small and rounding would open pinholes inside a plate.
  const reach = cellAngle;
  // A step never moves crust further than this, so that the parcel a cell
  // needs is always in the cell itself or one of its six neighbours.
  const maxStepYears = (0.3 * cellAngle) / PLATE_SIM_MAX_RATE;

  // Per cell, twice (the steps go back and forth between the two copies):
  // rest = (rest position, plate number + 1), crust = (elevation, continental, heat, age).
  const restData = new Float32Array(slotCount * 4);
  const crustData = new Float32Array(slotCount * 4);
  const restAttributes = [
    new StorageBufferAttribute(restData, 4),
    new StorageBufferAttribute(new Float32Array(slotCount * 4), 4),
  ];
  const crustAttributes = [
    new StorageBufferAttribute(crustData, 4),
    new StorageBufferAttribute(new Float32Array(slotCount * 4), 4),
  ];
  // Per plate: rotation quaternion, then angular velocity.
  const plateData = new Float32Array(PLATE_SIM_MAX_PLATES * 8);
  const plateAttribute = new StorageBufferAttribute(plateData, 4);
  // Running totals per plate: continent-on-continent overlaps, cells, continental cells.
  const counterData = new Uint32Array(PLATE_SIM_MAX_PLATES * 3);
  const counterAttribute = new StorageBufferAttribute(counterData, 1);

  const restRead = restAttributes.map((a) => storage(a, "vec4", slotCount).toReadOnly());
  const restWrite = restAttributes.map((a) => storage(a, "vec4", slotCount));
  const crustRead = crustAttributes.map((a) => storage(a, "vec4", slotCount).toReadOnly());
  const crustWrite = crustAttributes.map((a) => storage(a, "vec4", slotCount));
  // What is squeezing each parcel: 0 nothing, 1 continent on continent,
  // 2 sea floor under continent, 3 sea floor under sea floor; plus 0.5 while
  // the parcel sits right on the overlap. With it, in y, z and w: the
  // direction the squeeze came from, as a vector in the plate's rest frame.
  const tagData = new Float32Array(slotCount * 4);
  const tagAttributes = [
    new StorageBufferAttribute(tagData, 4),
    new StorageBufferAttribute(new Float32Array(slotCount * 4), 4),
  ];
  const tagRead = tagAttributes.map((a) => storage(a, "vec4", slotCount).toReadOnly());
  const tagWrite = tagAttributes.map((a) => storage(a, "vec4", slotCount));
  const plateInfo = storage(plateAttribute, "vec4", PLATE_SIM_MAX_PLATES * 2).toReadOnly();
  const counters = storage(counterAttribute, "uint", PLATE_SIM_MAX_PLATES * 3).toAtomic();

  // Fixed points in space where the mantle wells up: (direction, strength).
  const hotspotData = new Float32Array(PLATE_SIM_MAX_HOTSPOTS * 4);
  const hotspotAttribute = new StorageBufferAttribute(hotspotData, 4);
  const hotspots = storage(hotspotAttribute, "vec4", PLATE_SIM_MAX_HOTSPOTS).toReadOnly();
  const cellKm = cellAngle * PLANET_RADIUS_KM;
  // A plume's footprint: about 150 km across, or one cell if cells are larger.
  const hotspotReach = Math.cos(Math.max(cellAngle * 0.75, 75 / PLANET_RADIUS_KM));
  // Crustal grain about 500 km across, whatever the level.
  const grainFrequency = (PLANET_RADIUS_KM / 500) * 1.0;
  const SEA_CARRY = Math.exp(-cellKm / 250);
  // Ridges about 350 km apart, or four cells if cells are too coarse for that.
  const foldFrequency = PLANET_RADIUS_KM / Math.max(350, 4 * cellKm);
  // Depth gained per cell going out across the shelf: from the shelf top down
  // to the deep sea floor over the shelf's width.
  const shelfStep = (widthKm: number) =>
    widthKm <= 0 ? 10 : ((0.6 + SHELF_TOP) * cellKm) / widthKm;

  const mountainRate = uniform(DEFAULT_PARAMS.mountainRate);
  const arcRate = uniform(DEFAULT_PARAMS.arcRate);
  const erosionRate = uniform(DEFAULT_PARAMS.erosionRate);
  const hotspotRate = uniform(DEFAULT_PARAMS.hotspotRate);
  const shelfDrop = uniform(shelfStep(DEFAULT_PARAMS.shelfWidthKm));
  const landCarry = uniform(Math.exp(-cellKm / DEFAULT_PARAMS.crumpleDepthKm));
  const years = uniform(0);
  const view = uniform(0, "int");
  const jitter = uniform(1);
  const splitFrom = uniform(0);
  const splitTo = uniform(0);
  const splitNormal = uniform(new Vector3(0, 0, 1));
  const splitOffset = uniform(0);

  const cellOfSlot = (slot: Node) =>
    ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
  const forEachCell = (body: (slot: Node, cell: Node) => void) =>
    Fn(() => {
      const slot = uint(instanceIndex).toVar();
      const cell = cellOfSlot(slot).toVar();
      If(hexCellsEqual(hexCanonicalNode(cell, int(level)), cell), () => {
        body(slot, cell);
      });
    })().compute(slotCount);

  const turn = (q: Node, v: Node) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
  const turnBack = (q: Node, v: Node) => turn(vec4(q.xyz.negate(), q.w), v);
  const plateRow = (plate: Node) => uint(plate.sub(1)).mul(uint(2));

  // --- Step 1: move the crust -------------------------------------------------

  const movePass = forEachCell((slot, cell) => {
    const center = hexCenterNode(cell, int(level)).toVar();
    const previous = restRead[0].element(slot).toVar();
    const home = previous.w.toVar();

    const found = float(0).toVar();
    const bestRest = vec4(0).toVar();
    const bestCrust = vec4(0).toVar();
    const bestTag = vec4(0).toVar();
    const bestAt = vec3(0).toVar();
    const bestGap = float(1e9).toVar();
    const bestLift = float(0).toVar();
    // The parcel that lost to the one on top, if plates overlap here.
    const under = float(0).toVar();
    const underCrust = vec4(0).toVar();
    const underPlate = float(0).toVar();
    // For telling a parted boundary from a pinhole inside one plate.
    const strangers = float(0).toVar();
    const nearestGap = float(1e9).toVar();
    const nearestCrust = vec4(0).toVar();

    // Every parcel in sight, kept for working out which way a boundary faces.
    const seen: { at: Node; plate: Node; land: Node }[] = [];
    const consider = (theirSlot: Node) => {
      const rest = restRead[0].element(theirSlot).toVar();
      const seenAt = vec3(0).toVar();
      const seenPlate = float(0).toVar();
      const seenLand = float(0).toVar();
      seen.push({ at: seenAt, plate: seenPlate, land: seenLand });
      If(rest.w.greaterThan(0.5), () => {
        const crust = crustRead[0].element(theirSlot).toVar();
        const at = turn(plateInfo.element(plateRow(rest.w)), rest.xyz).toVar();
        seenAt.assign(at);
        seenPlate.assign(rest.w);
        seenLand.assign(select(crust.y.greaterThan(0.5), float(1), float(0)));
        const offset = at.sub(center).toVar();
        const gap = dot(offset, offset).toVar();
        If(rest.w.notEqual(home), () => {
          strangers.assign(1);
        });
        If(gap.lessThan(nearestGap), () => {
          nearestGap.assign(gap);
          nearestCrust.assign(crust);
        });
        If(gap.lessThan(reach * reach), () => {
          // What stays on top: continent always rides over sea floor.
          // Between two plates of the same kind, one plate is the upper one
          // along the whole boundary (decided per plate, not per cell, or
          // the two would interleave and shred each other).
          const rank = float(uint(rest.w).mul(uint(2654435761)).shiftRight(uint(20)));
          const lift = select(floor(crust.y.add(0.25)).equal(1), float(8192), float(0))
            .add(rank)
            .toVar();
          const take = () => {
            found.assign(1);
            bestRest.assign(rest);
            bestCrust.assign(crust);
            const theirTag = tagRead[0].element(theirSlot);
            bestTag.assign(vec4(floor(theirTag.x), theirTag.yzw));
            bestAt.assign(at);
            bestGap.assign(gap);
            bestLift.assign(lift);
          };
          const sink = (crustDown: Node, plateDown: Node) => {
            under.assign(1);
            underCrust.assign(crustDown);
            underPlate.assign(plateDown);
          };
          If(found.lessThan(0.5), take)
            .ElseIf(rest.w.equal(bestRest.w), () => {
              // Same plate: simply the nearer parcel.
              If(gap.lessThan(bestGap), take);
            })
            .ElseIf(lift.greaterThan(bestLift), () => {
              sink(bestCrust, bestRest.w);
              take();
            })
            .Else(() => {
              sink(crust, rest.w);
            });
        });
      });
    };

    consider(slot);
    for (let k = 0; k < 6; k++) {
      const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
      If(neighbour.z.equal(1), () => {
        consider(slotOfCell(neighbour));
      });
    }

    const homeRotation = plateInfo.element(plateRow(max(home, 1))).toVar();
    const freshRest = vec4(turnBack(homeRotation, center), home);

    If(found.greaterThan(0.5), () => {
      If(under.greaterThan(0.5), () => {
        // How fast the lower plate is being driven under the upper one here.
        const upperSpin = plateInfo.element(plateRow(bestRest.w).add(uint(1))).xyz;
        const lowerSpin = plateInfo.element(plateRow(underPlate).add(uint(1))).xyz;
        const relative = cross(lowerSpin.sub(upperSpin), center).toVar();
        // Which way the boundary faces: from the parcels of the lower plate
        // towards the parcels of the upper one.
        const facing = vec3(0).toVar();
        for (const parcel of seen) {
          const side = select(
            parcel.plate.equal(bestRest.w),
            float(1),
            select(parcel.plate.equal(underPlate), float(-1), float(0)),
          );
          facing.addAssign(parcel.at.sub(center).mul(side));
        }
        const closing = select(
          length(facing).greaterThan(cellAngle * 0.05),
          dot(relative, normalize(facing)),
          float(0),
        );
        const upperLand = bestCrust.y.greaterThan(0.5);
        const lowerLand = underCrust.y.greaterThan(0.5);
        // The upper plate is squeezed: hardest when continent meets continent.
        // The squeeze is stored with the parcel; the ageing pass spreads it
        // inland and turns it into mountains or island arcs.
        const squeeze = clamp(closing.div(PLATE_SIM_MAX_RATE), 0, 1)
          .mul(select(lowerLand, float(1), float(0.7)))
          .toVar();
        const upperKind = floor(bestCrust.y.add(0.25));
        const before = bestCrust.y.sub(upperKind).div(STRESS_SCALE);
        bestCrust.y.assign(upperKind.add(max(before, squeeze).mul(STRESS_SCALE)));
        const push = squeeze;
        const upperContinent = floor(bestCrust.y.add(0.25)).equal(1);
        const lowerContinent = floor(underCrust.y.add(0.25)).equal(1);
        If(squeeze.greaterThan(0.02), () => {
          // Remember which way the push came from, in the plate's own frame
          // so that it turns with the plate.
          const pushFrom = turnBack(
            plateInfo.element(plateRow(bestRest.w)),
            facing.div(max(length(facing), 1e-6)),
          );
          bestTag.assign(
            vec4(
              select(upperContinent, select(lowerContinent, float(1.5), float(2.5)), float(3.5)),
              pushFrom,
            ),
          );
        });
        If(lowerLand.and(upperLand).and(push.greaterThan(0)), () => {
          atomicAdd(counters.element(uint(bestRest.w.sub(1)).mul(uint(3))), uint(1));
          atomicAdd(counters.element(uint(underPlate.sub(1)).mul(uint(3))), uint(1));
        });
      });
      // Docking. Land that runs into a bigger body of land on another plate
      // does not plough through it: it sticks, and from then on belongs to
      // that plate. This is how islands and slivers of continent end up
      // plastered along a continent's edge instead of cutting a channel
      // through it.
      If(bestCrust.y.greaterThan(0.5), () => {
        const otherPlate = float(0).toVar();
        for (const parcel of seen) {
          If(parcel.land.greaterThan(0.5).and(parcel.plate.notEqual(bestRest.w)), () => {
            otherPlate.assign(parcel.plate);
          });
        }
        If(otherPlate.greaterThan(0.5), () => {
          const mine = float(0).toVar();
          const theirs = float(0).toVar();
          const facing = vec3(0).toVar();
          for (const parcel of seen) {
            const isMine = parcel.plate.equal(bestRest.w);
            const isTheirs = parcel.plate.equal(otherPlate);
            mine.addAssign(select(isMine, parcel.land, float(0)));
            theirs.addAssign(select(isTheirs, parcel.land, float(0)));
            facing.addAssign(
              parcel.at
                .sub(center)
                .mul(select(isMine, float(1), select(isTheirs, float(-1), float(0)))),
            );
          }
          const mySpin = plateInfo.element(plateRow(bestRest.w).add(uint(1))).xyz;
          const otherSpin = plateInfo.element(plateRow(otherPlate).add(uint(1))).xyz;
          const closing = dot(
            cross(otherSpin.sub(mySpin), center),
            facing.div(max(length(facing), 1e-6)),
          )
            .div(PLATE_SIM_MAX_RATE)
            .toVar();
          const rankOf = (plate: Node) =>
            float(uint(plate).mul(uint(2654435761)).shiftRight(uint(20)));
          const outnumbered = theirs
            .greaterThan(mine)
            .or(theirs.equal(mine).and(rankOf(otherPlate).greaterThan(rankOf(bestRest.w))));
          If(closing.greaterThan(0.05).and(theirs.greaterThan(1.5)).and(outnumbered), () => {
            const otherRotation = plateInfo.element(plateRow(otherPlate));
            // A real landmass arriving counts towards welding the two plates;
            // an island or a sliver does not stop a plate.
            If(mine.greaterThan(2.5), () => {
              atomicAdd(counters.element(uint(bestRest.w.sub(1)).mul(uint(3))), uint(1));
              atomicAdd(counters.element(uint(otherPlate.sub(1)).mul(uint(3))), uint(1));
            });
            bestRest.assign(vec4(turnBack(otherRotation, bestAt), otherPlate));
            // The join is squeezed like any other collision.
            const docked = floor(bestCrust.y.add(0.25));
            const before = bestCrust.y.sub(docked).div(STRESS_SCALE);
            bestCrust.y.assign(docked.add(max(before, clamp(closing, 0, 1)).mul(STRESS_SCALE)));
            bestTag.assign(
              vec4(1.5, turnBack(otherRotation, facing.div(max(length(facing), 1e-6)))),
            );
          });
        });
      });
      restWrite[1].element(slot).assign(bestRest);
      crustWrite[1].element(slot).assign(bestCrust);
      tagWrite[1].element(slot).assign(bestTag);
    })
      .ElseIf(strangers.lessThan(0.5).and(nearestGap.lessThan(1e8)), () => {
        // A pinhole inside one plate, from rounding: patch it with the crust
        // next to it. Nothing has parted here.
        restWrite[1].element(slot).assign(freshRest);
        crustWrite[1].element(slot).assign(nearestCrust);
        tagWrite[1].element(slot).assign(vec4(0));
      })
      .Else(() => {
        // The plates have parted: new sea floor, hot and high.
        restWrite[1].element(slot).assign(freshRest);
        crustWrite[1].element(slot).assign(vec4(RIDGE_HEIGHT, 0, 1, 0));
        tagWrite[1].element(slot).assign(vec4(0));
      });
  }).setName(`plateSimMove${level}`);

  // --- Step 2: let the crust age ------------------------------------------------

  const agePass = forEachCell((slot, cell) => {
    const center = hexCenterNode(cell, int(level)).toVar();
    const rest = restRead[1].element(slot).toVar();
    const crust = crustRead[1].element(slot).toVar();
    const elevation = crust.x.toVar();
    // 0 = sea floor, 1 = continent, 2 = volcanic land (islands built on sea floor).
    const kind = floor(crust.y.add(0.25)).toVar();
    const land = select(kind.greaterThan(0.5), float(1), float(0)).toVar();
    const stress = crust.y.sub(kind).div(STRESS_SCALE).toVar();
    const age = crust.w.add(years).toVar();
    // Heat fades over some tens of millions of years.
    const heat = crust.z.mul(exp(years.div(-HEAT_FADE_YEARS))).toVar();

    const around = float(0).toVar();
    const count = float(0).toVar();
    const spread = float(0).toVar();
    const highest = float(-10).toVar();
    const continents = float(0).toVar();
    const spreadTag = vec4(0).toVar();
    const tag = tagRead[1].element(slot).toVar();
    for (let k = 0; k < 6; k++) {
      const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
      If(neighbour.z.equal(1), () => {
        const theirSlot = slotOfCell(neighbour).toVar();
        const theirs = crustRead[1].element(theirSlot).toVar();
        highest.assign(max(highest, min(theirs.x, SHELF_TOP)));
        const theirKind = floor(theirs.y.add(0.25)).toVar();
        const theirLand = select(theirKind.greaterThan(0.5), float(1), float(0)).toVar();
        If(theirKind.equal(1), () => {
          continents.addAssign(1);
        });
        If(theirLand.greaterThan(0.5), () => {
          around.addAssign(theirs.x);
          count.addAssign(1);
        });
        // Squeeze passes from parcel to parcel within a plate, losing a
        // little each cell: far through continent, a short way through sea floor.
        If(restRead[1].element(theirSlot).w.equal(rest.w), () => {
          const carried = theirs.y
            .sub(theirKind)
            .div(STRESS_SCALE)
            .mul(select(land.mul(theirLand).greaterThan(0.5), landCarry, SEA_CARRY));
          If(carried.greaterThan(spread), () => {
            spread.assign(carried);
            const theirTag = tagRead[1].element(theirSlot);
            spreadTag.assign(vec4(floor(theirTag.x), theirTag.yzw));
          });
        });
      });
    }
    // Squeeze relaxes in about ten million years once nothing feeds it.
    const lingering = stress.mul(exp(years.div(-10))).toVar();
    // Squeeze that arrived from next door brings its cause along with it.
    If(spread.greaterThan(lingering).and(tag.x.fract().lessThan(0.25)), () => {
      tag.assign(spreadTag);
    });
    stress.assign(clamp(max(lingering, spread), 0, 1));
    If(stress.lessThan(0.03), () => {
      tag.x.assign(0);
    });
    tagWrite[0].element(slot).assign(tag);

    // Mantle plumes stay put while the plates slide over them.
    const plume = float(0).toVar();
    for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
      const hotspot = hotspots.element(uint(h)).toVar();
      If(hotspot.w.greaterThan(0).and(dot(center, hotspot.xyz).greaterThan(hotspotReach)), () => {
        plume.assign(max(plume, hotspot.w));
      });
    }

    // Rock is not uniform: the same squeeze raises some places more than
    // others. The pattern belongs to the crust, so it travels with the plate.
    const grain = mx_noise_float(rest.xyz.mul(grainFrequency)).toVar();
    // Mountains fold into ridges that run along the boundary pushing on
    // them. So the pattern for squeezed continent is stretched: it changes
    // quickly in the direction of the push and slowly across it.
    const pushFrom = tag.yzw.toVar();
    const pushed = length(pushFrom).greaterThan(0.5);
    const folded = rest.xyz
      .mul(foldFrequency / FOLD_STRETCH)
      .add(pushFrom.mul(dot(rest.xyz, pushFrom)).mul(foldFrequency * (1 - 1 / FOLD_STRETCH)));
    const fold = float(1).sub(mx_noise_float(folded).mul(2.2).abs().min(1));
    // Sharp crests, broad valleys; plain grain where no push is recorded.
    const relief = select(
      pushed,
      fold.mul(fold).mul(1.9).add(0.05),
      grain.mul(1.6).add(0.7).max(0.1),
    );

    If(kind.equal(1), () => {
      // Continent. Crumpling: the squeeze thickens the crust, less as it
      // nears its limit.
      // Squared: a hard squeeze builds far more than a faint one, so ranges
      // stand near the boundary and fade inland instead of lifting everything.
      const rise = stress
        .mul(stress)
        .mul(mountainRate)
        .mul(years)
        .mul(relief)
        .mul(max(float(1).sub(elevation), 0));
      elevation.addAssign(rise);
      elevation.addAssign(
        plume
          .mul(hotspotRate)
          .mul(years)
          .mul(0.4)
          .mul(max(float(1).sub(elevation.div(0.6)), 0)),
      );
      // Mountains slump into the land beside them and wear down.
      If(count.greaterThan(0), () => {
        elevation.addAssign(
          around
            .div(count)
            .sub(elevation)
            .mul(min(years.mul(0.006), 0.5)),
        );
      });
      elevation.subAssign(max(elevation.sub(0.1), 0).mul(min(years.mul(erosionRate), 0.5)));
      heat.assign(min(heat.add(rise.mul(1.5)), max(heat, 0.5)));
    })
      .ElseIf(kind.equal(2), () => {
        // Volcanic land: islands standing on sea floor. They keep building
        // while something feeds them, up to a modest height...
        const feeding = stress
          .mul(arcRate)
          .mul(smoothstep(-0.05, 0.3, grain))
          .add(plume.mul(hotspotRate));
        const eruption = feeding.mul(years).mul(max(float(1).sub(elevation.div(ISLAND_HEIGHT)), 0));
        elevation.addAssign(eruption);
        heat.assign(min(heat.add(eruption.mul(6)), max(heat, 0.9)));
        // ...and once it stops they wear down and sink back under the sea.
        // That is what turns a hotspot's trail into a chain of islands
        // instead of an ever-growing stripe of land.
        If(stress.lessThan(0.05).and(plume.lessThan(0.05)), () => {
          elevation.subAssign(years.mul(erosionRate).mul(2));
          If(elevation.lessThan(0), () => {
            kind.assign(0);
          });
        });
        // Caught in a collision beside a continent, an island arc is welded on
        // and is continent from then on.
        If(continents.greaterThan(2.5).and(stress.greaterThan(0.3)), () => {
          kind.assign(1);
          elevation.assign(max(elevation, 0.1));
        });
      })
      .Else(() => {
        // Sea floor cools, shrinks and sinks as it ages, unless something is
        // building on it.
        const settled = float(RIDGE_HEIGHT).sub(float(0.55).mul(float(1).sub(exp(age.div(-70)))));
        // Sediment washed off the land builds a shelf: shallow beside the
        // coast, each cell further out a step deeper, until it meets the
        // ordinary sea floor. Not where a plate is going under: a trench
        // swallows what reaches it.
        const apron = highest.sub(shelfDrop);
        const shelved = apron.greaterThan(settled).and(stress.lessThan(0.1));
        // Water nearly shut in by continent (a narrow rift, an inlet) catches
        // far more: it fills right up, and in time becomes land. A rift that
        // keeps opening outruns this and becomes a sea.
        const enclosed = max(continents.sub(3), 0).div(3).toVar();
        const building = clamp(stress.mul(3).add(plume.mul(3)).add(enclosed.mul(3)), 0, 1);
        const target = select(shelved, apron, settled);
        const pace = select(shelved, erosionRate.mul(10), float(0.06));
        elevation.addAssign(
          target
            .sub(elevation)
            .mul(min(years.mul(pace), 1))
            .mul(building.oneMinus()),
        );
        elevation.addAssign(enclosed.mul(erosionRate).mul(SEDIMENT_FILL).mul(years));
        // Volcanoes above the sinking plate: an arc of islands, not a wall.
        const volcano = stress
          .mul(arcRate)
          .mul(years)
          .mul(smoothstep(-0.05, 0.3, grain));
        const eruption = volcano.add(plume.mul(hotspotRate).mul(years));
        elevation.addAssign(eruption);
        heat.assign(min(heat.add(eruption.mul(6)), max(heat, 0.9)));
        // What has built up above the waves is land: part of the continent
        // if it silted up between continents, otherwise an island.
        If(elevation.greaterThan(0.02), () => {
          kind.assign(select(enclosed.greaterThan(0), float(1), float(2)));
        });
      });
    heat.assign(max(heat, plume.mul(0.8)));

    restWrite[0].element(slot).assign(rest);
    crustWrite[0]
      .element(slot)
      .assign(vec4(elevation, kind.add(stress.mul(STRESS_SCALE)), heat, age));
    const row = uint(rest.w.sub(1)).mul(uint(3));
    atomicAdd(counters.element(row.add(uint(1))), uint(1));
    If(kind.equal(1), () => {
      atomicAdd(counters.element(row.add(uint(2))), uint(1));
    });
  }).setName(`plateSimAge${level}`);

  // --- Splitting a plate in two --------------------------------------------------

  const splitPass = Fn(() => {
    const rest = restWrite[0].element(instanceIndex).toVar();
    If(rest.w.equal(splitFrom), () => {
      // A wobbly great circle, so the rift is not a ruled line.
      const wobble = mx_noise_float(rest.xyz.mul(4)).mul(0.25);
      If(dot(rest.xyz, splitNormal).add(wobble).greaterThan(splitOffset), () => {
        restWrite[0].element(instanceIndex).assign(vec4(rest.xyz, splitTo));
      });
    });
  })()
    .compute(slotCount)
    .setName(`plateSimSplit${level}`);

  // --- Colours -----------------------------------------------------------------

  const colorNode = Fn(() => {
    const direction = normalize(positionLocal).toVar();
    const cells = jitterNodes.jitteredCells(direction);
    const nearestWeight = float(-1).toVar();
    const nearestSlot = uint(0).toVar();
    const secondWeight = float(-1).toVar();
    const secondSlot = uint(0).toVar();
    const nearestSite = vec3(0).toVar();
    const secondSite = vec3(0).toVar();
    const total = float(1e-20).toVar();
    const blended = vec4(0).toVar();
    for (const candidate of cells) {
      If(candidate.weight.greaterThan(nearestWeight), () => {
        secondWeight.assign(nearestWeight);
        secondSlot.assign(nearestSlot);
        secondSite.assign(nearestSite);
        nearestWeight.assign(candidate.weight);
        nearestSlot.assign(candidate.slot);
        nearestSite.assign(candidate.site);
      }).ElseIf(candidate.weight.greaterThan(secondWeight), () => {
        secondWeight.assign(candidate.weight);
        secondSlot.assign(candidate.slot);
        secondSite.assign(candidate.site);
      });
      total.addAssign(candidate.weight);
      blended.addAssign(crustRead[0].element(candidate.slot).mul(candidate.weight));
    }
    blended.divAssign(total);
    // Jitter off: the true cell, unblended.
    const trueSlot = slotOfCell(hexLocateUV(octEncode(direction), int(level))).toVar();
    const shown = select(jitter.greaterThan(0.5), nearestSlot, trueSlot).toVar();
    const crust = select(jitter.greaterThan(0.5), blended, crustRead[0].element(shown)).toVar();
    const plate = restRead[0].element(shown).w.toVar();
    const elevation = crust.x;
    const heat = crust.z;
    const age = crust.w;
    const land = crustRead[0].element(shown).y.greaterThan(0.5);
    const rgb = (hex: number) =>
      vec3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);

    // New crust glows red and darkens as it cools.
    const glow = vec3(1, 0.22, 0.04)
      .mul(heat.pow(1.5))
      .add(vec3(0.9, 0.7, 0.2).mul(heat.pow(6)));

    const rock = mix(rgb(0x4a463f), rgb(0xb9b2a4), smoothstep(0.1, 0.7, elevation));
    const basalt = mix(rgb(0x23262d), rgb(0x0e1014), smoothstep(0, 120, age));
    const bare = select(land, rock, basalt).add(glow);

    // Lowlands green, uplands brown, high ground bare rock, and snow only on
    // the highest ranges (lower towards the poles).
    const snowLine = float(0.8).sub(direction.z.mul(direction.z).mul(0.7));
    const green = mix(rgb(0x4f8a45), rgb(0xb9a56b), smoothstep(0.12, 0.35, elevation));
    const ground = mix(
      mix(green, rgb(0x7b7268), smoothstep(0.35, 0.65, elevation)),
      rgb(0xf2f5f8),
      smoothstep(-0.04, 0.04, elevation.sub(snowLine)),
    );
    const sea = mix(
      mix(rgb(0x7fd0e6), rgb(0x3f8fc9), smoothstep(0.03, 0.2, elevation.negate())),
      rgb(0x0a2452),
      smoothstep(0.2, 0.85, elevation.negate()),
    );
    const terrain = select(land, ground, sea.add(glow.mul(0.6)));

    const h = uint(plate).mul(uint(747796405)).add(uint(2891336453)).toVar();
    h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(0x7feb352d)));
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x846ca68b)));
    h.assign(h.bitXor(h.shiftRight(uint(16))));
    const plateColor = vec3(
      float(h.bitAnd(uint(255))),
      float(h.shiftRight(uint(8)).bitAnd(uint(255))),
      float(h.shiftRight(uint(16)).bitAnd(uint(255))),
    )
      .div(255)
      .mul(0.7)
      .add(0.25);
    const plates = plateColor.mul(select(land, float(1), float(0.5)));

    // Age: bands every 20 million years, as on maps of the real sea floor.
    const band = age.div(20).fract().mul(0.25).add(0.75);
    const ageRamp = mix(
      mix(rgb(0xd7301f), rgb(0xfdcc8a), smoothstep(0, 60, age)),
      rgb(0x2b6cb0),
      smoothstep(60, 180, age),
    );
    const ages = select(land, rgb(0x5c5a56), ageRamp.mul(band));

    // Elevation on geomancer's NOAA ramp. The simulation's units become
    // metres: untouched continent sits a couple of hundred metres up, the
    // highest ranges near 6 km, the deepest sea floor near 7 km down.
    const heights = noaaRampColor(
      select(
        land,
        max(elevation.sub(PLAINS), 0.002).mul(LAND_METRES),
        min(elevation, -0.0001).mul(SEA_METRES),
      ),
    );

    const kind = crustRead[0].element(shown).y;
    const squeezed = kind.sub(floor(kind.add(0.25))).div(STRESS_SCALE);
    const stressView = mix(
      select(land, rgb(0x3a3936), rgb(0x15171c)),
      rgb(0xff5a2a),
      clamp(squeezed, 0, 1),
    );

    // Features: what tectonics is doing to each place.
    const hex = (css: string) => rgb(Number.parseInt(css.slice(1), 16));
    const [
      ridgeColor,
      frontColor,
      continentalArc,
      islandArc,
      collision,
      hotspotColor,
      islandColor,
      transformColor,
      boundaryColor,
    ] = PLATE_SIM_FEATURES.map((feature) => hex(feature.color));
    const tag = tagRead[0].element(shown).x.toVar();
    const cause = floor(tag);
    const crustKind = floor(kind.add(0.25));
    const strength = clamp(squeezed.mul(1.6).add(0.25), 0, 1);
    const features = select(land, rgb(0x3d3c39), rgb(0x12151b)).toVar();
    // A line wherever the two nearest cells belong to different plates.
    const plateHere = restRead[0].element(nearestSlot).w.toVar();
    const plateThere = restRead[0].element(secondSlot).w.toVar();
    const edge = plateThere
      .notEqual(plateHere)
      .and(secondWeight.greaterThan(nearestWeight.mul(0.45)));
    // How the two plates move against each other at this point: across the
    // boundary (closing or parting) or along it (sliding past).
    const slip = cross(
      plateInfo
        .element(plateRow(max(plateHere, 1)).add(uint(1)))
        .xyz.sub(plateInfo.element(plateRow(max(plateThere, 1)).add(uint(1))).xyz),
      direction,
    ).toVar();
    const acrossEdge = secondSite.sub(nearestSite).toVar();
    const across = dot(slip, acrossEdge.div(max(length(acrossEdge), 1e-6)))
      .abs()
      .toVar();
    const along = length(slip).mul(length(slip)).sub(across.mul(across)).max(0).sqrt();
    // A transform: clearly moving, and mostly sideways.
    const sliding = length(slip)
      .greaterThan(PLATE_SIM_MAX_RATE * 0.12)
      .and(along.greaterThan(across.mul(1.5)));
    features.assign(select(edge, select(sliding, transformColor, boundaryColor), features));
    features.assign(select(crustKind.equal(2), islandColor, features));
    features.assign(select(cause.equal(1), mix(features, collision, strength), features));
    features.assign(select(cause.equal(2), mix(features, continentalArc, strength), features));
    features.assign(select(cause.equal(3), mix(features, islandArc, strength), features));
    features.assign(
      select(tag.fract().greaterThan(0.25).and(cause.greaterThan(1.5)), frontColor, features),
    );
    features.assign(select(land.not().and(age.lessThan(6)), ridgeColor, features));
    const overPlume = float(0).toVar();
    for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
      const hotspot = hotspots.element(uint(h));
      overPlume.assign(
        max(
          overPlume,
          select(dot(direction, hotspot.xyz).greaterThan(hotspotReach), hotspot.w, float(0)),
        ),
      );
    }
    features.assign(select(overPlume.greaterThan(0.5), hotspotColor, features));

    // Land: everything above sea level as land, everything else one blue.
    const landMask = select(land, ground, rgb(0x2f6fb3));

    const color = bare.toVar();
    color.assign(select(view.equal(1), terrain, color));
    color.assign(select(view.equal(2), plates, color));
    color.assign(select(view.equal(3), ages, color));
    color.assign(select(view.equal(4), heights, color));
    color.assign(select(view.equal(5), stressView, color));
    color.assign(select(view.equal(6), features, color));
    color.assign(select(view.equal(7), landMask, color));
    const light = normalize(vec3(0.5, -0.6, 0.65));
    return color.mul(max(direction.dot(light), float(0)).mul(0.4).add(0.65));
  })();

  // --- The plates themselves, on the CPU ------------------------------------------

  const params: PlateSimParams = { ...DEFAULT_PARAMS };
  let random = mulberry32(1);
  const plates: Plate[] = [];
  let time = 0;
  let steps = 0;
  let landShare = 0;
  let nextSplit = 0;
  let nextTurn = 0;
  const lastCounters = new Float64Array(PLATE_SIM_MAX_PLATES * 3);
  let stepsAtLastRead = 0;

  const newSpin = (): { spin: [number, number, number]; cruise: number } => {
    const axis = randomDirection(random);
    const cruise = PLATE_SIM_MAX_RATE * (0.35 + 0.65 * random());
    return { spin: [axis[0] * cruise, axis[1] * cruise, axis[2] * cruise], cruise };
  };

  const uploadPlates = () => {
    for (let p = 0; p < PLATE_SIM_MAX_PLATES; p++) {
      const plate = plates[p];
      plateData.set(plate ? plate.rotation : [0, 0, 0, 1], p * 8);
      plateData.set(plate && plate.active ? [...plate.spin, 0] : [0, 0, 0, 0], p * 8 + 4);
    }
    plateAttribute.needsUpdate = true;
  };

  /** Turn every plate by `dt` million years of its spin. */
  const turnPlates = (dt: number) => {
    for (const plate of plates) {
      if (!plate.active) continue;
      const [sx, sy, sz] = plate.spin;
      const rate = Math.hypot(sx, sy, sz);
      if (rate < 1e-12) continue;
      const half = (rate * dt) / 2;
      const s = Math.sin(half) / rate;
      const [ax, ay, az, aw] = [sx * s, sy * s, sz * s, Math.cos(half)];
      const [bx, by, bz, bw] = plate.rotation;
      // rotation = step * rotation
      const x = aw * bx + ax * bw + ay * bz - az * by;
      const y = aw * by - ax * bz + ay * bw + az * bx;
      const z = aw * bz + ax * by - ay * bx + az * bw;
      const w = aw * bw - ax * bx - ay * by - az * bz;
      const norm = Math.hypot(x, y, z, w);
      plate.rotation = [x / norm, y / norm, z / norm, w / norm];
    }
  };

  const reset = (options: PlateSimOptions) => {
    random = mulberry32(options.seed * 7919 + 101);
    const noise = createNoise(options.seed * 31 + 7);
    const count = Math.max(2, Math.min(PLATE_SIM_MAX_PLATES - 8, Math.floor(options.plates)));
    plates.length = 0;
    for (let p = 0; p < count; p++) {
      plates.push({
        active: true,
        rotation: [0, 0, 0, 1],
        anchor: randomDirection(random),
        ...newSpin(),
      });
    }
    // Continents: the highest part of a noise field, however much is asked
    // for. The field only decides where they are: they start low and nearly
    // flat, so every range seen later is one the plates built.
    const center = [0, 0, 0];
    const cell = [0, 0];
    const heights = new Float32Array(slotCount);
    const sample: number[] = [];
    for (let slot = 0; slot < slotCount; slot++) {
      const i = (slot % width) - n;
      const j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, cell);
      if (cell[0] !== i || cell[1] !== j) continue;
      hexCenter(i, j, level, center);
      const height = noise(center[0], center[1], center[2], 1.1, 5);
      heights[slot] = height;
      if (slot % 7 === 0) sample.push(height);
    }
    sample.sort((a, b) => a - b);
    const shore = sample[Math.floor(sample.length * (1 - Math.max(0, Math.min(1, options.land))))];

    restData.fill(0);
    crustData.fill(0);
    for (let slot = 0; slot < slotCount; slot++) {
      const i = (slot % width) - n;
      const j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, cell);
      if (cell[0] !== i || cell[1] !== j) continue;
      hexCenter(i, j, level, center);
      // Nearest plate, measured from a noise-bent position so borders wander.
      const bx = center[0] + noise(center[0] + 31, center[1], center[2], 2.5, 3) * 0.35;
      const by = center[1] + noise(center[0], center[1] + 31, center[2], 2.5, 3) * 0.35;
      const bz = center[2] + noise(center[0], center[1], center[2] + 31, 2.5, 3) * 0.35;
      let best = 0;
      let bestDot = -Infinity;
      for (let p = 0; p < count; p++) {
        const a = plates[p].anchor;
        const d = a[0] * bx + a[1] * by + a[2] * bz;
        if (d > bestDot) {
          bestDot = d;
          best = p;
        }
      }
      const land = heights[slot] > shore;
      const detail = noise(center[0], center[1], center[2], 6, 3);
      restData.set([center[0], center[1], center[2], best + 1], slot * 4);
      crustData.set(
        land
          ? [0.12 + detail * 0.02, 1, 0, 500]
          : [RIDGE_HEIGHT - 0.5, 0, 0, 80 + (detail + 0.5) * 80],
        slot * 4,
      );
    }
    // Hotspots: all twelve are placed; `params.hotspots` says how many are lit.
    for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
      hotspotData.set([...randomDirection(random), h < params.hotspots ? 1 : 0], h * 4);
    }
    hotspotAttribute.needsUpdate = true;
    counterData.fill(0);
    lastCounters.fill(0);
    time = 0;
    steps = 0;
    stepsAtLastRead = 0;
    landShare = options.land;
    nextSplit = 60 + random() * 80;
    nextTurn = 30 + random() * 40;
    restAttributes[0].needsUpdate = true;
    crustAttributes[0].needsUpdate = true;
    tagData.fill(0);
    tagAttributes[0].needsUpdate = true;
    counterAttribute.needsUpdate = true;
    uploadPlates();
  };

  return {
    level,
    bytes: slotCount * 16 * 6,
    colorNode,
    setView(name) {
      view.value = PLATE_SIM_VIEWS.indexOf(name);
    },
    setJitter(on) {
      jitter.value = on ? 1 : 0;
    },
    setParams(next) {
      Object.assign(params, next);
      mountainRate.value = params.mountainRate;
      arcRate.value = params.arcRate;
      erosionRate.value = params.erosionRate;
      hotspotRate.value = params.hotspotRate;
      shelfDrop.value = shelfStep(params.shelfWidthKm);
      landCarry.value = Math.exp(-cellKm / Math.max(params.crumpleDepthKm, 1));
      for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++)
        hotspotData[h * 4 + 3] = h < params.hotspots ? 1 : 0;
      hotspotAttribute.needsUpdate = true;
    },
    reset,
    advance(renderer, span) {
      let left = Math.min(span, maxStepYears * 12);
      while (left > 1e-9) {
        const dt = Math.min(left, maxStepYears);
        left -= dt;
        turnPlates(dt);
        uploadPlates();
        years.value = dt;
        renderer.compute(movePass as never);
        renderer.compute(agePass as never);
        time += dt;
        steps++;
      }
    },
    async reorganise(renderer) {
      const stepped = steps - stepsAtLastRead;
      if (stepped <= 0) return;
      const totals = new Uint32Array(await renderer.getArrayBufferAsync(counterAttribute));
      stepsAtLastRead = steps;
      let landCells = 0;
      let largest = -1;
      let largestArea = 0;
      const crashing: { plate: Plate; area: number }[] = [];
      for (let p = 0; p < plates.length; p++) {
        // Totals wrap at 2^32; the difference since last time survives that.
        const since = (k: number) => {
          const now = totals[p * 3 + k];
          const delta = (now - lastCounters[p * 3 + k] + 4294967296) % 4294967296;
          lastCounters[p * 3 + k] = now;
          return delta / stepped;
        };
        const crashes = since(0);
        const area = since(1);
        landCells += since(2);
        const plate = plates[p];
        if (!plate.active) continue;
        if (area < 1) {
          // Swallowed whole.
          plate.active = false;
          continue;
        }
        if (area > largestArea) {
          largestArea = area;
          largest = p;
        }
        if (crashes / Math.sqrt(area) > 0.05) crashing.push({ plate, area });
      }
      // Continents that have run into each other weld: from now on the plates
      // involved move as one, at the pace of the largest. A later rift can
      // part them again.
      if (crashing.length > 1) {
        crashing.sort((a, b) => b.area - a.area);
        for (const { plate } of crashing.slice(1)) {
          plate.spin = [...crashing[0].plate.spin];
          plate.cruise = crashing[0].plate.cruise;
        }
      } else if (crashing.length === 1) {
        // Its partner was too big to notice: just ease off.
        const plate = crashing[0].plate;
        plate.spin = [plate.spin[0] * 0.5, plate.spin[1] * 0.5, plate.spin[2] * 0.5];
        if (Math.hypot(...plate.spin) < plate.cruise * 0.2) Object.assign(plate, newSpin());
      }
      // Every so often a plate changes heading, as slabs pull and mantle shifts.
      if (time >= nextTurn) {
        nextTurn = time + 25 + random() * 50;
        const moving = plates.filter((plate) => plate.active);
        if (moving.length > 0)
          Object.assign(moving[Math.floor(random() * moving.length)], newSpin());
      }
      landShare = landCells / cellCount;

      // Now and then the largest plate rifts in two.
      if (time >= nextSplit && largest >= 0 && largestArea > cellCount * 0.1) {
        nextSplit = time + 50 + random() * 90;
        let free = plates.findIndex((plate) => !plate.active);
        if (free < 0 && plates.length < PLATE_SIM_MAX_PLATES) free = plates.length;
        if (free >= 0) {
          const parent = plates[largest];
          // A plane through the plate's anchor, facing a random way.
          const side = randomDirection(random);
          const a = parent.anchor;
          const d = side[0] * a[0] + side[1] * a[1] + side[2] * a[2];
          const normal: [number, number, number] = [
            side[0] - a[0] * d,
            side[1] - a[1] * d,
            side[2] - a[2] * d,
          ];
          const size = Math.hypot(...normal) || 1;
          normal[0] /= size;
          normal[1] /= size;
          normal[2] /= size;
          const shifted = (sign: number): [number, number, number] => {
            const v = [
              a[0] + normal[0] * sign * 0.3,
              a[1] + normal[1] * sign * 0.3,
              a[2] + normal[2] * sign * 0.3,
            ];
            const l = Math.hypot(v[0], v[1], v[2]);
            return [v[0] / l, v[1] / l, v[2] / l];
          };
          // The new plate starts exactly where its parent is, so its crust
          // keeps the rest positions it already has.
          plates[free] = {
            active: true,
            rotation: [...parent.rotation],
            anchor: shifted(1),
            ...newSpin(),
          };
          parent.anchor = shifted(-1);
          Object.assign(parent, newSpin());
          lastCounters.set(
            [totals[free * 3], totals[free * 3 + 1], totals[free * 3 + 2]],
            free * 3,
          );
          splitFrom.value = largest + 1;
          splitTo.value = free + 1;
          splitNormal.value.set(normal[0], normal[1], normal[2]);
          splitOffset.value = 0;
          uploadPlates();
          renderer.compute(splitPass as never);
        }
      }
    },
    status: () => ({
      time,
      plates: plates.filter((plate) => plate.active).length,
      steps,
      land: landShare,
    }),
    dispose() {
      for (const pass of [movePass, agePass, splitPass]) pass.dispose();
    },
  };
}
