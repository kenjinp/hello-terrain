import { hexCanonical, hexCellCount, hexLocate, hexNeighbors } from "@hello-terrain/hex";
import { hexBorderUV, hexLocateUV, hexNeighbor, octEncode } from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicMax,
  float,
  fwidth,
  instanceIndex,
  int,
  ivec2,
  length,
  max,
  normalize,
  positionLocal,
  select,
  smoothstep,
  storage,
  uint,
  uniform,
  vec3,
} from "three/tsl";
import { Color, StorageBufferAttribute } from "three/webgpu";
import type { Node, WebGPURenderer } from "three/webgpu";

/**
 * Multi-seed flood fill over the hex grid, on the GPU.
 *
 * Every seed grows outwards one ring of cells per step until the sphere is
 * covered, so each cell ends up owned by the seed that is fewest steps away
 * (ties go to the higher seed number). It is a breadth-first search run as a
 * wave: each step, every cell on the current frontier claims its unowned
 * neighbours and puts them on the next frontier.
 *
 * The point of doing it with this grid is what is *not* here: there is no
 * neighbour table. A baked grid needs six neighbour indices per cell on the
 * GPU (24 bytes per cell). Here the compute shader calls `hexNeighbor`, which
 * is integer arithmetic, so the only per-cell memory is the owner itself.
 */

/** Finest level the fill supports: its buffers hold (2N + 1)² cells. */
export const FLOOD_MAX_LEVEL = 11;

/**
 * Each cell's word holds who owns it and when it was claimed:
 * `(step claimed + 1) << 19 | (seed number + 1)`, or 0 while unowned. The
 * step is what makes ties deterministic (see the step shader), and it comes
 * for free as a distance-from-seed map.
 */
const SEED_BITS = 19;
const SEED_MASK = (1 << SEED_BITS) - 1;
/** Most seeds one fill can take. */
export const FLOOD_MAX_SEEDS = SEED_MASK;
/** Most steps one fill can take (13 bits). */
const FLOOD_MAX_STEPS = 8190;

/** Cells are stored in a (2N + 1)² square so `(i, j)` maps straight to a slot. */
export function floodWidth(level: number): number {
  return 2 * 2 ** level + 1;
}

/** Buffer slot of a canonical cell. */
export function floodSlot(i: number, j: number, level: number): number {
  const n = 2 ** level;
  return i + n + (j + n) * (2 * n + 1);
}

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

/**
 * `count` distinct cells picked uniformly over the sphere, as buffer slots.
 * Capped at the number of cells in the level.
 */
export function pickSeedSlots(level: number, count: number, seed: number): Uint32Array {
  const random = mulberry32(seed);
  const wanted = Math.min(count, hexCellCount(level), FLOOD_MAX_SEEDS);
  const slots = new Set<number>();
  const cell = [0, 0];
  while (slots.size < wanted) {
    const z = random() * 2 - 1;
    const phi = random() * Math.PI * 2;
    const s = Math.sqrt(1 - z * z);
    hexLocate(s * Math.cos(phi), s * Math.sin(phi), z, level, cell);
    slots.add(floodSlot(cell[0], cell[1], level));
  }
  return Uint32Array.from(slots);
}

export type FloodResult = {
  /** Steps until nothing was left to claim. */
  steps: number;
  /** Cells owned at the end (all of them, on a connected grid). */
  filled: number;
  /** Largest frontier seen. */
  peakFrontier: number;
  /** Wall-clock time of the fill itself, in milliseconds. */
  ms: number;
  /** Set if the GPU run had to be discarded (a frontier outgrew its dispatch). */
  truncated?: boolean;
};

/**
 * The same fill on the CPU, with the same tie-break, as a baseline and as a
 * reference to check the GPU against. Returns the owner of every slot
 * (0 = not a cell, otherwise seed number + 1).
 */
