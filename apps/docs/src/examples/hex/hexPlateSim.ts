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

/** Elevation of brand-new sea floor at a ridge (sea level is 0). */
const RIDGE_HEIGHT = -0.3;
/** Time for new crust to lose about two thirds of its glow, in million years. */
const HEAT_FADE_YEARS = 12;

export const PLATE_SIM_VIEWS = ["crust", "terrain", "plates", "age", "elevation"] as const;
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
  const plateInfo = storage(plateAttribute, "vec4", PLATE_SIM_MAX_PLATES * 2).toReadOnly();
  const counters = storage(counterAttribute, "uint", PLATE_SIM_MAX_PLATES * 3).toAtomic();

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
    const seen: { at: Node; plate: Node }[] = [];
    const consider = (theirSlot: Node) => {
      const rest = restRead[0].element(theirSlot).toVar();
      const seenAt = vec3(0).toVar();
      const seenPlate = float(0).toVar();
      seen.push({ at: seenAt, plate: seenPlate });
      If(rest.w.greaterThan(0.5), () => {
        const crust = crustRead[0].element(theirSlot).toVar();
        const at = turn(plateInfo.element(plateRow(rest.w)), rest.xyz).toVar();
        seenAt.assign(at);
        seenPlate.assign(rest.w);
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
          const lift = select(crust.y.greaterThan(0.5), float(8192), float(0)).add(rank).toVar();
          const take = () => {
            found.assign(1);
            bestRest.assign(rest);
            bestCrust.assign(crust);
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
        const push = clamp(closing.div(PLATE_SIM_MAX_RATE), 0, 1.5).mul(years).toVar();
        const upperLand = bestCrust.y.greaterThan(0.5);
        const lowerLand = underCrust.y.greaterThan(0.5);
        // Continent into continent: the crust has nowhere to go but up.
        // Sea floor under a continent: a volcanic range along the edge.
        // Sea floor under sea floor: an island arc, which in time is new land.
        const rise = select(lowerLand, float(0.07), select(upperLand, float(0.03), float(0.02)));
        bestCrust.x.addAssign(push.mul(rise));
        bestCrust.z.assign(min(bestCrust.z.add(push.mul(0.05)), 0.6));
        If(lowerLand.and(upperLand).and(push.greaterThan(0)), () => {
          atomicAdd(counters.element(uint(bestRest.w.sub(1)).mul(uint(3))), uint(1));
          atomicAdd(counters.element(uint(underPlate.sub(1)).mul(uint(3))), uint(1));
        });
      });
      restWrite[1].element(slot).assign(bestRest);
      crustWrite[1].element(slot).assign(bestCrust);
    })
      .ElseIf(strangers.lessThan(0.5).and(nearestGap.lessThan(1e8)), () => {
        // A pinhole inside one plate, from rounding: patch it with the crust
        // next to it. Nothing has parted here.
        restWrite[1].element(slot).assign(freshRest);
        crustWrite[1].element(slot).assign(nearestCrust);
      })
      .Else(() => {
        // The plates have parted: new sea floor, hot and high.
        restWrite[1].element(slot).assign(freshRest);
        crustWrite[1].element(slot).assign(vec4(RIDGE_HEIGHT, 0, 1, 0));
      });
  }).setName(`plateSimMove${level}`);

  // --- Step 2: let the crust age ------------------------------------------------

  const agePass = forEachCell((slot, cell) => {
    const rest = restRead[1].element(slot).toVar();
    const crust = crustRead[1].element(slot).toVar();
    const elevation = crust.x.toVar();
    const land = crust.y.toVar();
    const age = crust.w.add(years).toVar();
    // Heat fades over some tens of millions of years.
    const heat = crust.z.mul(exp(years.div(-HEAT_FADE_YEARS))).toVar();

    const around = float(0).toVar();
    const count = float(0).toVar();
    for (let k = 0; k < 6; k++) {
      const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
      If(neighbour.z.equal(1), () => {
        const theirs = crustRead[1].element(slotOfCell(neighbour));
        If(theirs.y.greaterThan(0.5), () => {
          around.addAssign(theirs.x);
          count.addAssign(1);
        });
      });
    }

    If(land.greaterThan(0.5), () => {
      // Mountains slump into the land beside them and wear down.
      If(count.greaterThan(0), () => {
        elevation.addAssign(
          around
            .div(count)
            .sub(elevation)
            .mul(min(years.mul(0.006), 0.5)),
        );
      });
      elevation.subAssign(max(elevation.sub(0.1), 0).mul(min(years.mul(0.004), 0.5)));
    }).Else(() => {
      // Sea floor cools, shrinks and sinks as it ages.
      const settled = float(RIDGE_HEIGHT).sub(float(0.55).mul(float(1).sub(exp(age.div(-70)))));
      elevation.addAssign(settled.sub(elevation).mul(min(years.mul(0.06), 1)));
      // An arc that has built up above the waves is continent from now on.
      If(elevation.greaterThan(0.02), () => {
        land.assign(1);
      });
    });

    restWrite[0].element(slot).assign(rest);
    crustWrite[0].element(slot).assign(vec4(elevation, land, heat, age));
    const row = uint(rest.w.sub(1)).mul(uint(3));
    atomicAdd(counters.element(row.add(uint(1))), uint(1));
    If(land.greaterThan(0.5), () => {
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
    const total = float(1e-20).toVar();
    const blended = vec4(0).toVar();
    for (const candidate of cells) {
      If(candidate.weight.greaterThan(nearestWeight), () => {
        nearestWeight.assign(candidate.weight);
        nearestSlot.assign(candidate.slot);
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

    const snowLine = float(0.55).sub(direction.z.mul(direction.z).mul(0.5));
    const green = mix(rgb(0x4f8a45), rgb(0xb9a56b), smoothstep(0.1, 0.4, elevation));
    const ground = mix(
      mix(green, rgb(0x7b7268), smoothstep(0.3, 0.55, elevation)),
      rgb(0xf2f5f8),
      smoothstep(-0.05, 0.05, elevation.sub(snowLine)),
    );
    const sea = mix(rgb(0x3f8fc9), rgb(0x0a2452), smoothstep(0.2, 0.85, elevation.negate()));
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

    const heights = select(
      land,
      mix(rgb(0x2f6b3a), rgb(0xf4efe6), clamp(elevation.mul(1.3), 0, 1)),
      mix(rgb(0x4f93d6), rgb(0x06163a), clamp(elevation.negate().mul(1.2), 0, 1)),
    );

    const color = bare.toVar();
    color.assign(select(view.equal(1), terrain, color));
    color.assign(select(view.equal(2), plates, color));
    color.assign(select(view.equal(3), ages, color));
    color.assign(select(view.equal(4), heights, color));
    const light = normalize(vec3(0.5, -0.6, 0.65));
    return color.mul(max(direction.dot(light), float(0)).mul(0.4).add(0.65));
  })();

  // --- The plates themselves, on the CPU ------------------------------------------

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
    // Continents: the highest part of a noise field, however much is asked for.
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
          ? [0.12 + Math.min(0.25, (heights[slot] - shore) * 1.2) + detail * 0.04, 1, 0, 500]
          : [RIDGE_HEIGHT - 0.5, 0, 0, 80 + (detail + 0.5) * 80],
        slot * 4,
      );
    }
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
    counterAttribute.needsUpdate = true;
    uploadPlates();
  };

  return {
    level,
    bytes: slotCount * 16 * 4,
    colorNode,
    setView(name) {
      view.value = PLATE_SIM_VIEWS.indexOf(name);
    },
    setJitter(on) {
      jitter.value = on ? 1 : 0;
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
        if (crashes / Math.sqrt(area) > 0.02) crashing.push({ plate, area });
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
