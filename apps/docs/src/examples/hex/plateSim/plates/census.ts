import type { Clock, Plate } from "../types";

/** What one plate did, per step, since the last census. */
export type PlateCount = {
  index: number;
  plate: Plate;
  /** Cells where its land pressed on another plate's land. */
  crashes: number;
  /** Cells it covers. */
  area: number;
};

export type Census = {
  /** Active plates that still cover some of the planet. */
  counts: PlateCount[];
  /** Continental cells on the whole planet. */
  landCells: number;
};

/**
 * Census: turn the GPU's running totals into per-step figures for each plate.
 *
 * Also retires any plate that no longer covers a single cell: it has been
 * swallowed whole, and its slot is free for a new plate.
 */
export function takeCensus(
  totals: Uint32Array,
  plates: Plate[],
  clock: Clock,
  stepped: number,
): Census {
  const counts: PlateCount[] = [];
  let landCells = 0;
  for (let index = 0; index < plates.length; index++) {
    // Totals wrap at 2^32; the difference since last time survives that.
    const since = (k: number) => {
      const now = totals[index * 3 + k];
      const delta = (now - clock.lastCounters[index * 3 + k] + 4294967296) % 4294967296;
      clock.lastCounters[index * 3 + k] = now;
      return delta / stepped;
    };
    const crashes = since(0);
    const area = since(1);
    landCells += since(2);
    const plate = plates[index];
    if (!plate.active) continue;
    if (area < 1) {
      plate.active = false;
      continue;
    }
    counts.push({ index, plate, crashes, area });
  }
  return { counts, landCells };
}