export function cpuFloodFill(
  level: number,
  seedSlots: Uint32Array,
): FloodResult & { owner: Uint32Array } {
  const n = 2 ** level;
  const width = 2 * n + 1;
  const owner = new Uint32Array(width * width);
  const neighbours = new Int32Array(12);
  const start = performance.now();
  let frontier = new Uint32Array(seedSlots);
  for (let s = 0; s < seedSlots.length; s++) owner[seedSlots[s]] = s + 1;
  // Which step claimed a slot, so same-step claims can be told from older ones.
  const claimedAt = new Int32Array(width * width).fill(-1);
  let filled = seedSlots.length;
  let peakFrontier = frontier.length;
  let steps = 0;
  while (frontier.length > 0) {
    const next: number[] = [];
    for (let f = 0; f < frontier.length; f++) {
      const slot = frontier[f];
      const mine = owner[slot];
      const count = hexNeighbors(
        (slot % width) - n,
        Math.floor(slot / width) - n,
        level,
        neighbours,
      );
      for (let k = 0; k < count; k++) {
        const target = neighbours[k * 2] + n + (neighbours[k * 2 + 1] + n) * width;
        if (owner[target] === 0) {
          owner[target] = mine;
          claimedAt[target] = steps;
          next.push(target);
        } else if (claimedAt[target] === steps && mine > owner[target]) {
          // Claimed earlier in this same step: the higher seed number wins.
          owner[target] = mine;
        }
      }
    }
    filled += next.length;
    if (next.length === 0) break;
    steps++;
    frontier = Uint32Array.from(next);
    if (frontier.length > peakFrontier) peakFrontier = frontier.length;
  }
  return { owner, steps, filled, peakFrontier, ms: performance.now() - start };
}

export type FloodFill = {
  level: number;
  /** Bytes of GPU memory the fill uses. */
  bytes: number;
  /** Assign to a material's `colorNode` on a unit sphere at the origin. */
  colorNode: Node;
  /** Clear the grid and plant the seeds. */
  reset: (seedSlots: Uint32Array) => void;
  /**
   * Queue `count` steps. Does not wait for the GPU. `known` is a frontier size
   * read back earlier and the step it belongs to, used to size the dispatches.
   */
  advance: (renderer: WebGPURenderer, count: number) => void;
  /** Read back progress. Waits for every queued step to finish. */
  readProgress: (renderer: WebGPURenderer) => Promise<{
    done: boolean;
    steps: number;
    filled: number;
    peakFrontier: number;
    /** True if a frontier outgrew its dispatch, which would invalidate the fill. */
    truncated: boolean;
  }>;
  /** Upload freshly reset buffers without advancing the fill. */
  prime: (renderer: WebGPURenderer) => void;
  /** Read back the owning seed (number + 1) of every slot, for checking against the CPU. */
  readOwners: (renderer: WebGPURenderer) => Promise<Uint32Array>;
  /** Steps queued so far. */
  queuedSteps: () => number;
  dispose: () => void;
};

/**
 * Allocate the buffers and build the shaders for one level.
 *
 * Memory, for `W = 2N + 1` and `C = 4N² + 2` cells:
 * - owner, one `u32` per slot: `4 W²` bytes (16 MB at level 10);
 * - two frontier queues of cell slots: `2 x 4 C` bytes;
 * - one frontier size per step.
 */
