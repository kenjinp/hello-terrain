import { buildHexGrid, HEX_TRIAD_REACH, hexSpacing, type HexGrid } from "@hello-terrain/hex";
import {
  hexBorderUV,
  hexHash,
  hexLocateUV,
  hexResolution,
  hexTriadUV,
  octDecode,
  octEncode,
  type HexGridNodes,
} from "@hello-terrain/hex/tsl";
import { isSkirtVertex, type ElevationCallback } from "@hello-terrain/three";
import {
  abs,
  array,
  dot,
  exp,
  float,
  Fn,
  If,
  int,
  Loop,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  pow,
  select,
  sign,
  smoothstep,
  sqrt,
  uint,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { fbm } from "./planetNoise";

/** Mean lunar radius in metres. */
export const MOON_RADIUS = 1_737_400;

/**
 * The elevation callback returns a normalized height that the library
 * multiplies by `elevationScale`; craters are modelled in metres and divided
 * by this. Deepest basins are ~6 km below the datum, tallest rims ~3 km above.
 */
export const MOON_ELEVATION_SCALE = 8_000;

/**
 * A crater influences the terrain out to this many crater radii (the bowl
 * ends at 1, the ejecta blanket fades to nothing here).
 */
export const CRATER_INFLUENCE = 2.2;

/**
 * How many overlapping craters a single vertex resolves against each other.
 * On the rare vertex covered by more than this many, the largest are resolved
 * and the smallest extras are simply added on top.
 */
export const CRATER_MAX_OVERLAP = 12;

/** Largest finest-level the float32 compute pass can resolve reliably. */
export const CRATER_MAX_GRID_LEVEL = 16;

export type CraterSite = { name: string; direction: [number, number, number] };

/**
 * Places with a dense field of small craters, so there is something to see at
 * ground level. They sit on the awkward spots of the grid on purpose: both
 * poles and an equatorial square cell (the 3 kinds of 4-neighbour cell), an
 * octant seam, and one unremarkable location.
 */
export const CRATER_SITES: CraterSite[] = [
  { name: "North pole", direction: [0, 0, 1] },
  { name: "South pole", direction: [0, 0, -1] },
  { name: "Equatorial square cell (+X)", direction: [1, 0, 0] },
  { name: "Octant seam", direction: [0, Math.SQRT1_2, Math.SQRT1_2] },
  { name: "Open plain", direction: [0.62, 0.48, 0.62] },
];

export type CraterFieldParams = {
  count: number;
  seed: number;
  /** Smallest / largest crater radius in metres. */
  minRadius: number;
  maxRadius: number;
  /** Cumulative size-frequency slope: N(>r) ∝ r^-exponent. */
  sizeExponent: number;
  /** Fraction of craters packed into the dense fields at {@link CRATER_SITES}. */
  fieldFraction: number;
  /** Gaussian radius of each dense field, in metres. */
  fieldRadius: number;
};

export type CraterField = {
  grid: HexGrid;
  /** Time spent generating craters and building the grid, in milliseconds. */
  generateMs: number;
  buildMs: number;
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

/**
 * Scatter craters over the Moon and index them in a hex grid.
 *
 * Each crater is `[x, y, z, reach]`: a unit direction and the angle (radians)
 * out to which it changes the terrain. The grid files every crater in a hex
 * cell whose size matches its reach, so a vertex only ever looks at the
 * handful of craters around it — at every scale from basins to boulders.
 */
export function createCraterField(params: CraterFieldParams): CraterField {
  const startGenerate = performance.now();
  const random = mulberry32(params.seed);
  const craters = new Float32Array(params.count * 4);
  const sizeRatio = (params.minRadius / params.maxRadius) ** params.sizeExponent;
  const inverseExponent = -1 / params.sizeExponent;
  // Dense fields only get craters small enough to fit inside them.
  const fieldMaxRadius = Math.max(
    params.minRadius * 2,
    Math.min(params.maxRadius, params.fieldRadius * 0.05),
  );
  const fieldSizeRatio = (params.minRadius / fieldMaxRadius) ** params.sizeExponent;
  const fieldSpread = params.fieldRadius / MOON_RADIUS;

  for (let n = 0; n < params.count; n++) {
    const o = n * 4;
    let x: number;
    let y: number;
    let z: number;
    let radius: number;
    if (random() < params.fieldFraction) {
      const site = CRATER_SITES[n % CRATER_SITES.length].direction;
      // Gaussian offset (Box-Muller) around the site, then back onto the sphere.
      const g = Math.sqrt(-2 * Math.log(1 - random())) * fieldSpread;
      const angle = random() * Math.PI * 2;
      const ox = g * Math.cos(angle);
      const oy = g * Math.sin(angle);
      // Tangent frame at the site: u = site × ref, w = site × u.
      const polar = Math.abs(site[2]) > 0.9;
      let ux = polar ? 0 : site[1];
      let uy = polar ? site[2] : -site[0];
      let uz = polar ? -site[1] : 0;
      const ul = Math.hypot(ux, uy, uz);
      ux /= ul;
      uy /= ul;
      uz /= ul;
      const wx = site[1] * uz - site[2] * uy;
      const wy = site[2] * ux - site[0] * uz;
      const wz = site[0] * uy - site[1] * ux;
      x = site[0] + ux * ox + wx * oy;
      y = site[1] + uy * ox + wy * oy;
      z = site[2] + uz * ox + wz * oy;
      radius = params.minRadius * (1 - random() * (1 - fieldSizeRatio)) ** inverseExponent;
    } else {
      z = random() * 2 - 1;
      const phi = random() * Math.PI * 2;
      const s = Math.sqrt(1 - z * z);
      x = s * Math.cos(phi);
      y = s * Math.sin(phi);
      radius = params.minRadius * (1 - random() * (1 - sizeRatio)) ** inverseExponent;
    }
    const length = Math.hypot(x, y, z);
    craters[o] = x / length;
    craters[o + 1] = y / length;
    craters[o + 2] = z / length;
    craters[o + 3] = (radius * CRATER_INFLUENCE) / MOON_RADIUS;
  }
  const startBuild = performance.now();
  const grid = buildHexGrid(craters, { maxLevel: CRATER_MAX_GRID_LEVEL });
  const end = performance.now();
  return { grid, generateMs: startBuild - startGenerate, buildMs: end - startBuild };
}

/**
 * Fill craters are generated by the grid itself, so they need no ejecta
 * budget from a stored reach; a shorter blanket lets them be larger relative
 * to their cell, which is what gives the fill its coverage.
 */
export const FILL_INFLUENCE = 1.5;

/** Finest grid level the fill uses (float32 limit of the compute pass). */
export const FILL_MAX_LEVEL = 16;

/** Largest crater radius (radians) that fits a grid level for a given influence. */
function largestRadiusAtLevel(level: number, influence: number): number {
  return (HEX_TRIAD_REACH * hexSpacing(level)) / influence;
}

/**
 * Coarsest grid level whose fill craters are no larger than `maxRadius`
 * metres: the fill takes over where the catalogue stops.
 */
export function fillFirstLevel(maxRadius: number): number {
  const level = Math.round(
    Math.log2((largestRadiusAtLevel(0, FILL_INFLUENCE) * MOON_RADIUS) / maxRadius),
  );
  return Math.min(FILL_MAX_LEVEL, Math.max(0, level));
}

/**
 * How many grid levels beyond its own quadtree level a terrain tile should
 * read. Craters much smaller than the tile's vertex spacing cannot be
 * represented by its mesh, so their levels are skipped entirely — this is
 * what keeps the cost flat from orbit to the surface.
 *
 * Both ladders halve per level, so the offset is a constant: a grid level
 * `L` holds craters up to `HEX_TRIAD_REACH * hexSpacing(L) / influence` in
 * radius, and a tile at quadtree level `T` has `(π/2) / 2^T / segments`
 * between vertices.
 */
export function craterLevelOffset(
  innerTileSegments: number,
  influence = CRATER_INFLUENCE,
  minSamplesAcross = 1.5,
): number {
  const vertexSpacingAtLevel0 = Math.PI / 2 / innerTileSegments;
  const smallestUsefulRadius = (vertexSpacingAtLevel0 * minSamplesAcross) / 2;
  return Math.floor(Math.log2(largestRadiusAtLevel(0, influence) / smallestUsefulRadius));
}

/** One more round of integer mixing: a fresh 32 random bits from a hash. */
const rehash = Fn(([value]: [Node]) => {
  const h = uint(value).mul(uint(0x9e3779b1)).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2c1b3c6d)));
  h.assign(h.bitXor(h.shiftRight(uint(13))));
  return h;
});

