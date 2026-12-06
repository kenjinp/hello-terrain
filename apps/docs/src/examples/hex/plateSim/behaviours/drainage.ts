import { hexCanonical, hexCellCount, hexCenter, hexNeighbor } from "@hello-terrain/hex";
import { PLANET_RADIUS_KM } from "../constants";

/**
 * A drainage graph over the existing cells. Ocean is the outlet. Depressions
 * and flats are routed by a priority flood without changing the bedrock:
 * the temporary filled height is a water surface, not an uplift operation.
 * All coast cells at one height enter before their flat interior neighbours,
 * so a flat continent drains to its nearby coasts rather than one arbitrary
 * outlet. Scratch arrays belong to this simulation and are reused each run.
 */
export function createDrainage(level: number) {
  const n = 2 ** level;
  const width = 2 * n + 1;
  const slots = width * width;
  const count = hexCellCount(level);
  const cells = new Uint32Array(count);
  const neighbours = new Int32Array(slots * 6).fill(-1);
  const centers = new Float32Array(slots * 3);
  const cellAreaKm2 = (4 * Math.PI * PLANET_RADIUS_KM ** 2) / count;
  const pair = [0, 0];
  const direction = [0, 0, 0];
  let index = 0;
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      hexCanonical(i, j, level, pair);
      if (pair[0] !== i || pair[1] !== j) continue;
      const slot = i + n + (j + n) * width;
      cells[index++] = slot;
      hexCenter(i, j, level, direction);
      centers.set(direction, slot * 3);
      for (let k = 0; k < 6; k++) {
        if (hexNeighbor(i, j, level, k, pair)) {
          neighbours[slot * 6 + k] = pair[0] + n + (pair[1] + n) * width;
        }
      }
    }
  }

  const filled = new Float64Array(slots);
  const seen = new Uint8Array(slots);
  const rank = new Int32Array(slots);
  const receiver = new Int32Array(slots);
  const order = new Uint32Array(count);
  const queue = new Uint32Array(count);
  const heap = new Uint32Array(count);
  const areaKm2 = new Float64Array(slots);
  let heapSize = 0;
  const push = (slot: number) => {
    let k = heapSize++;
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (filled[heap[parent]] <= filled[slot]) break;
      heap[k] = heap[parent];
      k = parent;
    }
    heap[k] = slot;
  };
  const pop = () => {
    const first = heap[0];
    const last = heap[--heapSize];
    if (heapSize > 0) {
      let k = 0;
      for (;;) {
        let child = k * 2 + 1;
        if (child >= heapSize) break;
        if (child + 1 < heapSize && filled[heap[child + 1]] < filled[heap[child]]) child++;
        if (filled[last] <= filled[heap[child]]) break;
        heap[k] = heap[child];
        k = child;
      }
      heap[k] = last;
    }
    return first;
  };

  return {
    cells,
    neighbours,
    receiver,
    order,
    areaKm2,
    cellAreaKm2,
    bytes: [
      cells,
      neighbours,
      centers,
      filled,
      seen,
      rank,
      receiver,
      order,
      queue,
      heap,
      areaKm2,
    ].reduce((total, array) => total + array.byteLength, 0),
    /** Great-circle channel length between two adjacent cell centres. */
    distanceKm(a: number, b: number) {
      const chord = Math.hypot(
        centers[a * 3] - centers[b * 3],
        centers[a * 3 + 1] - centers[b * 3 + 1],
        centers[a * 3 + 2] - centers[b * 3 + 2],
      );
      return 2 * Math.asin(Math.min(1, chord / 2)) * PLANET_RADIUS_KM;
    },
    /** Build receivers, a downstream-first order, and accumulated catchment areas. */
    route(elevation: Float64Array) {
      filled.set(elevation);
      seen.fill(0);
      rank.fill(-1);
      receiver.fill(-1);
      areaKm2.fill(0);
      heapSize = 0;
      let read = 0;
      let write = 0;
      let used = 0;
      let land = 0;
      for (const slot of cells) {
        if (elevation[slot] <= 0) {
          seen[slot] = 1;
          rank[slot] = -2;
        } else {
          land++;
          areaKm2[slot] = cellAreaKm2;
        }
      }
      for (const slot of cells) {
        if (seen[slot]) continue;
        for (let k = 0; k < 6; k++) {
          const next = neighbours[slot * 6 + k];
          if (next >= 0 && elevation[next] <= 0) {
            seen[slot] = 1;
            receiver[slot] = next;
            push(slot);
            break;
          }
        }
      }
      // A dry closed planet has an interior terminal basin.
      if (heapSize === 0 && land > 0) {
        let lowest = cells[0];
        for (const slot of cells) if (elevation[slot] < elevation[lowest]) lowest = slot;
        seen[lowest] = 1;
        push(lowest);
      }
      while (heapSize > 0 || read < write) {
        const slot =
          read < write && (heapSize === 0 || filled[queue[read]] < filled[heap[0]])
            ? queue[read++]
            : pop();
        rank[slot] = used;
        order[used++] = slot;
        for (let k = 0; k < 6; k++) {
          const next = neighbours[slot * 6 + k];
          if (next < 0 || seen[next]) continue;
          seen[next] = 1;
          receiver[next] = slot;
          if (elevation[next] <= filled[slot]) {
            filled[next] = filled[slot];
            queue[write++] = next;
          } else push(next);
        }
      }
      for (let k = 0; k < used; k++) {
        const slot = order[k];
        let best = receiver[slot];
        for (let direction = 0; direction < 6; direction++) {
          const next = neighbours[slot * 6 + direction];
          if (next < 0 || rank[next] >= rank[slot] || filled[next] > filled[slot]) continue;
          if (best < 0 || filled[next] < filled[best]) best = next;
        }
        receiver[slot] = best;
      }
      for (let k = used - 1; k >= 0; k--) {
        const slot = order[k];
        const next = receiver[slot];
        if (next >= 0) areaKm2[next] += areaKm2[slot];
      }
      return used;
    },
  };
}