export function createFloodFill(level: number): FloodFill {
  if (level > FLOOD_MAX_LEVEL)
    throw new Error(`flood fill supports levels up to ${FLOOD_MAX_LEVEL}`);
  const n = 2 ** level;
  const width = 2 * n + 1;
  const slotCount = width * width;
  const capacity = hexCellCount(level);
  // A fill from one seed takes about 2N steps; leave generous room.
  const maxSteps = Math.min(4 * n + 64, FLOOD_MAX_STEPS);

  const ownerData = new Uint32Array(slotCount);
  const ownerAttribute = new StorageBufferAttribute(ownerData, 1);
  const frontierData = [new Uint32Array(capacity), new Uint32Array(capacity)];
  const frontierAttributes = frontierData.map((data) => new StorageBufferAttribute(data, 1));
  // sizes[t] = frontier size at step t. A fresh entry per step means nothing
  // ever has to be reset between steps, and the history is free.
  const sizeData = new Uint32Array(maxSteps + 2);
  const sizeAttribute = new StorageBufferAttribute(sizeData, 1);

  const owner = storage(ownerAttribute, "uint", slotCount).toAtomic();
  const ownerReadOnly = storage(ownerAttribute, "uint", slotCount).toReadOnly();
  const frontiers = frontierAttributes.map((attribute) => storage(attribute, "uint", capacity));
  const sizes = storage(sizeAttribute, "uint", maxSteps + 2).toAtomic();
  const step = uniform(0, "uint");

  const makeStep = (from: Node, to: Node) =>
    Fn(() => {
      const size = atomicLoad(sizes.element(step)).toVar();
      If(instanceIndex.lessThan(size), () => {
        const slot = from.element(instanceIndex).toVar();
        const cell = ivec2(
          int(slot.mod(uint(width))).sub(n),
          int(slot.div(uint(width))).sub(n),
        ).toVar();
        // What this frontier cell writes into the cells it claims: its own
        // seed, stamped with this step.
        const stamp = step.add(uint(1)).shiftLeft(uint(SEED_BITS)).toVar();
        const claim = atomicLoad(owner.element(slot)).bitAnd(uint(SEED_MASK)).bitOr(stamp).toVar();
        for (let k = 0; k < 6; k++) {
          // The whole neighbour table of a baked grid, replaced by arithmetic.
          const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
          // Square cells repeat two of their six neighbour slots; skip those.
          If(neighbour.z.equal(1), () => {
            const target = uint(neighbour.x.add(n))
              .add(uint(neighbour.y.add(n)).mul(uint(width)))
              .toVar();
            const current = atomicLoad(owner.element(target)).toVar();
            // Claimable if unowned, or if another seed claimed it during this
            // very step. Cells claimed in earlier steps are left alone.
            If(
              current.equal(uint(0)).or(current.bitAnd(uint(~SEED_MASK >>> 0)).equal(stamp)),
              () => {
                // atomicMax returns what was there before. Exactly one claimer
                // sees 0 and queues the cell. All claims of one step share the
                // same stamp, so the maximum is simply the highest seed number:
                // ties are settled the same way every run, whatever order the
                // GPU happens to execute in.
                const before = atomicMax(owner.element(target), claim).toVar();
                If(before.equal(uint(0)), () => {
                  const index = atomicAdd(sizes.element(step.add(uint(1))), uint(1)).toVar();
                  If(index.lessThan(uint(capacity)), () => {
                    to.element(index).assign(target);
                  });
                });
              },
            );
          });
        }
      });
    })()
      .compute(capacity)
      .setName(`hexFloodStep${level}`);

  const passes = [makeStep(frontiers[0], frontiers[1]), makeStep(frontiers[1], frontiers[0])];

  const background = uniform(new Color("#141a26"));
  const colorNode = Fn(() => {
    const direction = normalize(positionLocal).toVar();
    const uv = octEncode(direction).toVar();
    const footprint = max(length(fwidth(direction)), float(1e-6)).toVar();
    const cell = hexLocateUV(uv, int(level)).toVar();
    const slot = uint(cell.x.add(n)).add(uint(cell.y.add(n)).mul(uint(width)));
    const word = ownerReadOnly.element(slot).toVar();
    const cellOwner = word.bitAnd(uint(SEED_MASK)).toVar();

    // A stable colour per seed from a hash of its number.
    const h = cellOwner.mul(uint(0x9e3779b1)).toVar();
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2c1b3c6d)));
    const seedColor = vec3(
      float(h.bitAnd(uint(255))),
      float(h.shiftRight(uint(8)).bitAnd(uint(255))),
      float(h.shiftRight(uint(16)).bitAnd(uint(255))),
    )
      .div(255)
      .mul(0.75)
      .add(0.2);
    const color = select(cellOwner.greaterThan(uint(0)), seedColor, vec3(background)).toVar();

    // Cell outlines, faded out once cells shrink to a few pixels.
    const cellPixels = float(1 / n).div(footprint);
    const inset = float(1)
      .sub(hexBorderUV(uv, int(level)))
      .div(n);
    const line = float(1).sub(smoothstep(footprint.mul(0.5), footprint, inset));
    color.mulAssign(float(1).sub(line.mul(0.45).mul(smoothstep(float(6), float(18), cellPixels))));

    const light = normalize(vec3(0.5, -0.6, 0.65));
    return color.mul(max(direction.dot(light), float(0)).mul(0.45).add(0.6));
  })();

  let queued = 0;
  let seeds = 1;
  // Last frontier size read back, and the step it was measured at.
  let knownSize = 1;
  let knownStep = 0;
  // How many frontier entries each step was dispatched for.
  const dispatched = new Uint32Array(maxSteps + 1);

  return {
    level,
    bytes: ownerData.byteLength + frontierData[0].byteLength * 2 + sizeData.byteLength,
    colorNode,
    reset(seedSlots) {
      ownerData.fill(0);
      sizeData.fill(0);
      for (let s = 0; s < seedSlots.length; s++) {
        ownerData[seedSlots[s]] = s + 1;
        frontierData[0][s] = seedSlots[s];
      }
      sizeData[0] = seedSlots.length;
      ownerAttribute.needsUpdate = true;
      frontierAttributes[0].needsUpdate = true;
      sizeAttribute.needsUpdate = true;
      queued = 0;
      seeds = Math.max(1, seedSlots.length);
      knownSize = seeds;
      knownStep = 0;
    },
    advance(renderer, count) {
      for (let c = 0; c < count && queued < maxSteps; c++) {
        // The frontier size lives on the GPU, so the dispatch is sized from a
        // bound: each seed's front is a ring that grows by at most 6 cells a
        // step. Doubled for safety; readProgress checks it was never exceeded.
        const bound = 2 * (knownSize + 6 * seeds * (queued - knownStep + 1)) + 64;
        const count = Math.min(capacity, bound);
        dispatched[queued] = count;
        step.value = queued;
        renderer.compute(passes[queued % 2], count);
        queued++;
      }
    },
    async readProgress(renderer) {
      const history = new Uint32Array(await renderer.getArrayBufferAsync(sizeAttribute));
      let filled = 0;
      let peakFrontier = 0;
      let steps = queued;
      let done = false;
      let truncated = false;
      for (let t = 0; t <= queued; t++) {
        const size = history[t];
        if (size === 0) {
          // An empty frontier: the step before it claimed nothing.
          steps = Math.max(0, t - 1);
          done = true;
          break;
        }
        // A frontier bigger than its dispatch would have been cut short.
        if (t < queued && size > dispatched[t]) truncated = true;
        filled += size;
        if (size > peakFrontier) peakFrontier = size;
      }
      knownStep = Math.min(queued, done ? steps : queued);
      knownSize = history[knownStep];
      return { done: done || queued >= maxSteps, steps, filled, peakFrontier, truncated };
    },
    async readOwners(renderer) {
      const words = new Uint32Array(await renderer.getArrayBufferAsync(ownerAttribute));
      for (let w = 0; w < words.length; w++) words[w] &= SEED_MASK;
      return words;
    },
    prime(renderer) {
      // sizes[maxSteps] is always 0, so these two dispatches do nothing except
      // make the renderer upload the buffers reset() just rewrote.
      step.value = maxSteps;
      renderer.compute(passes[0], 1);
      renderer.compute(passes[1], 1);
    },
    queuedSteps: () => queued,
    dispose() {
      for (const pass of passes) pass.dispose();
    },
  };
}

/**
 * Run a fill to completion as fast as possible and time it. Steps are queued
 * in batches; after each batch the frontier history is read back to see
 * whether the fill has finished.
 */
export async function runFloodFill(
  renderer: WebGPURenderer,
  fill: FloodFill,
  seedSlots: Uint32Array,
  batch = 48,
): Promise<FloodResult> {
  fill.reset(seedSlots);
  // Push the fresh buffers to the GPU, and wait, before the clock starts.
  fill.prime(renderer);
  await fill.readProgress(renderer);
  const start = performance.now();
  for (;;) {
    fill.advance(renderer, batch);
    const progress = await fill.readProgress(renderer);
    if (progress.done) {
      return {
        steps: progress.steps,
        filled: progress.filled,
        peakFrontier: progress.peakFrontier,
        ms: performance.now() - start,
        truncated: progress.truncated,
      };
    }
  }
}

/** Canonical `(i, j)` of a slot, for display. */
export function floodCell(slot: number, level: number): [number, number] {
  const n = 2 ** level;
  const width = 2 * n + 1;
  const cell = hexCanonical((slot % width) - n, Math.floor(slot / width) - n, level, [0, 0]);
  return [cell[0], cell[1]];
}