/** Top 24 bits of a hash as a float in [0, 1). */
function unitFloat(hash: Node): Node {
  return float(uint(hash).shiftRight(uint(8))).div(16777216);
}

export type CraterElevationParams = {
  grid: HexGridNodes;
  innerTileSegments: number;
  /** Extra grid levels to read (+) or skip (-) relative to the automatic choice. */
  detailBias: number;
  /** Height of the broad highland/lowland undulation, in metres. */
  baseRelief: number;
  /** Smallest catalogued crater radius in metres; the fill starts below it. */
  catalogueMinRadius: number;
  /** Average fill craters per hex cell per level (0 disables the fill). */
  fillDensity: number;
};

/**
 * Lunar elevation: a gentle large-scale undulation plus every crater that
 * covers the vertex. Craters come from two sources that share one code path:
 *
 * - **The catalogue**: a million stored craters, found through the hash
 *   grid. Only the lookup knows there are a million; a vertex sees a few.
 * - **The fill**: below the catalogue's smallest size, every hex cell of
 *   every finer level *is* a few craters. Their position, size and age are
 *   derived from `hexHash(cell, level)`, so nothing is stored and the
 *   surface is covered everywhere, at every scale down to the mesh limit.
 *
 * Craters overlap the way impacts do. Each has an age, and a younger crater
 * wipes out what an older one left inside its rim:
 *
 * - a young crater cutting an old one of similar size removes the old rim and
 *   floor where they overlap, leaving a clean bowl and a truncated neighbour;
 * - a large young crater erases the small old craters it lands on entirely;
 * - a small young crater does **not** erase the big old basin it sits in — it
 *   is just a pit in that basin's floor;
 * - ejecta thins out past the rim, so it softens rather than deletes what it
 *   buries.
 */
