import {
  hexCanonical,
  hexCenter,
  hexChildren,
  hexHash,
  hexKey,
  hexLocate,
  hexNeighbors,
  hexParent,
  HEX_MAX_LEVEL,
} from "@hello-terrain/hex";
import {
  hexBorderUV,
  hexHash as hexHashNode,
  hexLocateUV,
  octEncode,
} from "@hello-terrain/hex/tsl";
import {
  Break,
  Fn,
  If,
  Loop,
  float,
  fwidth,
  int,
  ivec2,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  smoothstep,
  storage,
  uint,
  uniform,
  vec3,
} from "three/tsl";
import { Color, StorageBufferAttribute, Vector2 } from "three/webgpu";
import type { Node } from "three/webgpu";

/**
 * The playground highlights a *set of cells*, possibly at several levels:
 * rings of neighbours, a chain of ancestors, a tree of descendants, or the
 * finer cells inside a cell.
 *
 * The CPU works out the set with the library's integer functions and writes
 * it into a small hash table keyed by `hexHash`. The fragment shader then
 * finds each pixel's cell with `hexLocateUV`, hashes it with the same
 * `hexHash`, and looks it up. Nothing but that table crosses over: both sides
 * compute cells and hashes independently and agree.
 */

/** One highlighted cell. `value` drives the gradient (0 = the selected cell). */
export type Highlight = { i: number; j: number; level: number; value: number };

/** Slots in the highlight table (a power of two). 4 x u32 per slot. */
export const HIGHLIGHT_CAPACITY = 4096;
const HIGHLIGHT_MASK = HIGHLIGHT_CAPACITY - 1;
/** Keep the table at most half full so probe sequences stay short. */
export const HIGHLIGHT_LIMIT = HIGHLIGHT_CAPACITY / 2;

export type HighlightTable = {
  /** `[i, j, level + 1, value]` per slot; a zero third word marks an empty slot. */
  data: Uint32Array;
  /** Longest probe sequence, to bound the shader's lookup loop. */
  maxProbe: number;
  count: number;
  minLevel: number;
  maxLevel: number;
  maxValue: number;
};

export function createHighlightTable(): HighlightTable {
  return {
    data: new Uint32Array(HIGHLIGHT_CAPACITY * 4),
    maxProbe: 1,
    count: 0,
    minLevel: 0,
    maxLevel: -1,
    maxValue: 0,
  };
}

/** Replace the table's contents. Cells beyond {@link HIGHLIGHT_LIMIT} are dropped. */
export function fillHighlightTable(table: HighlightTable, highlights: Highlight[]): void {
  const { data } = table;
  data.fill(0);
  table.maxProbe = 1;
  table.count = 0;
  table.minLevel = 0;
  table.maxLevel = -1;
  table.maxValue = 0;
  for (const { i, j, level, value } of highlights) {
    if (table.count >= HIGHLIGHT_LIMIT) break;
    let slot = hexHash(i, j, level) & HIGHLIGHT_MASK;
    let probe = 1;
    while (data[slot * 4 + 2] !== 0) {
      slot = (slot + 1) & HIGHLIGHT_MASK;
      probe++;
    }
    data[slot * 4] = i;
    data[slot * 4 + 1] = j;
    data[slot * 4 + 2] = level + 1;
    data[slot * 4 + 3] = value;
    if (probe > table.maxProbe) table.maxProbe = probe;
    if (table.count === 0 || level < table.minLevel) table.minLevel = level;
    if (level > table.maxLevel) table.maxLevel = level;
    if (value > table.maxValue) table.maxValue = value;
    table.count++;
  }
}

/**
 * Rings of neighbours around a cell: `value` is the number of steps from the
 * centre. A breadth-first walk over `hexNeighbors`, so it crosses poles and
 * seams exactly as the grid does.
 */
