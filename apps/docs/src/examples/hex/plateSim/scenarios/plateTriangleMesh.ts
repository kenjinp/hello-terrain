import { hexCanonical, hexCellCount, hexCenter, hexNeighbor } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";

/** Full topology observer, independent of the GPU's nearest positive-angle
 * search. CPU neighbors are sorted by polar angle around each vertex. Every
 * face must appear exactly once at each of its three corners. No readback
 * selects GPU work or evolves simulation state. */
export async function checkPlateTriangleMesh(
  renderer: WebGPURenderer,
  level = 9,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const mesh = createPlateTriangleMesh(level),
    n = 2 ** level,
    width = 2 * n + 1;
  try {
    const coldStart = performance.now();
    renderer.compute(mesh.passes as never);
    const coldSubmitMs = performance.now() - coldStart;
    const data = new Float32Array(await renderer.getArrayBufferAsync(mesh.attribute));
    const state = new Uint32Array(await renderer.getArrayBufferAsync(mesh.controlAttribute));
    let cells = 0,
      squares = 0,
      incidences = 0,
      faces = 0,
      topologyErrors = 0,
      inactiveErrors = 0,
      centerError = 0,
      orientationErrors = 0,
      planarArea = 0,
      sphericalArea = 0,
      minimumArea = Infinity;
    const canonical = [0, 0],
      neighbor = [0, 0],
      center = [0, 0, 0],
      point = [0, 0, 0];
    const at = (slot: number) => Array.from(data.subarray(slot * 16, slot * 16 + 3));
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a: number[], b: number[]) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const sub = (a: number[], b: number[]) => a.map((v, k) => v - b[k]);
    const hasPair = (slot: number, first: number, second: number) => {
      for (let k = 0; k < 6; k++)
        if (data[slot * 16 + 4 + 2 * k] === first && data[slot * 16 + 5 + 2 * k] === second)
          return true;
      return false;
    };
    for (let slot = 0; slot < mesh.slots; slot++) {
      const i = (slot % width) - n,
        j = Math.floor(slot / width) - n,
        base = slot * 16;
      hexCanonical(i, j, level, canonical);
      const active = canonical[0] === i && canonical[1] === j;
      if (!active) {
        if (
          data[base] !== 0 ||
          data[base + 1] !== 0 ||
          data[base + 2] !== 0 ||
          data[base + 3] !== 0 ||
          data.subarray(base + 4, base + 16).some((v) => v !== -1)
        )
          inactiveErrors++;
        continue;
      }
      cells++;
      if (data[base + 3] !== 1) topologyErrors++;
      hexCenter(i, j, level, center);
      for (let c = 0; c < 3; c++)
        centerError = Math.max(centerError, Math.abs(data[base + c] - center[c]));
      const axis = Math.abs(center[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0],
        t = cross(axis, center),
        u = cross(center, t);
      const ring: { side: number; slot: number; angle: number }[] = [];
      for (let k = 0; k < 6; k++) {
        if (hexNeighbor(i, j, level, k, neighbor)) {
          hexCenter(neighbor[0], neighbor[1], level, point);
          ring.push({
            side: k,
            slot: (neighbor[1] + n) * width + neighbor[0] + n,
            angle: Math.atan2(dot(point, u), dot(point, t)),
          });
        } else if (data[base + 4 + 2 * k] !== -1 || data[base + 5 + 2 * k] !== -1) topologyErrors++;
      }
      ring.sort((a, b) => a.angle - b.angle);
      if (ring.length === 4) squares++;
      else if (ring.length !== 6) topologyErrors++;
      const p = at(slot);
      for (let k = 0; k < ring.length; k++) {
        const first = ring[k],
          second = ring[(k + 1) % ring.length];
        incidences++;
        if (
          data[base + 4 + 2 * first.side] !== first.slot ||
          data[base + 5 + 2 * first.side] !== second.slot ||
          !hasPair(first.slot, second.slot, slot) ||
          !hasPair(second.slot, slot, first.slot)
        )
          topologyErrors++;
        if (slot < first.slot && slot < second.slot) {
          faces++;
          const q = at(first.slot),
            r = at(second.slot),
            areaVector = cross(sub(q, p), sub(r, p)),
            area = Math.hypot(...areaVector) / 2;
          minimumArea = Math.min(minimumArea, area);
          if (!(dot(areaVector, p) > 0)) orientationErrors++;
          planarArea += area;
          // Normalize the stored float32 points for exact spherical solid angle.
          const a = p.map((v) => v / Math.hypot(...p)),
            b = q.map((v) => v / Math.hypot(...q)),
            c = r.map((v) => v / Math.hypot(...r));
          sphericalArea +=
            2 * Math.atan2(dot(a, cross(b, c)), 1 + dot(a, b) + dot(b, c) + dot(c, a));
        }
      }
    }
    renderer.compute(mesh.passes as never);
    const again = new Float32Array(await renderer.getArrayBufferAsync(mesh.attribute));
    const repeated = data.every((v, i) => v === again[i]);
    const expectedCells = hexCellCount(level),
      expectedFaces = 2 * expectedCells - 4;
    const cases = [
      {
        name: "closed oriented sphere with exact CPU topology",
        cells,
        squares,
        faces,
        incidences,
        topologyErrors,
        inactiveErrors,
        orientationErrors,
        pass:
          state[0] === 1 &&
          state[1] === 0 &&
          cells === expectedCells &&
          squares === 6 &&
          faces === expectedFaces &&
          incidences === 3 * expectedFaces &&
          topologyErrors === 0 &&
          inactiveErrors === 0 &&
          orientationErrors === 0,
      },
      {
        name: "independent geometry and spherical area",
        centerError,
        planarArea,
        sphericalArea,
        minimumArea,
        pass:
          centerError < 3e-7 &&
          minimumArea > 0 &&
          Math.abs(sphericalArea / (4 * Math.PI) - 1) < 1e-10 &&
          planarArea <= 4 * Math.PI &&
          1 - planarArea / (4 * Math.PI) < 2 / (n * n),
      },
      { name: "repeat initialization is exact", pass: repeated },
    ];
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(await timed(() => renderer.compute(mesh.passes as never)));
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      bytes: mesh.bytes,
      passes: mesh.passes.length,
      coldSubmitMs,
      timings,
    };
  } finally {
    mesh.dispose();
  }
}