export function createCraterElevation(params: CraterElevationParams): ElevationCallback {
  const catalogueOffset = craterLevelOffset(params.innerTileSegments) + params.detailBias;
  const fillOffset =
    craterLevelOffset(params.innerTileSegments, FILL_INFLUENCE) + params.detailBias;
  const fillStart = fillFirstLevel(params.catalogueMinRadius);
  const fillSlots = Math.ceil(params.fillDensity);
  // hexSpacing(L) = spacingScale / sqrt(4N² + 2); see `hexSpacing`.
  const spacingScale = Math.sqrt((8 * Math.PI) / Math.sqrt(3));

  return ({ worldPosition, tileLevel }) => {
    const direction = normalize(worldPosition).toVar();
    const height = float(0).toVar();
    // Angle between neighbouring vertices of this tile. Craters fade in
    // between 1.5 and 4 vertices across, so a coarse tile never draws one as
    // a jagged 2-vertex spike.
    const vertexSpacing = float(Math.PI / 2 / params.innerTileSegments)
      .div(pow(float(2), float(tileLevel)))
      .toVar();

    // Craters covering this vertex, as (age, erase, radius, relief).
    const overlaps = array("vec4", CRATER_MAX_OVERLAP).toVar();
    const overlapCount = int(0).toVar();

    /**
     * Consider one crater: `centre` direction, `radiusAngle` (rim radius in
     * radians), ejecta out to `influence` radii, `age` in [0, 1) with 1 the
     * youngest.
     */
    const addCrater = (centre: Node, radiusAngle: Node, influence: number, age: Node) => {
      const offset = centre.sub(direction).toVar();
      const distanceSquared = dot(offset, offset).toVar();
      const reach = radiusAngle.mul(influence).toVar();
      If(distanceSquared.lessThan(reach.mul(reach)), () => {
        // t = distance in crater radii: 0 centre, 1 rim, `influence` edge of ejecta.
        const t = sqrt(distanceSquared).div(radiusAngle).toVar();
        const radius = radiusAngle.mul(MOON_RADIUS).toVar();
        const diameterKm = radius.mul(0.002).toVar();
        // Pike's depth/diameter relations: simple bowls are 1/5 as deep as
        // they are wide; past ~15 km craters collapse into shallow, flat
        // "complex" craters. min() joins the two regimes continuously.
        const depth = min(radius.mul(0.4), pow(diameterKm, float(0.301)).mul(1044)).toVar();
        const rim = min(radius.mul(0.072), pow(diameterKm, float(0.399)).mul(236)).toVar();
        const complex = smoothstep(float(7_500), float(30_000), radius).toVar();

        // Inside: parabolic bowl, flattening into a floor for complex craters,
        // which also grow a central peak.
        const floorPower = mix(float(2), float(8), complex);
        const bowl = rim.sub(depth.mul(float(1).sub(pow(min(t, float(1)), floorPower))));
        const peak = depth
          .mul(0.3)
          .mul(complex)
          .mul(exp(t.mul(t).mul(-60)));
        // Outside: ejecta falling off as r^-3, windowed to reach exactly zero.
        const outside = max(t, float(1)).toVar();
        const fade = float(1)
          .sub(outside.sub(1).div(influence - 1))
          .toVar();
        const ejecta = rim.div(outside.mul(outside).mul(outside)).mul(fade.mul(fade));

        // Older craters are softer and shallower.
        const freshness = mix(float(0.35), float(1), age);
        const resolved = smoothstep(
          float(1.5),
          float(4),
          radiusAngle.mul(2).div(vertexSpacing),
        ).toVar();
        const profile = select(t.lessThan(1), bowl.add(peak), ejecta)
          .mul(freshness)
          .mul(resolved)
          .toVar();
        // How completely this crater overwrites older terrain here: all of
        // it inside the rim, fading out across the thick inner ejecta.
        const erase = float(1)
          .sub(smoothstep(float(0.95), float(1.3), t))
          .mul(resolved);

        const entry = vec4(age, erase, radius, profile).toVar();
        If(overlapCount.lessThan(CRATER_MAX_OVERLAP), () => {
          overlaps.element(overlapCount).assign(entry);
          overlapCount.addAssign(1);
        }).Else(() => {
          // Full: keep the largest craters and add the smallest one plainly.
          // "The N largest" is the same set whatever order the craters
          // arrived in, so neighbouring vertices always agree.
          const smallest = int(0).toVar();
          const smallestRadius = overlaps.element(int(0)).z.toVar();
          Loop(
            {
              start: int(1),
              end: int(CRATER_MAX_OVERLAP),
              type: "int",
              condition: "<",
              name: "slot",
            },
            ((loop: Record<string, Node>) => {
              const slotRadius = overlaps.element(loop.slot).z.toVar();
              If(slotRadius.lessThan(smallestRadius), () => {
                smallestRadius.assign(slotRadius);
                smallest.assign(loop.slot);
              });
            }) as never,
          );
          If(radius.greaterThan(smallestRadius), () => {
            height.addAssign(overlaps.element(smallest).w);
            overlaps.element(smallest).assign(entry);
          }).Else(() => {
            height.addAssign(profile);
          });
        });
      });
    };

    // 1. The catalogue: stored craters, through the hash grid.
    params.grid.forEachNear(
      direction,
      (crater, index) => {
        addCrater(
          crater.xyz,
          crater.w.div(CRATER_INFLUENCE),
          CRATER_INFLUENCE,
          unitFloat(rehash(index)),
        );
      },
      { finestLevel: int(tileLevel).add(catalogueOffset) },
    );

    // 2. The fill: craters generated from the cells themselves.
    if (fillSlots > 0) {
      const uv = octEncode(direction).toVar();
      const fillEnd = min(int(tileLevel).add(fillOffset), int(FILL_MAX_LEVEL)).add(1).toVar();
      Loop(
        { start: int(fillStart), end: fillEnd, type: "int", condition: "<", name: "fillLevel" },
        ((levelLoop: Record<string, Node>) => {
          const level = levelLoop.fillLevel;
          const resolution = float(hexResolution(level)).toVar();
          // Largest rim radius that keeps the 3-cell triad query exact.
          const largestRadius = float((HEX_TRIAD_REACH * spacingScale) / FILL_INFLUENCE)
            .div(sqrt(resolution.mul(resolution).mul(4).add(2)))
            .toVar();
          const triad = hexTriadUV(uv, level);
          Loop({ start: int(0), end: int(3), type: "int", condition: "<", name: "fillCorner" }, ((
            cornerLoop: Record<string, Node>,
          ) => {
            const corner = cornerLoop.fillCorner;
            const cell = select(
              corner.equal(0),
              triad.a,
              select(corner.equal(1), triad.b, triad.c),
            ).toVar();
            const cellHash = hexHash(cell, level).toVar();
            for (let slot = 0; slot < fillSlots; slot++) {
              const h1 = rehash(cellHash.add(uint(slot * 0x632be5ab + 1))).toVar();
              const h2 = rehash(h1).toVar();
              const h3 = rehash(h2).toVar();
              // A fractional density keeps the last slot only some of the time.
              const chance = Math.min(1, params.fillDensity - slot);
              If(unitFloat(h3).lessThan(chance), () => {
                // Centre: the cell centre nudged by up to 1/3 of a lattice
                // step, which always stays inside the cell.
                const jitter = vec2(float(h1.bitAnd(uint(0xffff))), float(h1.shiftRight(uint(16))))
                  .div(65536)
                  .sub(0.5)
                  .mul(2 / 3);
                const raw = vec2(cell).add(jitter).div(resolution).toVar();
                // Past the outer edge of the square the map folds back on itself.
                const overU = abs(raw.x).greaterThan(1);
                const overV = abs(raw.y).greaterThan(1);
                const u = select(overU, sign(raw.x).mul(float(2).sub(abs(raw.x))), raw.x);
                const v = select(overV, sign(raw.y).mul(float(2).sub(abs(raw.y))), raw.y);
                const centre = octDecode(
                  vec2(select(overV, u.negate(), u), select(overU, v.negate(), v)),
                );
                // Sizes span one octave per level with N(>r) ∝ r^-2, so the
                // fill continues the catalogue's distribution.
                const sizeRandom = float(h2.bitAnd(uint(0xffff))).div(65536);
                const radiusAngle = largestRadius
                  .mul(0.5)
                  .div(sqrt(float(1).sub(sizeRandom.mul(0.75))));
                const age = float(h2.shiftRight(uint(16))).div(65536);
                addCrater(centre, radiusAngle, FILL_INFLUENCE, age);
              });
            }
          }) as never);
        }) as never,
      );
    }

    // Resolve the overlaps: each crater's relief survives only where no
    // younger crater of comparable or larger size has overwritten it. The
    // result does not depend on the order the craters arrived in.
    Loop({ start: int(0), end: overlapCount, type: "int", condition: "<", name: "older" }, ((
      outer: Record<string, Node>,
    ) => {
      const mine = overlaps.element(outer.older).toVar();
      const survives = float(1).toVar();
      Loop({ start: int(0), end: overlapCount, type: "int", condition: "<", name: "younger" }, ((
        inner: Record<string, Node>,
      ) => {
        const other = overlaps.element(inner.younger).toVar();
        // 0 for a crater under ~1/3 of this one's size (a pit in its
        // floor), 1 from ~2/3 upwards (a peer or bigger: it wins).
        const dominance = smoothstep(float(0.3), float(0.7), other.z.div(mine.z));
        const isYounger = select(other.x.greaterThan(mine.x), float(1), float(0));
        survives.mulAssign(float(1).sub(other.y.mul(dominance).mul(isYounger)));
      }) as never);
      height.addAssign(mine.w.mul(survives));
    }) as never);

    const undulation = fbm(direction.mul(2.5)).sub(0.5).mul(params.baseRelief);
    return height.add(undulation).div(MOON_ELEVATION_SCALE);
  };
}