export function neighbourRings(i: number, j: number, level: number, radius: number): Highlight[] {
  const start = hexCanonical(i, j, level, [0, 0]);
  const result: Highlight[] = [{ i: start[0], j: start[1], level, value: 0 }];
  const seen = new Set<number>([hexKey(start[0], start[1], level)]);
  const neighbours = new Int32Array(12);
  let frontier = result;
  for (let ring = 1; ring <= radius; ring++) {
    const next: Highlight[] = [];
    for (const cell of frontier) {
      const count = hexNeighbors(cell.i, cell.j, level, neighbours);
      for (let n = 0; n < count; n++) {
        const ni = neighbours[n * 2];
        const nj = neighbours[n * 2 + 1];
        const key = hexKey(ni, nj, level);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ i: ni, j: nj, level, value: ring });
      }
    }
    if (next.length === 0 || result.length + next.length > HIGHLIGHT_LIMIT) break;
    for (const cell of next) result.push(cell);
    frontier = next;
  }
  return result;
}

/** A cell and its ancestors: `value` is the number of generations up. */
export function ancestorChain(i: number, j: number, level: number, depth: number): Highlight[] {
  const cell = hexCanonical(i, j, level, [0, 0]);
  const result: Highlight[] = [{ i: cell[0], j: cell[1], level, value: 0 }];
  for (let up = 1; up <= depth && level - up >= 0; up++) {
    hexParent(cell[0], cell[1], level - up + 1, cell);
    result.push({ i: cell[0], j: cell[1], level: level - up, value: up });
  }
  return result;
}

/** A cell and its descendants: `value` is the number of generations down. */
export function descendantTree(i: number, j: number, level: number, depth: number): Highlight[] {
  const start = hexCanonical(i, j, level, [0, 0]);
  const result: Highlight[] = [{ i: start[0], j: start[1], level, value: 0 }];
  const children = new Int32Array(8);
  let frontier = result;
  for (let down = 1; down <= depth && level + down <= HEX_MAX_LEVEL; down++) {
    const next: Highlight[] = [];
    for (const cell of frontier) {
      const count = hexChildren(cell.i, cell.j, cell.level, children);
      for (let n = 0; n < count; n++) {
        next.push({ i: children[n * 2], j: children[n * 2 + 1], level: level + down, value: down });
      }
    }
    if (result.length + next.length > HIGHLIGHT_LIMIT) break;
    for (const cell of next) result.push(cell);
    frontier = next;
  }
  return result;
}

/**
 * A cell and the finer cells that lie inside it: every cell of the next
 * `depth` levels whose centre `hexLocate`s back to this cell, including the
 * ones centred exactly on its border. `value` is the
 * number of levels down.
 *
 * This is containment by geometry, as opposed to {@link descendantTree},
 * which follows the parent/child tree. The two overlap but are not the same
 * set, because hexagons do not nest.
 */
export function containedCells(i: number, j: number, level: number, depth: number): Highlight[] {
  const start = hexCanonical(i, j, level, [0, 0]);
  const result: Highlight[] = [{ i: start[0], j: start[1], level, value: 0 }];
  const neighbours = new Int32Array(12);
  const centre = [0, 0, 0];
  const owner = [0, 0];
  const middle = hexCenter(start[0], start[1], level, [0, 0, 0]);
  for (let down = 1; down <= depth && level + down <= HEX_MAX_LEVEL; down++) {
    const fine = level + down;
    // Flood outwards from the cell sharing our centre, keeping only cells
    // whose own centre is still inside the selected cell.
    const first = hexCanonical(start[0] * 2 ** down, start[1] * 2 ** down, fine, [0, 0]);
    const found: Highlight[] = [{ i: first[0], j: first[1], level: fine, value: down }];
    const seen = new Set<number>([hexKey(first[0], first[1], fine)]);
    for (let n = 0; n < found.length; n++) {
      const count = hexNeighbors(found[n].i, found[n].j, fine, neighbours);
      for (let k = 0; k < count; k++) {
        const ni = neighbours[k * 2];
        const nj = neighbours[k * 2 + 1];
        const key = hexKey(ni, nj, fine);
        if (seen.has(key)) continue;
        seen.add(key);
        hexCenter(ni, nj, fine, centre);
        // Fine cells on the border have their centre exactly on it, where
        // rounding would decide at random. Nudge the centre a hair towards
        // the selected cell so border cells are consistently counted as in.
        const nudge = 0.02 / 2 ** down;
        hexLocate(
          centre[0] + (middle[0] - centre[0]) * nudge,
          centre[1] + (middle[1] - centre[1]) * nudge,
          centre[2] + (middle[2] - centre[2]) * nudge,
          level,
          owner,
        );
        if (owner[0] === start[0] && owner[1] === start[1]) {
          found.push({ i: ni, j: nj, level: fine, value: down });
        }
      }
    }
    if (result.length + found.length > HIGHLIGHT_LIMIT) break;
    for (const cell of found) result.push(cell);
  }
  return result;
}

