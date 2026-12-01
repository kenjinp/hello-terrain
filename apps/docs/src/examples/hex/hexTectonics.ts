import { hexCellCount, hexLocate } from "@hello-terrain/hex";
import {
  hexCanonical,
  hexCellsEqual,
  hexCenter,
  hexHash,
  hexBorderUV,
  hexLocateUV,
  hexNeighbor,
  octDecode,
  octEncode,
} from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  abs,
  acos,
  atomicAdd,
  atomicLoad,
  atomicMax,
  atomicStore,
  clamp,
  cross,
  dot,
  exp,
  float,
  floor,
  fwidth,
  instanceIndex,
  int,
  ivec2,
  length,
  max,
  min,
  mix,
  mx_fractal_noise_float,
  normalize,
  positionLocal,
  select,
  sign,
  sin,
  smoothstep,
  storage,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute } from "three/webgpu";
import type { Node, WebGPURenderer } from "three/webgpu";

/**
 * A tectonic planet generated on the hex grid, entirely in compute shaders.
 *
 * It follows the stages of Andy Gainey's "Procedural Planet Generation"
 * (Experilous, 2014), with the grid from `@hello-terrain/hex` standing in for
 * his subdivided icosahedron:
 *
 * 1. plates: a randomised multi-seed flood fill;
 * 2. boundary stress: pressure and shear from the plates' relative motion;
 * 3. distance to the nearest boundary: a second flood fill, seeded by the GPU;
 * 4. elevation: a profile from the boundary to the middle of each plate;
 * 5. air currents: a set of whorls;
 * 6. heat and moisture carried along the air currents, pass after pass;
 * 7. biomes from elevation, temperature and moisture, in the fragment shader.
 *
 * No stage uses a neighbour table: every neighbour is found by `hexNeighbor`.
 */

/** Finest level supported: a cell's slot has to fit in 21 bits (stage 3). */
export const TECTONICS_MAX_LEVEL = 9;
export const TECTONICS_MAX_PLATES = 64;

/** Plate fill word: `(step + 1) << 8 | (plate + 1)`. */
const PLATE_BITS = 8;
/** Boundary fill word: `distance << 21 | (boundary cell slot + 1)`. */
const NEAR_BITS = 21;
const NEAR_MAX_STEPS = 2046;
/** Steps queued between two checks for the end of a fill. */
const FILL_BATCH = 32;

const WHORL_COUNT = 18;
/** Jitter of a cell centre, in cells: the playground's ±20%. */
const JITTER_RANGE = 0.4;
/** How quickly a cell's weight falls off with distance when blending. */
const BLEND_SHARPNESS = 4;

/** Plates turn by up to this angle (per unit of time; only ratios matter). */
const MAX_RATE = Math.PI / 30;

export const TECTONICS_VIEWS = [
  "biomes",
  "plates",
  "stress",
  "elevation",
  "air",
  "temperature",
  "moisture",
] as const;
export type TectonicsView = (typeof TECTONICS_VIEWS)[number];

export type TectonicsOptions = {
  /** Number of plates, 2 to 64. */
  plates: number;
  /** Share of plates that are oceanic, 0 to 1. */
  oceanic: number;
  /** 0 = plates grow evenly (straight borders), 1 = very ragged borders. */
  roughness: number;
  /** Amount of noise added to the elevation, 0 to 1. */
  detail: number;
  /** Passes of heat and moisture transport. */
  climatePasses: number;
  seed: number;
};

export type TectonicsStage = { name: string; ms: number; steps?: number };

