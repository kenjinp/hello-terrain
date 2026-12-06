import { hexCanonical, hexNeighbors } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import type { Clock } from "../types";
import type { World } from "../world";

/** How often the plates are looked over for pieces adrift, in million years. */
const EVERY_MYR = 20;
/** A piece larger than this share of the planet is left alone: it is a plate in the making. */
const LARGEST_PIECE = 0.02;

/**
 * Pieces: a plate is one piece of lithosphere.
 *
 * Rifts, collisions and ragged trenches leave bits of a plate cut off from
 * the rest of it, lying inside another plate. Here such a bit would go on
 * turning with the plate it came from, sailing through its new surroundings
 * as an island of its own. On Earth nothing drives a fragment like that:
 * it has no ridge and no slab, it is welded to the plate around it within a
 * few million years, and from then on it rides with that plate. Terranes,
 * microcontinents and captured slivers of sea floor are all this.
 *
 * So every twenty million years the plates are read back and each plate's
 * cells are sorted into connected pieces. Every piece but a plate's largest
 * is handed, crust and all, to the plate it shares the most boundary with
 * (`systems/capturePieces.ts`). Nothing moves and no rock changes: only
 * which plate carries it.
 *
 * Returns how many cells changed hands.
 */
export async function captureStrayPieces(
  world: World,
  renderer: WebGPURenderer,
  capturePass: unknown,
  clock: Clock,
): Promise<number> {
  if (clock.time < clock.nextTidy) return 0;
  clock.nextTidy = clock.time + EVERY_MYR;
  const began = performance.now();
  clock.tidies++;
  const rest = new Float32Array(await renderer.getArrayBufferAsync(world.rest.attributes[0]));
  const { slotCount } = world;
  const next = neighbourTable(world);
  // Read once into whole numbers: this is looked up some thirty million times at level 9.
  const plateIds = new Int16Array(slotCount);
  for (let slot = 0; slot < slotCount; slot++) plateIds[slot] = Math.round(rest[slot * 4 + 3]);
  const plateOf = (slot: number) => plateIds[slot];

  // Join neighbouring cells of the same plate.
  const parent = new Int32Array(slotCount);
  for (let slot = 0; slot < slotCount; slot++) parent[slot] = slot;
  const find = (a: number) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  for (let slot = 0; slot < slotCount; slot++) {
    const plate = plateOf(slot);
    if (plate < 1) continue;
    for (let k = 0; k < 6; k++) {
      const other = next[slot * 6 + k];
      if (other > slot && plateOf(other) === plate) {
        const a = find(slot);
        const b = find(other);
        if (a !== b) parent[a] = b;
      }
    }
  }
  const size = new Int32Array(slotCount);
  const largest = new Map<number, number>();
  for (let slot = 0; slot < slotCount; slot++) {
    if (plateOf(slot) < 1) continue;
    size[find(slot)]++;
  }
  for (let slot = 0; slot < slotCount; slot++) {
    if (size[slot] === 0) continue;
    const plate = plateOf(slot);
    if (size[slot] > size[largest.get(plate) ?? slot] || !largest.has(plate))
      largest.set(plate, slot);
  }

  // For each piece that is not its plate's main body: who it touches most.
  const limit = world.cellCount * LARGEST_PIECE;
  const contact = new Map<number, Map<number, number>>();
  for (let slot = 0; slot < slotCount; slot++) {
    const plate = plateOf(slot);
    if (plate < 1) continue;
    const piece = find(slot);
    if (piece === largest.get(plate) || size[piece] > limit) continue;
    let touching = contact.get(piece);
    if (!touching) {
      touching = new Map();
      contact.set(piece, touching);
    }
    for (let k = 0; k < 6; k++) {
      const other = next[slot * 6 + k];
      if (other < 0) continue;
      const theirs = plateOf(other);
      // Only a plate's main body can take a piece in, or two strays would swap for ever.
      if (theirs < 1 || theirs === plate || find(other) !== largest.get(theirs)) continue;
      touching.set(theirs, (touching.get(theirs) ?? 0) + 1);
    }
  }
  const joins = new Map<number, number>();
  for (const [piece, touching] of contact) {
    let best = 0;
    let most = 0;
    for (const [plate, count] of touching) {
      if (count > most) {
        most = count;
        best = plate;
      }
    }
    if (best > 0) joins.set(piece, best);
  }
  if (joins.size === 0) {
    clock.tidyMs += performance.now() - began;
    return 0;
  }

  const capture = world.capture.data;
  capture.fill(0);
  let moved = 0;
  for (let slot = 0; slot < slotCount; slot++) {
    if (plateOf(slot) < 1) continue;
    const to = joins.get(find(slot));
    if (to === undefined) continue;
    capture[slot] = to;
    moved++;
  }
  world.capture.attribute.needsUpdate = true;
  renderer.compute(capturePass as never);
  clock.tidyMs += performance.now() - began;
  return moved;
}

/** Each cell's neighbours as slots, six to a cell and -1 where there is none. Worked out once. */
function neighbourTable(world: World): Int32Array {
  if (world.capture.neighbours) return world.capture.neighbours;
  const { level, n, width, slotCount } = world;
  const table = new Int32Array(slotCount * 6).fill(-1);
  const around = new Int32Array(12);
  const cell = [0, 0];
  for (let slot = 0; slot < slotCount; slot++) {
    const i = (slot % width) - n;
    const j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, cell);
    if (cell[0] !== i || cell[1] !== j) continue;
    const count = hexNeighbors(i, j, level, around);
    for (let k = 0; k < count; k++) {
      hexCanonical(around[k * 2], around[k * 2 + 1], level, cell);
      table[slot * 6 + k] = cell[0] + n + (cell[1] + n) * width;
    }
  }
  world.capture.neighbours = table;
  return table;
}
