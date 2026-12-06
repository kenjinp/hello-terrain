import { hexCellCount } from "@hello-terrain/hex";
import { hexCanonical, hexCellsEqual, hexNeighbor } from "@hello-terrain/hex/tsl";
import { Fn, If, instanceIndex, int, ivec2, storage, uint, uniform, uniformArray } from "three/tsl";
import { StorageBufferAttribute, Vector3 } from "three/webgpu";
import type { Node } from "three/webgpu";
import { createHexJitter } from "../hexJitter";
import {
  PLANET_RADIUS_KM,
  COLLAPSE_SPREAD,
  COUNTERS_PER_PLATE,
  CREEP_SPREAD,
  SEDIMENT_SPREAD,
  PLATE_SIM_MAX_HOTSPOTS,
  PLATE_SIM_MAX_PLATES,
  PLATE_SIM_MAX_RATE,
} from "./constants";
import { DEFAULT_PARAMS } from "./types";

/**
 * Everything the simulation's parts share: the grid, the buffers that hold
 * the state, the shader's view of those buffers, and the numbers that can be
 * changed while it runs. The systems and behaviours are functions of this.
 *
 * State per cell, held twice because a step reads one copy and writes the
 * other (`[0]` is the settled state, `[1]` the state between the two passes):
 *
 * - `rest`:  (rest position on the plate, sediment, plate number + 1)
 * - `crust`: (continental crust, squeeze, heat, age)
 * - `tag`:   (cause of the squeeze, direction it came from, volcanic rock)
 *
 * See `crust.ts` for what these mean and how height follows from them.
 */
/** Rates of sideways spreading, in square km per million years. */
export type Spreads = { sediment: number; collapse: number; creep: number };
export const DEFAULT_SPREADS: Spreads = {
  sediment: SEDIMENT_SPREAD,
  collapse: COLLAPSE_SPREAD,
  creep: CREEP_SPREAD,
};