export type MoonColorParams = {
  skirtScale: number;
  innerTileSegments: number;
  /** `uniform(int)`: hex level drawn by the overlay. */
  overlayLevel: Node;
  /** `uniform(float)`: 0 hides the overlay, 1 shows it. */
  overlayStrength: Node;
};

/**
 * Regolith colour, with an optional overlay that draws the hex grid itself.
 *
 * The overlay runs the library **per fragment**: every pixel maps its world
 * position to a cell with `hexLocateUV`, tints it by `hexHash` and outlines
 * it with `hexBorderUV` — no textures, just arithmetic.
 */
export function createMoonColorNode(params: MoonColorParams) {
  // Elevation is recovered in the vertex stage (see `skirtAwareElevation` in
  // earthTerrain.ts for why): subtracting two ~1.7e6 m float32 values per
  // fragment would flicker.
  const rawElevation = positionWorld.length().sub(float(MOON_RADIUS));
  const elevation = varying(
    select(
      isSkirtVertex(params.innerTileSegments),
      rawElevation.add(float(params.skirtScale)),
      rawElevation,
    ),
  );

  return Fn(() => {
    const lowland = vec3(0.2, 0.2, 0.21);
    const highland = vec3(0.62, 0.61, 0.59);
    const regolith = mix(lowland, highland, smoothstep(float(-3000), float(1500), elevation));
    const color = vec3(regolith).toVar();

    If(float(params.overlayStrength).greaterThan(0.001), () => {
      const uv = octEncode(positionWorld).toVar();
      const level = int(params.overlayLevel);
      const cell = hexLocateUV(uv, level).toVar();
      const hash = hexHash(cell, level).toVar();
      const tint = vec3(
        float(hash.bitAnd(uint(255))),
        float(hash.shiftRight(uint(8)).bitAnd(uint(255))),
        float(hash.shiftRight(uint(16)).bitAnd(uint(255))),
      ).div(255);
      const edge = smoothstep(float(0.9), float(0.97), hexBorderUV(uv, level));
      const overlay = mix(regolith.mul(tint.mul(0.9).add(0.45)), vec3(1, 0.85, 0.2), edge);
      color.assign(mix(regolith, overlay, float(params.overlayStrength)));
    });

    return color;
  })();
}
