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
  octDecode,
  octEncode,
} from "@hello-terrain/hex";
import {
  hexBorderUV,
  hexHash as hexHashNode,
  hexLocateUV,
  hexResolution,
  octDecode as octDecodeNode,
  octEncode as octEncodeNode,
} from "@hello-terrain/hex/tsl";
import {
  Break,
  Fn,
  If,
  Loop,
  abs,
  dot,
  float,
  floor,
  fwidth,
  int,
  ivec2,
  length,
  max,
  min,
  mix,
  normalize,
  positionLocal,
  select,
  sign,
  smoothstep,
  storage,
  uint,
  uniform,
  vec2,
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
/**
 * How many consecutive levels one set of highlights may span. The ancestors
 * tool needs the most: a level-10 cell plus its ten ancestors.
 */
export const HIGHLIGHT_LEVELS = 11;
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

/**
 * How far a cell's drawn centre may move, in lattice steps per coordinate,
 * at full jitter (so ±0.20). It must stay small enough that a pixel's nearest
 * jittered centre is one of the six candidates in `jitterCandidates`.
 *
 * The limit is measured rather than derived, against an exhaustive search
 * over points weighted towards poles and seams:
 *
 * - ±0.20: no misses in 6 million points (levels 7, 10 and 12);
 * - ±0.225: 3 misses in 6 million, all at levels 10 and 12;
 * - ±0.25: a few per 400,000 at level 10.
 *
 * A miss is one sliver of pixels drawn as the neighbouring cell, so 0.4 is
 * the largest range that showed none.
 */
const JITTER_RANGE = 0.4;

/**
 * Jittered centre of a cell as a unit direction: the lattice point nudged by
 * a pseudo-random offset taken from the cell's hash. The shader computes the
 * same point from the same hash.
 */
export function jitteredCenter(
  i: number,
  j: number,
  level: number,
  amount: number,
  out: number[],
): number[] {
  const n = 2 ** level;
  const hash = hexHash(i, j, level);
  const scale = JITTER_RANGE * amount;
  const rawU = (i + ((hash & 0xffff) / 65536 - 0.5) * scale) / n;
  const rawV = (j + ((hash >>> 16) / 65536 - 0.5) * scale) / n;
  // Past the outer edge of the square the map folds back on itself.
  const overU = Math.abs(rawU) > 1;
  const overV = Math.abs(rawV) > 1;
  const u = overU ? Math.sign(rawU) * (2 - Math.abs(rawU)) : rawU;
  const v = overV ? Math.sign(rawV) * (2 - Math.abs(rawV)) : rawV;
  octDecode(overV ? -u : u, overU ? -v : v, out);
  return out;
}

/**
 * The six cells whose jittered centre could be nearest to a point: the three
 * corners of the lattice triangle containing it (its triad), plus the far
 * corner of each of the three triangles sharing an edge with that one.
 *
 * Written against the folded lattice so that it is the same handful of
 * integer operations in the shader. Writes six `(i, j)` pairs.
 */
function jitterCandidates(u: number, v: number, level: number, out: Int32Array): void {
  const n = 2 ** level;
  const q = Math.abs(u) * n;
  const r = Math.abs(v) * n;
  const fq = Math.min(Math.floor(q), n - 1);
  const fr = Math.min(Math.floor(r), n - 1);
  const upper = q - fq + (r - fr) >= 1;
  const su = u < 0 ? -1 : 1;
  const sv = v < 0 ? -1 : 1;
  const write = (slot: number, a: number, b: number, signU: number, signV: number) => {
    out[slot * 2] = (b === n ? a : signU * a) | 0;
    out[slot * 2 + 1] = (a === n ? b : signV * b) | 0;
  };
  // The triangle's corners: one on the diagonal, one to the right, one above.
  const cornerA = upper ? fq + 1 : fq;
  const cornerB = upper ? fr + 1 : fr;
  write(0, cornerA, cornerB, su, sv);
  write(1, fq + 1, fr, su, sv);
  write(2, fq, fr + 1, su, sv);
  // Far corner across the diagonal edge: always inside the same quadrant.
  write(3, upper ? fq : fq + 1, upper ? fr : fr + 1, su, sv);
  // Far corners across the other two edges. When that edge lies on an axis or
  // on the folded outer edge, the lattice beyond it is a mirror image, so the
  // far corner is the mirror of the near one: same numbers, one sign flipped.
  const acrossA = upper ? fq + 2 : fq + 1;
  const acrossB = upper ? fr : fr - 1;
  if (acrossB < 0) write(4, fq, fr + 1, su, -sv);
  else if (acrossA > n) write(4, fq, fr + 1, su, -sv);
  else write(4, acrossA, acrossB, su, sv);
  const aboveA = upper ? fq : fq - 1;
  const aboveB = upper ? fr + 2 : fr + 1;
  if (aboveA < 0) write(5, fq + 1, fr, -su, sv);
  else if (aboveB > n) write(5, fq + 1, fr, -su, sv);
  else write(5, aboveA, aboveB, su, sv);
}

/**
 * The cell a direction belongs to when cells are drawn jittered: the cell
 * whose {@link jitteredCenter} is nearest. With `amount` 0 this is plain
 * `hexLocate`. Mirrors `locate` in the shader, so picking matches the picture.
 */
export function locateJittered(
  x: number,
  y: number,
  z: number,
  level: number,
  amount: number,
  out: number[],
): number[] {
  if (amount <= 0) {
    hexLocate(x, y, z, level, out);
    return out;
  }
  const uv = octEncode(x, y, z, [0, 0]);
  const candidates = new Int32Array(12);
  jitterCandidates(uv[0], uv[1], level, candidates);
  const length = Math.hypot(x, y, z);
  const site = [0, 0, 0];
  let best = Number.NEGATIVE_INFINITY;
  for (let n = 0; n < 6; n++) {
    jitteredCenter(candidates[n * 2], candidates[n * 2 + 1], level, amount, site);
    const closeness = (site[0] * x + site[1] * y + site[2] * z) / length;
    if (closeness > best) {
      best = closeness;
      out[0] = candidates[n * 2];
      out[1] = candidates[n * 2 + 1];
    }
  }
  return out;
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
  /** 0 draws the true cells; up to 1 draws them around jittered centres. */
  setJitter: (amount: number) => void;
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
 *
 * "Finds its cell" is `hexLocateUV`, or with jitter on, the nearest of the
 * jittered centres around it. Jitter only changes
 * which pixels are drawn as which cell: the cells themselves, their ids,
 * neighbours and hierarchy are untouched.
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
  const jitter = uniform(float(0));

  const surface = uniform(new Color("#1b2333"));
  const gridLine = uniform(new Color("#5b6b8c"));
  const near = uniform(new Color("#ffd166"));
  const middle = uniform(new Color("#ef476f"));
  const far = uniform(new Color("#5a4fcf"));
  const outline = uniform(new Color("#ffffff"));

  // TSL inlines a plain `Fn` at every call site. These three are called many
  // times each (the locate alone runs six centre lookups, at three sites), so
  // they get a layout, which makes them real shader functions and keeps the
  // generated code small.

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
  }).setLayout({
    name: "hexPlaygroundLookup",
    type: "int",
    inputs: [
      { name: "cell", type: "ivec2" },
      { name: "level", type: "int" },
    ],
  });

  /** Shader twin of {@link jitteredCenter}. */
  const jitteredCenterNode = Fn(([cell, level]: [Node, Node]) => {
    const c = ivec2(cell).toVar();
    const hash = hexHashNode(c, level).toVar();
    const offset = vec2(float(hash.bitAnd(uint(0xffff))), float(hash.shiftRight(uint(16))))
      .div(65536)
      .sub(0.5)
      .mul(jitter.mul(JITTER_RANGE));
    const raw = vec2(c)
      .add(offset)
      .div(float(hexResolution(level)))
      .toVar();
    const overU = abs(raw.x).greaterThan(1);
    const overV = abs(raw.y).greaterThan(1);
    const u = select(overU, sign(raw.x).mul(float(2).sub(abs(raw.x))), raw.x);
    const v = select(overV, sign(raw.y).mul(float(2).sub(abs(raw.y))), raw.y);
    return octDecodeNode(vec2(select(overV, u.negate(), u), select(overU, v.negate(), v)));
  }).setLayout({
    name: "hexPlaygroundJitteredCenter",
    type: "vec3",
    inputs: [
      { name: "cell", type: "ivec2" },
      { name: "level", type: "int" },
    ],
  });

  /**
   * The cell a pixel is drawn as, and how far the pixel is from that cell's
   * border: `vec3(i, j, borderDistance)`, the distance being an angle in
   * radians. (Cell coordinates are exact as floats at the levels used here.)
   */
  const locate = Fn(([uv, direction, level]: [Node, Node, Node]) => {
    const base = hexLocateUV(uv, level).toVar();
    const result = vec3(0).toVar();
    If(jitter.lessThanEqual(0), () => {
      // True cells. hexBorderUV runs 0..1 over about 1 / 2^level radians.
      const inset = float(1).sub(hexBorderUV(uv, level));
      result.assign(vec3(vec2(base), inset.div(float(hexResolution(level)))));
    }).Else(() => {
      // Jittered cells: nearest of six nudged centres (see jitterCandidates),
      // and the distance to the line halfway to the runner-up, which is where
      // the border falls.
      const n = hexResolution(level).toVar();
      const q = abs(uv.x).mul(float(n)).toVar();
      const r = abs(uv.y).mul(float(n)).toVar();
      const fq = min(int(floor(q)), n.sub(1)).toVar();
      const fr = min(int(floor(r)), n.sub(1)).toVar();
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
        select(
          acrossMirrored,
          fold(fq, fr.add(1), su, sv.negate()),
          fold(acrossA, acrossB, su, sv),
        ),
        select(aboveMirrored, fold(fq.add(1), fr, su.negate(), sv), fold(aboveA, aboveB, su, sv)),
      ];

      const nearest = vec3(0).toVar();
      const runnerUp = vec3(0).toVar();
      const nearestCell = ivec2(base).toVar();
      const nearestSquared = float(1e9).toVar();
      const runnerUpSquared = float(1e9).toVar();
      for (const candidate of candidates) {
        const cell = candidate.toVar();
        const site = jitteredCenterNode(cell, level).toVar();
        const toSite = site.sub(direction).toVar();
        const squared = dot(toSite, toSite).toVar();
        If(squared.lessThan(nearestSquared), () => {
          runnerUpSquared.assign(nearestSquared);
          runnerUp.assign(nearest);
          nearestSquared.assign(squared);
          nearest.assign(site);
          nearestCell.assign(cell);
        }).ElseIf(squared.lessThan(runnerUpSquared), () => {
          runnerUpSquared.assign(squared);
          runnerUp.assign(site);
        });
      }
      const borderDistance = runnerUpSquared
        .sub(nearestSquared)
        .div(max(length(runnerUp.sub(nearest)).mul(2), float(1e-9)));
      result.assign(vec3(vec2(nearestCell), borderDistance));
    });
    return result;
  }).setLayout({
    name: "hexPlaygroundLocate",
    type: "vec3",
    inputs: [
      { name: "uv", type: "vec2" },
      { name: "direction", type: "vec3" },
      { name: "level", type: "int" },
    ],
  });

  /**
   * 0..1 line mask of a constant on-screen width. `footprint` is the angle one
   * pixel covers, so `footprint * pixels` is the line's width as an angle.
   */
  const borderLine = (borderDistance: Node, footprint: Node, pixels: number) => {
    const width = footprint.mul(pixels);
    return float(1).sub(smoothstep(width.mul(0.5), width, borderDistance));
  };

  const colorNode = Fn(() => {
    const direction = normalize(positionLocal).toVar();
    const uv = octEncodeNode(direction).toVar();
    // Derivatives must be taken out here, before any branching.
    const footprint = max(length(fwidth(direction)), float(1e-6)).toVar();

    // Background: the grid at the chosen level, each cell faintly tinted by its hash.
    const grid = locate(uv, direction, gridLevel).toVar();
    const gridHash = hexHashNode(ivec2(grid.xy), gridLevel);
    const tint = float(gridHash.bitAnd(uint(255))).div(255);
    const color = vec3(surface).mul(tint.mul(0.5).add(0.75)).toVar();
    color.assign(mix(color, vec3(gridLine), borderLine(grid.z, footprint, 1.5).mul(0.7)));

    // Highlights: the finest level that contains this pixel wins.
    const hit = int(-1).toVar();
    const hitBorder = float(0).toVar();
    // Unrolled on purpose: a fixed run of guarded steps instead of a shader
    // loop. Some GPU back ends compile a loop around these function calls
    // very badly (the software rasteriser used to test this never finished).
    for (let step = 0; step < HIGHLIGHT_LEVELS; step++) {
      const level = minLevel.add(step).toVar();
      If(level.lessThanEqual(maxLevel), () => {
        const found = locate(uv, direction, level).toVar();
        const value = lookup(ivec2(found.xy), level).toVar();
        If(value.greaterThanEqual(0), () => {
          hit.assign(value);
          hitBorder.assign(found.z);
        });
      });
    }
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
      color.assign(mix(color, vec3(surface), borderLine(hitBorder, footprint, 1.5).mul(0.85)));
    });

    // The selected cell, outlined on top of everything.
    If(selectedLevel.greaterThanEqual(0), () => {
      const found = locate(uv, direction, selectedLevel).toVar();
      const cell = ivec2(found.xy);
      If(cell.x.equal(selected.x).and(cell.y.equal(selected.y)), () => {
        color.assign(mix(color, vec3(outline), borderLine(found.z, footprint, 3.5)));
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
    setJitter(amount) {
      jitter.value = Math.min(1, Math.max(0, amount));
    },
  };
}