export function createWorld(level: number, spreads: Partial<Spreads> = {}) {
  const n = 2 ** level;
  const width = 2 * n + 1;
  const slotCount = width * width;
  const cellCount = hexCellCount(level);
  const jitterNodes = createHexJitter(level);
  const { cellAngle, slotOfCell } = jitterNodes;
  const cellKm = cellAngle * PLANET_RADIUS_KM;

  const pair = () => {
    const data = new Float32Array(slotCount * 4);
    const attributes = [
      new StorageBufferAttribute(data, 4),
      new StorageBufferAttribute(new Float32Array(slotCount * 4), 4),
    ];
    return {
      /** CPU copy of `[0]`, written by `reset`. */
      data,
      attributes,
      read: attributes.map((a) => storage(a, "vec4", slotCount).toReadOnly()),
      write: attributes.map((a) => storage(a, "vec4", slotCount)),
    };
  };
  const rest = pair();
  const crust = pair();
  const tag = pair();

  // Per plate: rotation quaternion, angular velocity, then the load it puts
  // on its collisions (see `plates/forces.ts`).
  const plateData = new Float32Array(PLATE_SIM_MAX_PLATES * 12);
  const plateAttribute = new StorageBufferAttribute(plateData, 4);
  const plateInfo = storage(plateAttribute, "vec4", PLATE_SIM_MAX_PLATES * 3).toReadOnly();
  // Running totals per plate: see `COUNTERS_PER_PLATE`.
  const counterData = new Uint32Array(PLATE_SIM_MAX_PLATES * COUNTERS_PER_PLATE);
  const counterAttribute = new StorageBufferAttribute(counterData, 1);
  // Which plate each cell's parcel is to be handed to, when pieces come adrift (`plates/pieces.ts`).
  const captureData = new Float32Array(slotCount);
  const captureAttribute = new StorageBufferAttribute(captureData, 1);
  const captureNode = storage(captureAttribute, "float", slotCount).toReadOnly();
  const repayByPlate = uniformArray(
    Array.from({ length: PLATE_SIM_MAX_PLATES }, () => 0),
    "float",
  );
  const counters = storage(
    counterAttribute,
    "uint",
    PLATE_SIM_MAX_PLATES * COUNTERS_PER_PLATE,
  ).toAtomic();
  // Fixed points in space where the mantle wells up: (direction, strength).
  const hotspotData = new Float32Array(PLATE_SIM_MAX_HOTSPOTS * 4);
  const hotspotAttribute = new StorageBufferAttribute(hotspotData, 4);
  const hotspots = storage(hotspotAttribute, "vec4", PLATE_SIM_MAX_HOTSPOTS).toReadOnly();

  // Depth gained per cell going out across the shelf: from the shelf top down
  // to the deep sea floor over the shelf's width.
  const shelfStep = (widthKm: number) => (widthKm <= 0 ? 10 : (0.56 * cellKm) / widthKm);
  // Share of the squeeze that survives crossing one cell of continent.
  const landCarryFor = (depthKm: number) => Math.exp(-cellKm / Math.max(depthKm, 1));

  const cellOfSlot = (slot: Node) =>
    ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
  const plateRow = (plate: Node) => uint(plate.sub(1)).mul(uint(3));

  return {
    level,
    n,
    width,
    slotCount,
    cellCount,
    cellAngle,
    cellKm,
    jitterNodes,
    slotOfCell,
    // A parcel can stand in for a cell centre up to this far away. Generous on
    // purpose: too small and rounding would open pinholes inside a plate.
    reach: cellAngle,
    // A step never moves crust further than this, so that the parcel a cell
    // needs is always in the cell itself or one of its six neighbours.
    maxStepYears: (0.3 * cellAngle) / PLATE_SIM_MAX_RATE,
    // A plume's footprint: about 150 km across, or one cell if cells are larger.
    hotspotReach: Math.cos(Math.max(cellAngle * 0.75, 110 / PLANET_RADIUS_KM)),
    // Crustal grain about 500 km across, whatever the level.
    grainFrequency: PLANET_RADIUS_KM / 500,
    // Ridges about 350 km apart, or four cells if cells are too coarse for that.
    foldFrequency: PLANET_RADIUS_KM / Math.max(350, 4 * cellKm),
    // Share of the squeeze that survives crossing one cell of sea floor.
    seaCarry: Math.exp(-cellKm / 250),
    /**
     * Turns a rate of spreading in square km per million years into the
     * share of the difference between two neighbouring cells that passes
     * between them in a million years. On this grid a quantity that spreads
     * at D changes by (2/3) D / width^2 times the sum of its differences
     * from its six neighbours, so the same D spreads at the same speed in
     * km whatever the level.
     */
    sharePerSpread: 2 / 3 / (cellKm * cellKm),
    /** How fast erosion, sediment, collapse and creep spread (see `constants.ts`). */
    spreads: { ...DEFAULT_SPREADS, ...spreads },
    shelfStep,
    landCarryFor,

    rest,
    crust,
    tag,
    plates: { data: plateData, attribute: plateAttribute },
    capture: {
      data: captureData,
      attribute: captureAttribute,
      node: captureNode,
      neighbours: null as Int32Array | null,
    },
    counters: { data: counterData, attribute: counterAttribute, node: counters },
    hotspots: { data: hotspotData, attribute: hotspotAttribute, node: hotspots },

    uniforms: {
      /** Length of the step being taken, in million years. */
      years: uniform(0),
      mountainRate: uniform(DEFAULT_PARAMS.mountainRate),
      arcRate: uniform(DEFAULT_PARAMS.arcRate),
      erosionRate: uniform(DEFAULT_PARAMS.erosionRate),
      hotspotRate: uniform(DEFAULT_PARAMS.hotspotRate),
      /** Sediment laid each step on a cell of coast with room for it (`plates/rivers.ts`). */
      riverDrop: uniform(0),
      /** New crust given each step to a cell of volcanic arc (`plates/arcs.ts`). */
      arcDrop: uniform(0),
      shelfDrop: uniform(shelfStep(DEFAULT_PARAMS.shelfWidthKm)),
      landCarry: uniform(landCarryFor(DEFAULT_PARAMS.crumpleDepthKm)),
      view: uniform(0, "int"),
      jitter: uniform(1),
      /** Slot of the tile under the pointer, or -1. */
      hoverSlot: uniform(-1, "int"),
      /** Continental crust handed back to each cell of a join each step (see `plates/ledger.ts`). */
      splitFrom: uniform(0),
      splitTo: uniform(0),
      splitNormal: uniform(new Vector3(0, 0, 1)),
      /** The square window of `views/colorNode.ts`: its middle, its right and up, and the tangent of half its width. */
      windowCenter: uniform(new Vector3(0, -1, 0)),
      windowRight: uniform(new Vector3(1, 0, 0)),
      windowUp: uniform(new Vector3(0, 0, 1)),
      windowTan: uniform(0.3),
      splitOffset: uniform(0),
    },

    /** A plate's rotation quaternion, by plate number + 1. */
    plateRotation: (plate: Node) => plateInfo.element(plateRow(plate)),
    /** A plate's angular velocity, by plate number + 1. */
    plateSpin: (plate: Node) => plateInfo.element(plateRow(plate).add(uint(1))).xyz,
    /** Higher rides over lower where two sea floors meet (`plates/buoyancy.ts`). */
    plateRank: (plate: Node) => plateInfo.element(plateRow(plate).add(uint(1))).w,
    /** The load a plate puts on its collisions, as a turning force per length of contact. */
    plateLoad: (plate: Node) => plateInfo.element(plateRow(plate).add(uint(2))).xyz,
    /**
     * Crust handed back each step to a unit of each plate's collision belt
     * (`plates/ledger.ts`). A uniform, not part of the plates' buffer: the
     * ageing pass reads it and has no storage buffer to spare.
     */
    repayByPlate,
    plateRepay: (plate: Node) => repayByPlate.element(int(plate).sub(1)),
    /** Where a plate's running totals start in the counters. */
    counterRow: (plate: Node) => uint(plate.sub(1)).mul(uint(COUNTERS_PER_PLATE)),

    /** A compute pass that runs `body` once for every real cell of the grid. */
    forEachCell: (body: (slot: Node, cell: Node) => void) =>
      Fn(() => {
        const slot = uint(instanceIndex).toVar();
        const cell = cellOfSlot(slot).toVar();
        If(hexCellsEqual(hexCanonical(cell, int(level)), cell), () => {
          body(slot, cell);
        });
      })().compute(slotCount),

    /** Run `visit` for each of a cell's neighbours (six, or four beside a square cell). */
    forEachNeighbour: (cell: Node, visit: (slot: Node) => void) => {
      for (let k = 0; k < 6; k++) {
        const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
        If(neighbour.z.equal(1), () => {
          visit(slotOfCell(neighbour));
        });
      }
    },
  };
}

export type World = ReturnType<typeof createWorld>;
