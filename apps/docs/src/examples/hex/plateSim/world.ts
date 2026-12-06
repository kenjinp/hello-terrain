import { hexCellCount } from "@hello-terrain/hex";
import { hexCellsEqual } from "@hello-terrain/hex/tsl";
import { Fn, If, instanceIndex, int, ivec2, storage, uint, uniform } from "three/tsl";
import { StorageBufferAttribute, Vector3 } from "three/webgpu";
import type { Node } from "three/webgpu";
import { createHexJitter } from "../hexJitter";
import { PLATE_CONTACT_WORDS } from "./behaviours/plateContact";
import {
  PLANET_RADIUS_KM,
  COLLAPSE_SPREAD,
  COUNTERS_PER_PLATE,
  COUNTER_CONTACTS,
  CREEP_SPREAD,
  EROSION_SPREAD,
  SEDIMENT_SPREAD,
  PLATE_SIM_MAX_HOTSPOTS,
  PLATE_SIM_MAX_PLATES,
  PLATE_SIM_MAX_RATE,
  MANTLE_DENSITY_ANOMALY_KG_M3,
} from "./constants";
import { createPlateGeometry } from "./geometry";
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
 * - `crust`: (continental crust, squeeze, packed origin + heat, age)
 * - `tag`:   (cause of the squeeze, direction it came from, volcanic rock)
 *
 * See `crust.ts` for what these mean and how height follows from them.
 */
/** Rates of sideways spreading, in square km per million years. */
export type Spreads = { erosion: number; sediment: number; collapse: number; creep: number };
export const DEFAULT_SPREADS: Spreads = {
  erosion: EROSION_SPREAD,
  sediment: SEDIMENT_SPREAD,
  collapse: COLLAPSE_SPREAD,
  creep: CREEP_SPREAD,
};

