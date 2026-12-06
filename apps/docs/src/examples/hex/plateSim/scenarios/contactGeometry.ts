import { hexCanonical, hexCenter, hexNeighbors } from "@hello-terrain/hex";
import { PLANET_RADIUS_KM } from "../constants";

/** Independent double-precision polygon quadrature for a stationary hemisphere.
 * Neighbours are sorted around each centre, unlike the GPU's pairwise selection.
 * This is a diagnostic reference, never a simulation input.
 */
export function hemisphereContactGeometry(level: number) {
  type Vector = [number, number, number];
  const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Vector, b: Vector): Vector => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const subtract = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const normalize = (a: Vector): Vector => {
    const length = Math.hypot(...a);
    return [a[0] / length, a[1] / length, a[2] / length];
  };
  const n = 2 ** level,
    width = 2 * n + 1,
    slots = width ** 2;
  const centers = new Float64Array(slots * 3),
    valid = new Uint8Array(slots);
  const canonical = [0, 0],
    at: Vector = [0, 0, 0],
    near = new Int32Array(12);
  for (let slot = 0; slot < slots; slot++) {
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, canonical);
    if (i !== canonical[0] || j !== canonical[1]) continue;
    valid[slot] = 1;
    hexCenter(i, j, level, at);
    centers.set(at, slot * 3);
  }
  const center = (slot: number): Vector => [
    centers[slot * 3],
    centers[slot * 3 + 1],
    centers[slot * 3 + 2],
  ];
  const tensor = [0, 0, 0, 0, 0, 0];
  let lengthKm = 0;
  for (let slot = 0; slot < slots; slot++) {
    if (!valid[slot]) continue;
    const a = center(slot),
      count = hexNeighbors((slot % width) - n, Math.floor(slot / width) - n, level, near);
    const ids = Array.from(
      { length: count },
      (_, k) => near[k * 2] + n + (near[k * 2 + 1] + n) * width,
    );
    if (ids.every((other) => center(other)[0] >= 0 === a[0] >= 0)) continue;
    const e0 = normalize(subtract(center(ids[0]), a)),
      e1 = normalize(cross(a, e0));
    const angle = (other: number) => {
      const d = subtract(center(other), a);
      return Math.atan2(dot(d, e1), dot(d, e0));
    };
    ids.sort((x, y) => angle(x) - angle(y));
    for (let k = 0; k < count; k++) {
      const other = ids[k],
        b = center(other);
      if (other <= slot || a[0] >= 0 === b[0] >= 0) continue;
      const vertex = (third: number) => {
        const c = center(third);
        return normalize([a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]);
      };
      const edge = subtract(vertex(ids[(k + 1) % count]), vertex(ids[(k + count - 1) % count]));
      const km = 2 * PLANET_RADIUS_KM * Math.asin(Math.min(1, Math.hypot(...edge) / 2));
      const middle = normalize([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
      const q = cross(middle, normalize(edge));
      [q[0] ** 2, q[0] * q[1], q[0] * q[2], q[1] ** 2, q[1] * q[2], q[2] ** 2].forEach(
        (v, i) => (tensor[i] += km * v),
      );
      lengthKm += km;
    }
  }
  return { tensor, lengthKm };
}