export type PlaygroundNodes = {
  /** Assign to a material's `colorNode`. */
  colorNode: Node;
  /** Copy a filled table to the GPU and point the shader at it. */
  upload: (table: HighlightTable) => void;
  /** The level whose cells are drawn as the background grid. */
  setGridLevel: (level: number) => void;
  /** The outlined cell, or null for none. */
  setSelected: (cell: { i: number; j: number; level: number } | null) => void;
};

/**
 * Per-pixel hex rendering for a unit sphere centred on the origin.
 *
 * Each fragment:
 * 1. maps its position to the square once (`octEncode`);
 * 2. draws the background grid at the grid level;
 * 3. for every level present in the highlight table, finds its cell at that
 *    level and looks it up, keeping the finest hit;
 * 4. outlines the selected cell.
 */
export function createPlaygroundNodes(): PlaygroundNodes {
  const gpuTable = new Uint32Array(HIGHLIGHT_CAPACITY * 4);
  const attribute = new StorageBufferAttribute(gpuTable, 1);
  const table = storage(attribute, "uint", gpuTable.length)
    .toReadOnly()
    .setName("hexPlaygroundTable");

  const gridLevel = uniform(int(3));
  const minLevel = uniform(int(0));
  const maxLevel = uniform(int(-1));
  const maxValue = uniform(float(1));
  const maxProbe = uniform(int(1));
  const selected = uniform(new Vector2(0, 0), "ivec2");
  const selectedLevel = uniform(int(-1));

  const surface = uniform(new Color("#1b2333"));
  const gridLine = uniform(new Color("#5b6b8c"));
  const near = uniform(new Color("#ffd166"));
  const middle = uniform(new Color("#ef476f"));
  const far = uniform(new Color("#5a4fcf"));
  const outline = uniform(new Color("#ffffff"));

  /** Highlight value of a cell, or -1 when it is not in the table. */
  const lookup = Fn(([cell, level]: [Node, Node]) => {
    const c = ivec2(cell).toVar();
    const tag = int(level).add(1).toVar();
    const slot = hexHashNode(c, level).bitAnd(uint(HIGHLIGHT_MASK)).toVar();
    const value = int(-1).toVar();
    Loop({ start: int(0), end: maxProbe, type: "int", condition: "<", name: "probe" }, () => {
      const base = int(slot).mul(4).toVar();
      const stored = table.element(base.add(2)).toVar();
      If(stored.equal(uint(0)), () => {
        Break();
      });
      If(
        int(stored)
          .equal(tag)
          // Signed comparison: see the note in @hello-terrain/hex's grid lookup.
          .and(int(table.element(base)).equal(c.x))
          .and(int(table.element(base.add(1))).equal(c.y)),
        () => {
          value.assign(int(table.element(base.add(3))));
          Break();
        },
      );
      slot.assign(slot.add(uint(1)).bitAnd(uint(HIGHLIGHT_MASK)));
    });
    return value;
  });

  /**
   * 0..1 line mask with a roughly constant on-screen width, from a 0..1 border
   * value at `level`. `footprint` is the angle one pixel covers; the border
   * value changes by about `2^level` per radian, so their product is the
   * border change per pixel. (Taking `fwidth` of the border itself is not
   * allowed inside the branches below, and `fwidth` of the square coordinate
   * would spike where the map folds.)
   */
  const borderLine = (border: Node, level: Node, footprint: Node, pixels: number) => {
    const width = footprint.mul(float(int(1).shiftLeft(int(level)))).mul(pixels);
    return float(1).sub(smoothstep(width.mul(0.5), width, float(1).sub(border)));
  };

  const colorNode = Fn(() => {
    const direction = normalize(positionLocal).toVar();
    const uv = octEncode(direction).toVar();
    const footprint = max(length(fwidth(direction)), float(1e-6)).toVar();

    // Background: the grid at the chosen level, each cell faintly tinted by its hash.
    const gridCell = hexLocateUV(uv, gridLevel).toVar();
    const gridHash = hexHashNode(gridCell, gridLevel);
    const tint = float(gridHash.bitAnd(uint(255))).div(255);
    const color = vec3(surface).mul(tint.mul(0.5).add(0.75)).toVar();
    color.assign(
      mix(
        color,
        vec3(gridLine),
        borderLine(hexBorderUV(uv, gridLevel), gridLevel, footprint, 1.5).mul(0.7),
      ),
    );

    // Highlights: the finest level that contains this pixel wins.
    const hit = int(-1).toVar();
    const hitLevel = int(0).toVar();
    const hitBorder = float(0).toVar();
    Loop(
      {
        start: minLevel,
        end: maxLevel.add(1),
        type: "int",
        condition: "<",
        name: "highlightLevel",
      },
      ((loop: Record<string, Node>) => {
        const level = loop.highlightLevel;
        const value = lookup(hexLocateUV(uv, level), level).toVar();
        If(value.greaterThanEqual(0), () => {
          hit.assign(value);
          hitLevel.assign(level);
          hitBorder.assign(hexBorderUV(uv, level));
        });
      }) as never,
    );
    If(hit.greaterThanEqual(0), () => {
      const t = float(hit)
        .div(max(maxValue, float(1)))
        .toVar();
      const ramp = mix(
        mix(vec3(near), vec3(middle), smoothstep(float(0), float(0.5), t)),
        vec3(far),
        smoothstep(float(0.5), float(1), t),
      );
      color.assign(mix(color, ramp, mix(float(0.95), float(0.7), t)));
      color.assign(
        mix(color, vec3(surface), borderLine(hitBorder, hitLevel, footprint, 1.5).mul(0.85)),
      );
    });

    // The selected cell, outlined on top of everything.
    If(selectedLevel.greaterThanEqual(0), () => {
      const cell = hexLocateUV(uv, selectedLevel).toVar();
      If(cell.x.equal(selected.x).and(cell.y.equal(selected.y)), () => {
        color.assign(
          mix(
            color,
            vec3(outline),
            borderLine(hexBorderUV(uv, selectedLevel), selectedLevel, footprint, 3.5),
          ),
        );
      });
    });

    // Soft shading so the sphere reads as round without hiding the colours.
    const light = normalize(vec3(0.5, -0.6, 0.65));
    const shade = max(direction.dot(light), float(0)).mul(0.45).add(0.6);
    return color.mul(shade);
  })();

  return {
    colorNode,
    upload(source) {
      gpuTable.set(source.data);
      attribute.needsUpdate = true;
      minLevel.value = source.minLevel;
      maxLevel.value = source.maxLevel;
      maxValue.value = Math.max(1, source.maxValue);
      maxProbe.value = source.maxProbe;
    },
    setGridLevel(level) {
      gridLevel.value = level;
    },
    setSelected(cell) {
      if (cell) {
        selected.value.set(cell.i, cell.j);
        selectedLevel.value = cell.level;
      } else {
        selectedLevel.value = -1;
      }
    },
  };
}