export type Tectonics = {
  level: number;
  bytes: number;
  /** Assign to a material's `colorNode` on a unit sphere at the origin. */
  colorNode: Node;
  /** The same colours for any unit direction node, e.g. on a terrain mesh. */
  createColorNode: (direction: Node) => Node;
  /** Angle between neighbouring cell centres, in radians (on average). */
  cellAngle: number;
  /**
   * Sample the simulation at a unit direction, blended between the cells
   * around it using jittered cell centres so the lattice does not show.
   * `surface()` is (elevation, cells to the nearest boundary, pressure,
   * shear); `climate()` is (heat in the air, moisture in the air, rainfall,
   * temperature). Call inside a `Fn`.
   */
  sampleCells: (direction: Node) => { surface: () => Node; climate: () => Node };
  /** Draw the per-cell views with jittered cells instead of true hexagons. */
  setJitter: (on: boolean) => void;
  setView: (view: TectonicsView) => void;
  /**
   * Run every stage. `pause` is awaited between chunks of work so the page
   * can draw; `cancelled` is polled so a newer run can take over.
   */
  generate: (
    renderer: WebGPURenderer,
    options: TectonicsOptions,
    hooks?: {
      onStage?: (stages: TectonicsStage[], current: string | null) => void;
      pause?: () => Promise<void>;
      cancelled?: () => boolean;
    },
  ) => Promise<TectonicsStage[]>;
  dispose: () => void;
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

/** Default number of climate passes: enough for the air to settle. */
export function defaultClimatePasses(level: number): number {
  return 3 * 2 ** level;
}

const rgb = (hex: number) =>
  vec3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
const pick = (value: Node, threshold: number, below: Node, above: Node) =>
  select(value.lessThan(threshold), below, above);

/**
 * Lowland biome colour from temperature (-2/3..1, 0 = freezing) and moisture
 * (0..1). The article gives the idea but no thresholds; these are ours.
 */
export function tectonicBiomeColor(temperature: Node, moisture: Node): Node {
  const hot = pick(moisture, 0.2, rgb(0xdcbf7c), pick(moisture, 0.5, rgb(0xb0aa55), rgb(0x1f6b33)));
  const mild = pick(
    moisture,
    0.15,
    rgb(0xd3bd88),
    pick(moisture, 0.45, rgb(0x86a94f), rgb(0x3d7a3a)),
  );
  const cool = pick(
    moisture,
    0.15,
    rgb(0xa9a66a),
    pick(moisture, 0.5, rgb(0x4d7550), rgb(0x355e45)),
  );
  const frozen = pick(moisture, 0.12, rgb(0x9aa58a), rgb(0xeef3f7));
  return pick(
    temperature,
    0,
    frozen,
    pick(temperature, 0.35, cool, pick(temperature, 0.7, mild, hot)),
  );
}

export function createTectonics(level: number): Tectonics {
  if (level > TECTONICS_MAX_LEVEL)
    throw new Error(`tectonics supports levels up to ${TECTONICS_MAX_LEVEL}`);
  const n = 2 ** level;
  const width = 2 * n + 1;
  const slotCount = width * width;
  const capacity = hexCellCount(level);
  // Roughness slows the plate fill down; leave room for the slowest setting.
  const plateMaxSteps = 24 * n + 256;
  // Angle between neighbouring cell centres, on average.
  const cellAngle = Math.sqrt((4 * Math.PI) / capacity);
  // Climate rates per cell, scaled so air travels the same share of the
  // planet before it has rained out, whatever the level.
  const rainRate = 1.2 / n;
  const absorbRate = 3 / n;

  // --- Buffers --------------------------------------------------------------

  const plateData = new Uint32Array(slotCount);
  const plateAttribute = new StorageBufferAttribute(plateData, 1);
  const nearData = new Uint32Array(slotCount);
  const nearAttribute = new StorageBufferAttribute(nearData, 1);
  const frontierData = [new Uint32Array(capacity), new Uint32Array(capacity)];
  const frontierAttributes = frontierData.map((data) => new StorageBufferAttribute(data, 1));
  const plateSizeData = new Uint32Array(plateMaxSteps + 2);
  const plateSizeAttribute = new StorageBufferAttribute(plateSizeData, 1);
  const nearSizeData = new Uint32Array(NEAR_MAX_STEPS + 2);
  const nearSizeAttribute = new StorageBufferAttribute(nearSizeData, 1);
  // Per plate: (angular velocity, base elevation), (centre, oceanic).
  const plateInfoData = new Float32Array(TECTONICS_MAX_PLATES * 8);
  const plateInfoAttribute = new StorageBufferAttribute(plateInfoData, 4);
  // Per whorl: (centre, strength), (radius, 0, 0, 0).
  const whorlData = new Float32Array(WHORL_COUNT * 8);
  const whorlAttribute = new StorageBufferAttribute(whorlData, 4);
  // Per boundary cell: (elevation, overriding-plate peak, pressure, shear).
  const edgeAttribute = new StorageBufferAttribute(new Float32Array(slotCount * 4), 4);
  // Scratch copies of the two buffers above and below, for the smoothing passes.
  const edgeScratchAttribute = new StorageBufferAttribute(new Float32Array(slotCount * 4), 4);
  const surfaceScratchAttribute = new StorageBufferAttribute(new Float32Array(slotCount * 4), 4);
  // Per cell: (elevation, distance to boundary, pressure, shear).
  const surfaceAttribute = new StorageBufferAttribute(new Float32Array(slotCount * 4), 4);
  // Per cell: (wind tangent vector, sum of its downwind weights).
  const windAttribute = new StorageBufferAttribute(new Float32Array(slotCount * 4), 4);
  // Per cell: (heat in the air, moisture in the air, rainfall, temperature).
  const climateData = [new Float32Array(slotCount * 4), new Float32Array(slotCount * 4)];
  const climateAttributes = climateData.map((data) => new StorageBufferAttribute(data, 4));

  const plateAtomic = storage(plateAttribute, "uint", slotCount).toAtomic();
  const plateRead = storage(plateAttribute, "uint", slotCount).toReadOnly();
  const nearAtomic = storage(nearAttribute, "uint", slotCount).toAtomic();
  const nearRead = storage(nearAttribute, "uint", slotCount).toReadOnly();
  const frontiers = frontierAttributes.map((attribute) => storage(attribute, "uint", capacity));
  const plateSizes = storage(plateSizeAttribute, "uint", plateMaxSteps + 2).toAtomic();
  const nearSizes = storage(nearSizeAttribute, "uint", NEAR_MAX_STEPS + 2).toAtomic();
  const plateInfo = storage(plateInfoAttribute, "vec4", TECTONICS_MAX_PLATES * 2).toReadOnly();
  const whorls = storage(whorlAttribute, "vec4", WHORL_COUNT * 2).toReadOnly();
  const edgeWrite = storage(edgeAttribute, "vec4", slotCount);
  const edgeRead = storage(edgeAttribute, "vec4", slotCount).toReadOnly();
  const edgeScratchWrite = storage(edgeScratchAttribute, "vec4", slotCount);
  const edgeScratchRead = storage(edgeScratchAttribute, "vec4", slotCount).toReadOnly();
  const surfaceScratchWrite = storage(surfaceScratchAttribute, "vec4", slotCount);
  const surfaceScratchRead = storage(surfaceScratchAttribute, "vec4", slotCount).toReadOnly();
  const surfaceWrite = storage(surfaceAttribute, "vec4", slotCount);
  const surfaceRead = storage(surfaceAttribute, "vec4", slotCount).toReadOnly();
  const windWrite = storage(windAttribute, "vec4", slotCount);
  const windRead = storage(windAttribute, "vec4", slotCount).toReadOnly();
  const climateWrite = climateAttributes.map((a) => storage(a, "vec4", slotCount));
  const climateRead = climateAttributes.map((a) => storage(a, "vec4", slotCount).toReadOnly());

  const step = uniform(0, "uint");
  const growth = uniform(1);
  const salt = uniform(0, "uint");
  const detail = uniform(0.5);
  const view = uniform(0, "int");
  const jitter = uniform(1);

  const cellOfSlot = (slot: Node) =>
    ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
  const slotOfCell = (cell: Node) => uint(cell.x.add(n)).add(uint(cell.y.add(n)).mul(uint(width)));

  // --- Stages 1 and 3: frontier flood fill ----------------------------------

  /**
   * One step of a frontier flood fill (see hexFloodFill.ts for the plain
   * version). With `random`, a frontier cell claims each free neighbour only
   * with probability `growth` and stays on the frontier while it still has a
   * free neighbour it skipped. That is what makes plate borders ragged.
   */
  const makeStep = (
    name: string,
    sizes: Node,
    from: Node,
    to: Node,
    owner: Node,
    bits: number,
    random: boolean,
  ) => {
    const mask = (1 << bits) - 1;
    return Fn(() => {
      const size = atomicLoad(sizes.element(step)).toVar();
      If(instanceIndex.lessThan(size), () => {
        const slot = from.element(instanceIndex).toVar();
        const cell = cellOfSlot(slot).toVar();
        const stamp = step.add(uint(1)).shiftLeft(uint(bits)).toVar();
        const claim = atomicLoad(owner.element(slot)).bitAnd(uint(mask)).bitOr(stamp).toVar();
        const keep = uint(0).toVar();
        const turn = step.add(salt).toVar();
        for (let k = 0; k < 6; k++) {
          const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
          If(neighbour.z.equal(1), () => {
            const target = slotOfCell(neighbour).toVar();
            const current = atomicLoad(owner.element(target)).toVar();
            // Free, or claimed by someone else during this very step: the
            // shared stamp makes atomicMax pick the higher number every time.
            If(current.equal(uint(0)).or(current.bitAnd(uint(~mask >>> 0)).equal(stamp)), () => {
              const attempt = () => {
                const before = atomicMax(owner.element(target), claim).toVar();
                If(before.equal(uint(0)), () => {
                  const index = atomicAdd(sizes.element(step.add(uint(1))), uint(1)).toVar();
                  If(index.lessThan(uint(capacity)), () => {
                    to.element(index).assign(target);
                  });
                });
              };
              if (!random) {
                attempt();
                return;
              }
              const h = slot
                .mul(uint(6))
                .add(uint(k))
                .add(turn.mul(uint(747796405)))
                .toVar();
              h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(0x7feb352d)));
              h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x846ca68b)));
              h.assign(h.bitXor(h.shiftRight(uint(16))));
              const chance = float(h.shiftRight(uint(8))).div(16777216);
              If(chance.lessThan(growth), attempt).ElseIf(current.equal(uint(0)), () => {
                keep.assign(uint(1));
              });
            });
          });
        }
        If(keep.equal(uint(1)), () => {
          const index = atomicAdd(sizes.element(step.add(uint(1))), uint(1)).toVar();
          If(index.lessThan(uint(capacity)), () => {
            to.element(index).assign(slot);
          });
        });
      });
    })()
      .compute(capacity)
      .setName(`${name}${level}`);
  };

  const plateSteps = [
    makeStep(
      "tectonicPlates",
      plateSizes,
      frontiers[0],
      frontiers[1],
      plateAtomic,
      PLATE_BITS,
      true,
    ),
    makeStep(
      "tectonicPlates",
      plateSizes,
      frontiers[1],
      frontiers[0],
      plateAtomic,
      PLATE_BITS,
      true,
    ),
  ];
  const nearSteps = [
    makeStep("tectonicNear", nearSizes, frontiers[0], frontiers[1], nearAtomic, NEAR_BITS, false),
    makeStep("tectonicNear", nearSizes, frontiers[1], frontiers[0], nearAtomic, NEAR_BITS, false),
  ];

  // --- Stage 2: boundary stress ---------------------------------------------

  /** Run `body` for every real cell (the square of slots has a few duplicates). */
  const forEachCell = (body: (slot: Node, cell: Node) => void) =>
    Fn(() => {
      const slot = uint(instanceIndex).toVar();
      const cell = cellOfSlot(slot).toVar();
      If(hexCellsEqual(hexCanonical(cell, int(level)), cell), () => {
        body(slot, cell);
      });
    })().compute(slotCount);

  const plateMask = uint((1 << PLATE_BITS) - 1);

  const boundaryPass = forEachCell((slot, cell) => {
    const me = plateRead.element(slot).bitAnd(plateMask).toVar();
    If(me.greaterThan(uint(0)), () => {
      const mine = me.sub(uint(1)).mul(uint(2)).toVar();
      const myMotion = plateInfo.element(mine).toVar();
      const myOceanic = plateInfo.element(mine.add(uint(1))).w.toVar();
      const center = hexCenter(cell, int(level)).toVar();
      const sum = vec4(0).toVar();
      const count = float(0).toVar();
      for (let k = 0; k < 6; k++) {
        const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
        If(neighbour.z.equal(1), () => {
          const other = plateRead.element(slotOfCell(neighbour)).bitAnd(plateMask).toVar();
          If(other.notEqual(me).and(other.greaterThan(uint(0))), () => {
            const theirs = other.sub(uint(1)).mul(uint(2)).toVar();
            const theirMotion = plateInfo.element(theirs).toVar();
            const theirOceanic = plateInfo.element(theirs.add(uint(1))).w.toVar();
            const there = hexCenter(neighbour.xy, int(level)).toVar();
            // Both plates' velocities at the shared edge, and their difference.
            const edgePoint = normalize(center.add(there)).toVar();
            const across = normalize(there.sub(center)).toVar();
            const relative = cross(myMotion.xyz.sub(theirMotion.xyz), edgePoint).toVar();
            // Pressure: how fast the plates close in on each other.
            // Shear: how fast they slide past each other.
            const pressure = dot(relative, across).div(MAX_RATE).toVar();
            const shear = length(relative.sub(across.mul(dot(relative, across))))
              .div(MAX_RATE)
              .toVar();

            const higher = max(myMotion.w, theirMotion.w);
            const sameKind = abs(myOceanic.sub(theirOceanic)).lessThan(0.5);
            const colliding = smoothstep(0.1, 0.5, pressure).toVar();
            const parting = max(
              smoothstep(0.1, 0.5, pressure.negate()),
              smoothstep(0.1, 0.5, shear),
            )
              .mul(colliding.oneMinus())
              .toVar();
            const push = clamp(pressure, 0, 2);
            // Same kind of plate: both crumple into a mountain range.
            // Ocean under land: the ocean side sinks into a trench, the land
            // side starts near the shore and peaks further inland (stage 4).
            const collide = select(
              sameKind,
              higher.add(push.mul(0.35)),
              select(
                myOceanic.greaterThan(0.5),
                myMotion.w.sub(push.mul(0.3)),
                myMotion.w.mul(0.3),
              ),
            );
            const peak = select(
              sameKind.or(myOceanic.greaterThan(0.5)),
              float(0),
              colliding.mul(push).mul(0.45),
            );
            // Pulling apart or grinding past: a weaker ridge.
            const part = higher.add(max(pressure.negate(), shear).mul(0.08));
            const calm = myMotion.w.add(theirMotion.w).mul(0.5);
            const elevation = collide
              .mul(colliding)
              .add(part.mul(parting))
              .add(calm.mul(colliding.add(parting).oneMinus()));
            sum.addAssign(vec4(elevation, peak, pressure, shear));
            count.addAssign(1);
          });
        });
      }
      If(count.greaterThan(0), () => {
        edgeWrite.element(slot).assign(sum.div(count));
        // Seed the distance fill: this cell is its own nearest boundary cell.
        atomicStore(nearAtomic.element(slot), slot.add(uint(1)));
        const index = atomicAdd(nearSizes.element(uint(0)), uint(1)).toVar();
        frontiers[0].element(index).assign(slot);
      });
    });
  }).setName(`tectonicBoundary${level}`);

  // --- Stage 4: elevation ---------------------------------------------------

  const elevationPass = forEachCell((slot, cell) => {
    const me = plateRead.element(slot).bitAnd(plateMask).toVar();
    const mine = max(me, uint(1)).sub(uint(1)).mul(uint(2)).toVar();
    const base = plateInfo.element(mine).w.toVar();
    const plateCenter = plateInfo.element(mine.add(uint(1))).xyz.toVar();
    const center = hexCenter(cell, int(level)).toVar();
    const word = nearRead.element(slot).toVar();
    const toBoundary = float(word.shiftRight(uint(NEAR_BITS))).toVar();
    const source = max(word.bitAnd(uint((1 << NEAR_BITS) - 1)), uint(1)).sub(uint(1));
    const edge = edgeRead.element(source).toVar();
    const toCenter = acos(clamp(dot(center, plateCenter), -1, 1)).div(cellAngle);
    // 0 on the boundary, 1 in the middle of the plate.
    const t = toBoundary.div(max(toBoundary.add(toCenter), 1e-3)).toVar();
    const settle = float(1).sub(t.oneMinus().pow(3));
    const elevation = mix(edge.x, base, settle).toVar();
    // Overriding plate: rise into a range a little way inland, then fall.
    const inland = t.div(0.1);
    elevation.addAssign(edge.y.mul(inland).mul(exp(inland.oneMinus())));
    // A single plate has no boundary at all.
    elevation.assign(select(word.equal(uint(0)), base, elevation));
    const noise = mx_fractal_noise_float(
      center.mul(3.5).add(float(salt.bitAnd(uint(1023)))),
      5,
      2,
      0.5,
    );
    elevation.addAssign(noise.mul(detail).mul(0.3));
    surfaceWrite.element(slot).assign(vec4(elevation, toBoundary, edge.z, edge.w));
  }).setName(`tectonicElevation${level}`);

  // --- Smoothing -----------------------------------------------------------

  /**
   * One pass of smoothing along the boundaries. A ragged border changes
   * direction from cell to cell, so the raw pressure and shear flicker along
   * it. Each boundary cell is averaged with the boundary cells next to it.
   * Pressure and shear are shared by both sides, so they are averaged across
   * the border too; elevation belongs to one plate and is kept within it.
   */
  const makeEdgeSmooth = (from: Node, to: Node) =>
    forEachCell((slot, cell) => {
      If(nearRead.element(slot).notEqual(uint(0)), () => {
        const me = plateRead.element(slot).bitAnd(plateMask).toVar();
        const own = from.element(slot).toVar();
        const stress = own.zw.mul(2).toVar();
        const stressWeight = float(2).toVar();
        const shape = own.xy.mul(2).toVar();
        const shapeWeight = float(2).toVar();
        for (let k = 0; k < 6; k++) {
          const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
          If(neighbour.z.equal(1), () => {
            const target = slotOfCell(neighbour).toVar();
            If(nearRead.element(target).notEqual(uint(0)), () => {
              const theirs = from.element(target).toVar();
              stress.addAssign(theirs.zw);
              stressWeight.addAssign(1);
              If(plateRead.element(target).bitAnd(plateMask).equal(me), () => {
                shape.addAssign(theirs.xy);
                shapeWeight.addAssign(1);
              });
            });
          });
        }
        to.element(slot).assign(vec4(shape.div(shapeWeight), stress.div(stressWeight)));
      });
    }).setName(`tectonicEdgeSmooth${level}`);

  const edgeSmoothSteps = [
    makeEdgeSmooth(edgeRead, edgeScratchWrite),
    makeEdgeSmooth(edgeScratchRead, edgeWrite),
  ];

  /**
   * One pass of smoothing through the plates. Each cell took its stress from
   * its nearest boundary cell, which leaves a seam wherever the nearest cell
   * changes. Stress spreads across plates; elevation stays within its plate.
   */
  const makeSurfaceSmooth = (from: Node, to: Node) =>
    forEachCell((slot, cell) => {
      const me = plateRead.element(slot).bitAnd(plateMask).toVar();
      const own = from.element(slot).toVar();
      const stress = own.zw.mul(2).toVar();
      const stressWeight = float(2).toVar();
      const height = own.x.mul(2).toVar();
      const heightWeight = float(2).toVar();
      for (let k = 0; k < 6; k++) {
        const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
        If(neighbour.z.equal(1), () => {
          const target = slotOfCell(neighbour).toVar();
          const theirs = from.element(target).toVar();
          stress.addAssign(theirs.zw);
          stressWeight.addAssign(1);
          If(plateRead.element(target).bitAnd(plateMask).equal(me), () => {
            height.addAssign(theirs.x);
            heightWeight.addAssign(1);
          });
        });
      }
      to.element(slot).assign(vec4(height.div(heightWeight), own.y, stress.div(stressWeight)));
    }).setName(`tectonicSurfaceSmooth${level}`);

  const surfaceSmoothSteps = [
    makeSurfaceSmooth(surfaceRead, surfaceScratchWrite),
    makeSurfaceSmooth(surfaceScratchRead, surfaceWrite),
  ];
  // Pairs of passes, so results land back in the buffers everything reads.
  const edgeSmoothPairs = Math.max(2, level - 3);
  const surfaceSmoothPairs = Math.max(2, Math.round(n / 16));

  // --- Stage 5: air currents ------------------------------------------------

  const windPass = forEachCell((slot, cell) => {
    const center = hexCenter(cell, int(level)).toVar();
    const wind = vec3(0).toVar();
    for (let w = 0; w < WHORL_COUNT; w++) {
      const whorl = whorls.element(uint(w * 2)).toVar();
      const radius = whorls.element(uint(w * 2 + 1)).x;
      const angle = acos(clamp(dot(center, whorl.xyz), -1, 1)).toVar();
      // Still at the eye and at the rim, fastest in between.
      const reach = clamp(angle.div(radius), 0, 1);
      const speed = sin(reach.mul(Math.PI)).mul(whorl.w);
      const around = cross(whorl.xyz, center).toVar();
      wind.addAssign(around.div(max(length(around), 1e-4)).mul(speed));
    }
    // How this cell's air splits between its downwind neighbours.
    const total = float(0).toVar();
    for (let k = 0; k < 6; k++) {
      const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
      If(neighbour.z.equal(1), () => {
        const there = hexCenter(neighbour.xy, int(level));
        total.addAssign(max(dot(wind, normalize(there.sub(center))), 0));
      });
    }
    windWrite.element(slot).assign(vec4(wind, total));
  }).setName(`tectonicWind${level}`);

  // --- Stage 6: heat and moisture -------------------------------------------

  const makeClimateStep = (from: Node, to: Node) =>
    forEachCell((slot, cell) => {
      const center = hexCenter(cell, int(level)).toVar();
      const own = from.element(slot).toVar();
      const ownWind = windRead.element(slot).toVar();
      // Slow air mostly stays where it is; fast air moves on.
      const leaving = select(
        ownWind.w.greaterThan(1e-5),
        clamp(length(ownWind.xyz), 0, 1),
        float(0),
      );
      const heat = own.x.mul(leaving.oneMinus()).toVar();
      const moisture = own.y.mul(leaving.oneMinus()).toVar();
      for (let k = 0; k < 6; k++) {
        const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
        If(neighbour.z.equal(1), () => {
          const theirSlot = slotOfCell(neighbour).toVar();
          const theirWind = windRead.element(theirSlot).toVar();
          const there = hexCenter(neighbour.xy, int(level));
          // The share of the neighbour's air that blows this way.
          const share = max(dot(theirWind.xyz, normalize(center.sub(there))), 0)
            .div(max(theirWind.w, 1e-5))
            .mul(clamp(length(theirWind.xyz), 0, 1))
            .toVar();
          const theirs = from.element(theirSlot);
          heat.addAssign(theirs.x.mul(share));
          moisture.addAssign(theirs.y.mul(share));
        });
      }
      const elevation = surfaceRead.element(slot).x.toVar();
      const height = max(elevation, 0);

      // Every cell receives the same heat and absorbs a share of what passes.
      heat.addAssign(absorbRate);
      const absorbed = heat.mul(absorbRate);
      heat.subAssign(absorbed);
      // Temperature: latitude and altitude, nudged by the heat the air brought.
      const temperature = clamp(
        float(1)
          .sub(center.z.mul(center.z).mul(1.75))
          .add(absorbed.div(absorbRate).sub(1).mul(0.2))
          .sub(height.mul(0.55)),
        -2 / 3,
        1,
      ).toVar();
      const warmth = temperature.add(2 / 3).div(5 / 3);

      // Oceans evaporate, more when warm. Land adds nothing.
      moisture.addAssign(
        select(elevation.lessThanEqual(0), warmth.mul(0.8).add(0.2).mul(rainRate), float(0)),
      );
      // Rain falls faster over high and cold ground: that is the rain shadow.
      const raining = min(
        float(rainRate).mul(float(1).add(height.mul(3)).add(warmth.oneMinus().mul(1.5))),
        0.9,
      );
      const rain = moisture.mul(raining);
      moisture.subAssign(rain);
      to.element(slot).assign(vec4(heat, moisture, rain.div(rainRate), temperature));
    }).setName(`tectonicClimate${level}`);

  const climateSteps = [
    makeClimateStep(climateRead[0], climateWrite[1]),
    makeClimateStep(climateRead[1], climateWrite[0]),
  ];

  // --- Stage 7: colours -----------------------------------------------------

  const createColorNode = (where: Node) =>
    Fn(() => {
      const direction = normalize(where).toVar();
      const uv = octEncode(direction).toVar();
      const footprint = max(length(fwidth(direction)), float(1e-6)).toVar();
      const cell = hexLocateUV(uv, int(level)).toVar();
      const slot = slotOfCell(cell).toVar();
      // Jittered view: draw each pixel as the cell whose nudged centre is nearest.
      const nearestWeight = float(0).toVar();
      const nearestSlot = uint(slot).toVar();
      for (const candidate of jitteredCells(direction)) {
        If(candidate.weight.greaterThan(nearestWeight), () => {
          nearestWeight.assign(candidate.weight);
          nearestSlot.assign(candidate.slot);
        });
      }
      slot.assign(select(jitter.greaterThan(0.5), nearestSlot, slot));
      const plate = plateRead.element(slot).bitAnd(plateMask).toVar();
      const surface = surfaceRead.element(slot).toVar();
      const climate = climateRead[0].element(slot).toVar();
      const wind = windRead.element(slot).toVar();
      const elevation = surface.x;
      const temperature = climate.w;
      const moisture = climate.z;
      const land = elevation.greaterThan(0);
      const lowland = tectonicBiomeColor(temperature, moisture);
      const peaks = select(
        temperature.lessThan(0.15).or(moisture.greaterThan(0.5)),
        rgb(0xf2f4f7),
        rgb(0x8a7f74),
      );
      const ground = mix(lowland, peaks, smoothstep(0.55, 0.7, elevation));
      const sea = mix(rgb(0x3a7fc4), rgb(0x0b2a5c), clamp(elevation.negate().mul(1.4), 0, 1));
      const water = select(temperature.lessThan(-0.05), rgb(0xdfe9f5), sea);
      const biomes = select(land, ground.mul(elevation.mul(0.25).add(0.9)), water);

      // Plates: a stable colour each, darker for oceanic plates.
      const h = plate.mul(uint(747796405)).add(uint(2891336453)).toVar();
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
        .add(0.25)
        .toVar();
      const oceanic = plateInfo.element(
        max(plate, uint(1)).sub(uint(1)).mul(uint(2)).add(uint(1)),
      ).w;
      const plates = plateColor.mul(select(oceanic.greaterThan(0.5), float(0.55), float(1)));

      // Stress along the boundaries: red closing, blue opening, green sliding.
      // Brightest on the boundary, fading over about a tenth of the radius.
      const reach = exp(surface.y.mul(-cellAngle / 0.1));
      const stressColor = vec3(
        clamp(surface.z, 0, 1),
        clamp(surface.w, 0, 1),
        clamp(surface.z.negate(), 0, 1),
      )
        .mul(0.85)
        .add(0.15);
      const strength = clamp(max(abs(surface.z), surface.w).mul(1.5), 0, 1).mul(reach);
      const stress = mix(plates.mul(0.3), stressColor, strength);

      const height = select(
        land,
        mix(rgb(0x2f6b3a), rgb(0xf4efe6), clamp(elevation.mul(1.2), 0, 1)),
        mix(rgb(0x4f93d6), rgb(0x06163a), clamp(elevation.negate().mul(1.3), 0, 1)),
      );

      // Air: brightness is speed, hue is heading (east red, north green).
      const east = normalize(cross(vec3(0, 0, 1), direction).add(vec3(1e-5, 0, 0)));
      const north = cross(direction, east);
      const speed = clamp(length(wind.xyz), 0, 1);
      const heading = wind.xyz.div(max(length(wind.xyz), 1e-4));
      const air = vec3(
        dot(heading, east).mul(0.5).add(0.5),
        dot(heading, north).mul(0.5).add(0.5),
        float(1).sub(dot(heading, east).mul(0.5).add(0.5)),
      ).mul(speed.mul(0.85).add(0.1));

      // The article's ramp: blue, pale blue at freezing, yellow, red.
      const heatMap = select(
        temperature.lessThan(0),
        mix(rgb(0x1c3fb0), rgb(0xcfe6ff), clamp(temperature.add(2 / 3).mul(1.5), 0, 1)),
        mix(rgb(0xffe94a), rgb(0xd62a1a), clamp(temperature, 0, 1)),
      );
      const wet = mix(rgb(0xd8c9a0), rgb(0x1560a8), clamp(moisture, 0, 1));
      const wetMap = select(land, wet, wet.mul(0.45));

      const color = biomes.toVar();
      color.assign(select(view.equal(1), plates, color));
      color.assign(select(view.equal(2), stress, color));
      color.assign(select(view.equal(3), height, color));
      color.assign(select(view.equal(4), air, color));
      color.assign(select(view.equal(5), heatMap, color));
      color.assign(select(view.equal(6), wetMap, color));
      // Nothing generated yet.
      color.assign(select(plate.equal(uint(0)), vec3(0.08, 0.1, 0.15), color));

      // Cell outlines, faded out once cells shrink to a few pixels.
      const cellPixels = float(1 / n).div(footprint);
      const inset = float(1)
        .sub(hexBorderUV(uv, int(level)))
        .div(n);
      const line = float(1).sub(smoothstep(footprint.mul(0.5), footprint, inset));
      color.mulAssign(
        float(1).sub(
          line
            .mul(0.3)
            .mul(smoothstep(float(8), float(20), cellPixels))
            .mul(jitter.oneMinus()),
        ),
      );

      const light = normalize(vec3(0.5, -0.6, 0.65));
      return color.mul(max(direction.dot(light), float(0)).mul(0.4).add(0.65));
    })();
  /**
   * Centre of a cell, nudged by up to a fifth of a cell in a direction taken
   * from the cell's hash: the jittered grid of the hex playground. Blending
   * and drawing from these centres instead of the true ones is what keeps
   * the regular lattice from showing through.
   */
  const jitteredCenter = Fn(([cell]: [Node]) => {
    const c = ivec2(cell).toVar();
    const hash = hexHash(c, int(level)).toVar();
    const offset = vec2(float(hash.bitAnd(uint(0xffff))), float(hash.shiftRight(uint(16))))
      .div(65536)
      .sub(0.5)
      .mul(JITTER_RANGE);
    const raw = vec2(c).add(offset).div(n).toVar();
    // A nudge past the edge of the square folds back in, like the cells do.
    const overU = abs(raw.x).greaterThan(1);
    const overV = abs(raw.y).greaterThan(1);
    const u = select(overU, sign(raw.x).mul(float(2).sub(abs(raw.x))), raw.x);
    const v = select(overV, sign(raw.y).mul(float(2).sub(abs(raw.y))), raw.y);
    return octDecode(vec2(select(overV, u.negate(), u), select(overU, v.negate(), v)));
  }).setLayout({
    name: `tectonicJitteredCenter${level}`,
    type: "vec3",
    inputs: [{ name: "cell", type: "ivec2" }],
  });

  /**
   * The six cells around a point (the three corners of its lattice triangle
   * and the three cells across its edges), each with a weight that falls off
   * with distance from the cell's jittered centre. Call inside a `Fn`.
   */
  const jitteredCells = (direction: Node) => {
    const uv = octEncode(direction).toVar();
    const q = abs(uv.x).mul(n).toVar();
    const r = abs(uv.y).mul(n).toVar();
    const fq = min(int(floor(q)), int(n - 1)).toVar();
    const fr = min(int(floor(r)), int(n - 1)).toVar();
    const upper = select(
      q
        .sub(float(fq))
        .add(r.sub(float(fr)))
        .greaterThanEqual(1),
      int(1),
      int(0),
    ).toVar();
    const su = select(uv.x.lessThan(0), int(-1), int(1)).toVar();
    const sv = select(uv.y.lessThan(0), int(-1), int(1)).toVar();
    const fold = (a: Node, b: Node, signU: Node, signV: Node) =>
      ivec2(select(b.equal(n), a, signU.mul(a)), select(a.equal(n), b, signV.mul(b)));
    const acrossA = fq.add(1).add(upper).toVar();
    const acrossB = fr.sub(1).add(upper).toVar();
    const acrossMirrored = acrossB.lessThan(0).or(acrossA.greaterThan(n));
    const aboveA = fq.sub(1).add(upper).toVar();
    const aboveB = fr.add(1).add(upper).toVar();
    const aboveMirrored = aboveA.lessThan(0).or(aboveB.greaterThan(n));
    const candidates = [
      fold(fq.add(upper), fr.add(upper), su, sv),
      fold(fq.add(1), fr, su, sv),
      fold(fq, fr.add(1), su, sv),
      fold(fq.add(1).sub(upper), fr.add(1).sub(upper), su, sv),
      select(acrossMirrored, fold(fq, fr.add(1), su, sv.negate()), fold(acrossA, acrossB, su, sv)),
      select(aboveMirrored, fold(fq.add(1), fr, su.negate(), sv), fold(aboveA, aboveB, su, sv)),
    ];
    return candidates.map((candidate) => {
      const cell = candidate.toVar();
      const toSite = jitteredCenter(cell).sub(direction).toVar();
      // A Gaussian about half a cell wide: the nearest centre dominates, and a
      // cell too far away to be among the six would weigh next to nothing.
      const weight = exp(
        dot(toSite, toSite).mul(-BLEND_SHARPNESS / (cellAngle * cellAngle)),
      ).toVar();
      return { slot: slotOfCell(cell).toVar(), weight };
    });
  };

  /** Blend per-cell buffers between the jittered cells around a point. */
  const sampleCells = (direction: Node) => {
    const cells = jitteredCells(direction);
    const total = cells.reduce((sum: Node, cell) => sum.add(cell.weight), float(1e-20)).toVar();
    const blend = (buffer: Node) =>
      cells
        .reduce((sum: Node, cell) => sum.add(buffer.element(cell.slot).mul(cell.weight)), vec4(0))
        .div(total);
    return { surface: () => blend(surfaceRead), climate: () => blend(climateRead[0]) };
  };

  const colorNode = createColorNode(positionLocal);

  // --- Driver ---------------------------------------------------------------

  /** Queue fill steps in batches until a frontier comes back empty. */
  const runFill = async (
    renderer: WebGPURenderer,
    steps: Node[],
    sizeAttribute: StorageBufferAttribute,
    maxSteps: number,
    hooks: { pause?: () => Promise<void>; cancelled?: () => boolean },
  ) => {
    let queued = 0;
    for (;;) {
      for (let b = 0; b < FILL_BATCH && queued < maxSteps; b++) {
        step.value = queued;
        renderer.compute(steps[queued % 2] as never);
        queued++;
      }
      const history = new Uint32Array(await renderer.getArrayBufferAsync(sizeAttribute));
      if (hooks.cancelled?.()) return queued;
      for (let t = 0; t <= queued; t++) if (history[t] === 0) return Math.max(0, t - 1);
      if (queued >= maxSteps) throw new Error("flood fill did not finish");
      await hooks.pause?.();
    }
  };

  const fillPlates = (options: TectonicsOptions) => {
    const random = mulberry32(options.seed * 7919 + 13);
    const count = Math.max(2, Math.min(TECTONICS_MAX_PLATES, Math.floor(options.plates)));
    plateData.fill(0);
    nearData.fill(0);
    plateSizeData.fill(0);
    nearSizeData.fill(0);
    plateInfoData.fill(0);
    climateData[0].fill(0);
    climateData[1].fill(0);
    const cell = [0, 0];
    let placed = 0;
    while (placed < count) {
      const center = randomDirection(random);
      hexLocate(center[0], center[1], center[2], level, cell);
      const slot = cell[0] + n + (cell[1] + n) * width;
      if (plateData[slot] !== 0) continue;
      plateData[slot] = placed + 1;
      frontierData[0][placed] = slot;
      // Drift: a turn about a random axis. Spin: a turn about its own centre.
      const axis = randomDirection(random);
      const drift = (random() * 2 - 1) * MAX_RATE;
      const spin = (random() * 2 - 1) * MAX_RATE;
      const oceanic = random() < options.oceanic;
      const elevation = oceanic ? -0.8 + random() * 0.5 : 0.1 + random() * 0.4;
      plateInfoData.set(
        [
          axis[0] * drift + center[0] * spin,
          axis[1] * drift + center[1] * spin,
          axis[2] * drift + center[2] * spin,
          elevation,
          center[0],
          center[1],
          center[2],
          oceanic ? 1 : 0,
        ],
        placed * 8,
      );
      placed++;
    }
    plateSizeData[0] = count;

    // Whorls: one over each pole, then bands that alternate direction.
    const bands = [
      { latitude: 90, count: 1, radius: 35 },
      { latitude: 45, count: 5, radius: 38 },
      { latitude: 0, count: 6, radius: 34 },
      { latitude: -45, count: 5, radius: 38 },
      { latitude: -90, count: 1, radius: 35 },
    ];
    let w = 0;
    let turn = random() < 0.5 ? 1 : -1;
    for (const band of bands) {
      const offset = random() * Math.PI * 2;
      for (let b = 0; b < band.count; b++) {
        const latitude = ((band.latitude + (random() - 0.5) * 16) * Math.PI) / 180;
        const longitude = offset + ((b + (random() - 0.5) * 0.4) / band.count) * Math.PI * 2;
        const clamped = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, latitude));
        whorlData.set(
          [
            Math.cos(clamped) * Math.cos(longitude),
            Math.cos(clamped) * Math.sin(longitude),
            Math.sin(clamped),
            turn * (0.45 + random() * 0.4),
            (band.radius * (0.85 + random() * 0.3) * Math.PI) / 180,
            0,
            0,
            0,
          ],
          w * 8,
        );
        w++;
      }
      turn = -turn;
    }

    for (const attribute of [
      plateAttribute,
      nearAttribute,
      frontierAttributes[0],
      plateSizeAttribute,
      nearSizeAttribute,
      plateInfoAttribute,
      whorlAttribute,
      ...climateAttributes,
    ])
      attribute.needsUpdate = true;
    // 1 = even growth, down to 0.12 = very ragged.
    growth.value = 1 - 0.88 * Math.max(0, Math.min(1, options.roughness));
    salt.value = options.seed >>> 0;
    detail.value = options.detail;
  };

  return {
    level,
    bytes:
      slotCount * 4 * 2 +
      capacity * 4 * 2 +
      slotCount * 16 * 7 +
      (plateMaxSteps + NEAR_MAX_STEPS) * 4,
    colorNode,
    createColorNode,
    cellAngle,
    sampleCells,
    setJitter(on) {
      jitter.value = on ? 1 : 0;
    },
    setView(name) {
      view.value = TECTONICS_VIEWS.indexOf(name);
    },
    async generate(renderer, options, hooks = {}) {
      const stages: TectonicsStage[] = [];
      const cancelled = () => hooks.cancelled?.() ?? false;
      // Reading a small buffer back is how we wait for the GPU to finish.
      const settle = () => renderer.getArrayBufferAsync(nearSizeAttribute);
      const stage = async (name: string, work: () => Promise<number | void>) => {
        if (cancelled()) return;
        hooks.onStage?.(stages, name);
        const start = performance.now();
        const steps = await work();
        stages.push({ name, ms: performance.now() - start, steps: steps ?? undefined });
        hooks.onStage?.(stages, null);
        await hooks.pause?.();
      };

      fillPlates(options);
      await stage("plates", () =>
        runFill(renderer, plateSteps, plateSizeAttribute, plateMaxSteps, hooks),
      );
      await stage("boundary stress", async () => {
        renderer.compute(boundaryPass as never);
        for (let p = 0; p < edgeSmoothPairs; p++) {
          renderer.compute(edgeSmoothSteps[0] as never);
          renderer.compute(edgeSmoothSteps[1] as never);
        }
        await settle();
      });
      await stage("distance to boundary", () =>
        runFill(renderer, nearSteps, nearSizeAttribute, NEAR_MAX_STEPS, hooks),
      );
      await stage("elevation", async () => {
        renderer.compute(elevationPass as never);
        for (let p = 0; p < surfaceSmoothPairs; p++) {
          renderer.compute(surfaceSmoothSteps[0] as never);
          renderer.compute(surfaceSmoothSteps[1] as never);
        }
        await settle();
      });
      await stage("air currents", async () => {
        renderer.compute(windPass as never);
        await settle();
      });
      await stage("heat and moisture", async () => {
        // Passes come in pairs so the result always lands in the same buffer.
        const pairs = Math.max(1, Math.ceil(options.climatePasses / 2));
        for (let p = 0; p < pairs; p++) {
          renderer.compute(climateSteps[0] as never);
          renderer.compute(climateSteps[1] as never);
          if (p % 4 === 3) {
            await settle();
            if (cancelled()) return pairs * 2;
            await hooks.pause?.();
          }
        }
        await settle();
        return pairs * 2;
      });
      return stages;
    },
    dispose() {
      for (const pass of [
        ...plateSteps,
        ...nearSteps,
        boundaryPass,
        ...edgeSmoothSteps,
        elevationPass,
        ...surfaceSmoothSteps,
        windPass,
        ...climateSteps,
      ])
        pass.dispose();
    },
  };
}
