/** Fill a newly dry outlet to its lowest spill rim before sending excess
 * downhill. This redistributes existing loose rock; it never raises bedrock.
 * Every member of the temporary basin has emerged, so one column unit of
 * sediment raises its surface by one unit after the water load is displaced.
 */
export function createSedimentSpill(slots: number, cells: number, neighbours: Int32Array) {
  const seen = new Uint32Array(slots);
  const heap = new Uint32Array(cells);
  const basin = new Uint32Array(cells);
  let stamp = 0;
  return {
    bytes: seen.byteLength + heap.byteLength + basin.byteLength,
    fill(
      start: number,
      volume: number,
      height: Float64Array,
      add: (slot: number, amount: number) => void,
    ) {
      stamp = (stamp + 1) >>> 0;
      if (stamp === 0) {
        seen.fill(0);
        stamp = 1;
      }
      let used = 1;
      let size = 0;
      let level = height[start];
      basin[0] = start;
      seen[start] = stamp;
      const push = (slot: number) => {
        let at = size++;
        while (at > 0) {
          const parent = (at - 1) >> 1;
          if (height[heap[parent]] <= height[slot]) break;
          heap[at] = heap[parent];
          at = parent;
        }
        heap[at] = slot;
      };
      const pop = () => {
        const first = heap[0];
        const last = heap[--size];
        if (size > 0) {
          let at = 0;
          for (;;) {
            let child = 2 * at + 1;
            if (child >= size) break;
            if (child + 1 < size && height[heap[child + 1]] < height[heap[child]]) child++;
            if (height[last] <= height[heap[child]]) break;
            heap[at] = heap[child];
            at = child;
          }
          heap[at] = last;
        }
        return first;
      };
      const visit = (slot: number) => {
        for (let direction = 0; direction < 6; direction++) {
          const next = neighbours[slot * 6 + direction];
          if (next < 0 || seen[next] === stamp) continue;
          seen[next] = stamp;
          push(next);
        }
      };
      const settle = () => {
        for (let k = 0; k < used; k++) {
          const slot = basin[k];
          const amount = Math.max(level - height[slot], 0);
          if (amount > 0) add(slot, amount);
        }
      };
      visit(start);
      for (;;) {
        if (size === 0) {
          level += volume / used;
          settle();
          return { receiver: -1, excess: 0 };
        }
        const next = pop();
        const elevation = height[next];
        if (elevation < level - 1e-7) {
          settle();
          return { receiver: next, excess: volume };
        }
        const upward = Math.max(elevation - level, 0);
        const equalize = Math.max(level - elevation, 0);
        const capacity = upward * used + equalize;
        if (volume <= capacity) {
          level += volume / used;
          settle();
          return { receiver: -1, excess: 0 };
        }
        volume -= capacity;
        level += upward;
        basin[used++] = next;
        visit(next);
      }
    },
  };
}