export function createWorld(
  level: number,
  spreads: Partial<Spreads> = {},
  trackInitialVolcanic = false,
  gpuTime = false,
  membraneMotion = false,
) {
  const geometry = createPlateGeometry(level);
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
      cpuCurrent: true,
      attributes,
      read: attributes.map((a) => storage(a, "vec4", slotCount).toReadOnly()),
      write: attributes.map((a) => storage(a, "vec4", slotCount)),
    };
  };
  const rest = pair();
  const crust = pair();
  const tag = pair();

  // Per plate: rotation quaternion, angular velocity, then the load it puts
  // on its collisions (see `systems/plateReactions.ts`).
  // Plate motion and plume sources share one small buffer. Their own update
  // systems write it; aging reads it (or also writes optional provenance).
  // Aging
  // needs both, beside six state buffers and the census; separate source
  // buffers would exceed WebGPU's portable eight-storage-binding limit.
  const hotspotEnd = PLATE_SIM_MAX_PLATES * 12 + PLATE_SIM_MAX_HOTSPOTS * 4;
  const clockOffset = hotspotEnd;
  // Optional membrane motion shares the source binding used by movement.
  // Per plate: five deformation amplitudes (two vec4 rows), then three rows
  // giving the material-coordinate increment in the new rigid plate frame. Existing
  // worlds allocate none; this is an internal composition option.
  const motionOffset = clockOffset + 16;
  const motionFloats = membraneMotion ? PLATE_SIM_MAX_PLATES * 20 : 0;
  const sourceFloats = motionOffset + motionFloats;
  // Optional passive provenance shares this binding, with disjoint input and
  // output ranges for the two states. Default simulations allocate none.
  const sourceData = new Float32Array(sourceFloats + (trackInitialVolcanic ? slotCount * 8 : 0));
  const plateData = sourceData.subarray(0, PLATE_SIM_MAX_PLATES * 12);
  const plateAttribute = new StorageBufferAttribute(sourceData, 4);
  // Equivalent basal flow is separate from evolving spin. The GPU mantle
  // projection owns it when enabled; scenarios may prescribe it otherwise.
  const flowData = new Float32Array(PLATE_SIM_MAX_PLATES * 4);
  const flowAttribute = new StorageBufferAttribute(flowData, 4);
  const flowStorage = storage(flowAttribute, "vec4", PLATE_SIM_MAX_PLATES);
  const sourceStorage = storage(plateAttribute, "vec4", sourceData.length / 4);
  // A pass that writes poses and reads the shared clock must use one storage
  // view. Binding this same buffer as both read-only and writable in that pass
  // is an invalid WebGPU synchronization scope.
  const plateInfo =
    trackInitialVolcanic || gpuTime || membraneMotion
      ? sourceStorage
      : storage(plateAttribute, "vec4", sourceData.length / 4).toReadOnly();
  const provenance = trackInitialVolcanic
    ? {
        data: sourceData.subarray(sourceFloats, sourceFloats + slotCount * 4),
        cpuCurrent: true,
        attribute: plateAttribute,
        offset: sourceFloats,
        bytes: slotCount * 32,
        element: (state: 0 | 1, slot: Node) =>
          sourceStorage.element(slot.add(uint(sourceFloats / 4 + state * slotCount))),
      }
    : undefined;
  // Running totals per plate: see `COUNTERS_PER_PLATE`.
  const contactWords = gpuTime
    ? ((PLATE_SIM_MAX_PLATES * (PLATE_SIM_MAX_PLATES - 1)) / 2) * PLATE_CONTACT_WORDS
    : 0;
  const counterData = new Uint32Array(COUNTER_CONTACTS + contactWords);
  const counterAttribute = new StorageBufferAttribute(counterData, 1);
  const counters = storage(counterAttribute, "uint", counterData.length).toAtomic();
  // Fixed points in space where the mantle wells up: (direction, strength).
  const hotspotData = sourceData.subarray(PLATE_SIM_MAX_PLATES * 12, hotspotEnd);
  const hotspots = {
    element: (index: Node) => plateInfo.element(index.add(uint(PLATE_SIM_MAX_PLATES * 3))),
  };

  // Depth gained per cell going out across the shelf: from the shelf top down
  // to the deep sea floor over the shelf's width.
  const shelfStep = (widthKm: number) => (widthKm <= 0 ? 10 : (0.56 * cellKm) / widthKm);
  // Share of the squeeze that survives crossing one cell of continent.
  const landCarryFor = (depthKm: number) => Math.exp(-cellKm / Math.max(depthKm, 1));

  const cellOfSlot = (slot: Node) =>
    ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
  const plateRow = (plate: Node) => uint(plate.sub(1)).mul(uint(3));
  const clock = {
    data: sourceData.subarray(clockOffset, clockOffset + 16),
    attribute: plateAttribute,
    offset: clockOffset,
    element: (row: Node) => sourceStorage.element(row.add(uint(clockOffset / 4))),
    readElement: (row: Node) => plateInfo.element(row.add(uint(clockOffset / 4))),
  };
  const years = uniform(0),
    exchangeYears = uniform(0),
    time = uniform(0);

  return {
    geometry,
    gpuTime,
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

    provenance,
    membraneMotion: membraneMotion
      ? {
          data: sourceData.subarray(motionOffset, motionOffset + motionFloats),
          attribute: plateAttribute,
          bytes: motionFloats * 4,
          element: (plate: Node, row: number) =>
            sourceStorage.element(plate.mul(5).add(motionOffset / 4 + row)),
        }
      : undefined,
    clock,
    /** Physical intervals can share the source binding with poses/provenance. */
    years: gpuTime ? clock.readElement(uint(1)).x : years,
    exchangeYears: gpuTime ? clock.readElement(uint(1)).y : exchangeYears,
    time: gpuTime ? clock.readElement(uint(0)).x.add(clock.readElement(uint(0)).y) : time,
    rest,
    crust,
    tag,
    plates: {
      cpuCurrent: true,
      data: plateData,
      attribute: plateAttribute,
      /** Mutable pose/velocity/load records. Never upload stale CPU poses. */
      element: (row: Node) => sourceStorage.element(row),
    },
    plateFlow: {
      data: flowData,
      attribute: flowAttribute,
      element: (plate: Node) => flowStorage.element(plate),
    },
    counters: { data: counterData, attribute: counterAttribute, node: counters },
    hotspots: {
      data: hotspotData,
      attribute: plateAttribute,
      node: hotspots,
      element: (index: Node) => sourceStorage.element(index.add(uint(PLATE_SIM_MAX_PLATES * 3))),
    },

    uniforms: {
      forcesEnabled: uniform(false),
      mantleEnabled: uniform(false),
      mantleDensityDiagonal: uniform(
        new Vector3(-MANTLE_DENSITY_ANOMALY_KG_M3, 0, MANTLE_DENSITY_ANOMALY_KG_M3),
      ),
      mantleDensityOffDiagonal: uniform(new Vector3(0, 0, 0)),
      slabPull: uniform(DEFAULT_PARAMS.slabPull),
      collisionGrip: uniform(DEFAULT_PARAMS.collisionGrip),
      /** Length of the step being taken, in million years. */
      years,
      /** Prescribed interval start for standalone fixtures using host timing. */
      time,
      hotspotCount: uniform(DEFAULT_PARAMS.hotspots, "uint"),
      /** Duration of one exchange substep, independent of physical aging. */
      exchangeYears,
      mountainRate: uniform(DEFAULT_PARAMS.mountainRate),
      arcRate: uniform(DEFAULT_PARAMS.arcRate),
      erosionRate: uniform(DEFAULT_PARAMS.erosionRate),
      hotspotRate: uniform(DEFAULT_PARAMS.hotspotRate),
      shelfDrop: uniform(shelfStep(DEFAULT_PARAMS.shelfWidthKm)),
      landCarry: uniform(landCarryFor(DEFAULT_PARAMS.crumpleDepthKm)),
      view: uniform(0, "int"),
      jitter: uniform(1),
      /** Slot of the tile under the pointer, or -1. */
      hoverSlot: uniform(-1, "int"),
      /** Continental crust handed back to each cell of a join each step (see `plates/ledger.ts`). */
      repay: uniform(0),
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
    /** The load a plate puts on its collisions, as a turning force per length of contact. */
    plateLoad: (plate: Node) => plateInfo.element(plateRow(plate).add(uint(2))).xyz,
    /** Where a plate's running totals start in the counters. */
    counterRow: (plate: Node) => uint(plate.sub(1)).mul(uint(COUNTERS_PER_PLATE)),

    /** A compute pass that runs `body` once for every real cell of the grid. */
    forEachCell: (body: (slot: Node, cell: Node) => void) =>
      Fn(() => {
        const slot = uint(instanceIndex).toVar();
        const cell = cellOfSlot(slot).toVar();
        If(hexCellsEqual(geometry.canonical(cell), cell), () => {
          body(slot, cell);
        });
      })().compute(slotCount),

    /** Run `visit` for each of a cell's neighbours (six, or four beside a square cell). */
    forEachNeighbour: (cell: Node, visit: (slot: Node) => void) => {
      for (let k = 0; k < 6; k++) {
        const neighbour = geometry.neighbor(cell, int(k)).toVar();
        If(neighbour.z.equal(1), () => {
          visit(slotOfCell(neighbour));
        });
      }
    },
  };
}

export type World = ReturnType<typeof createWorld>;
