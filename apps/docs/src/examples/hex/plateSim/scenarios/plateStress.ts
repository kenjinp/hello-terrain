import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import { storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { principalStress } from "../behaviours/principalStress";
import { createPlateStress } from "../systems/plateStress";

/** Actual integer GPU reduction, independent double covariance/eigen reference,
 * analytic traction-loaded strips, rotation, translation, failure and reset. */
export async function checkPlateStress(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [];
  const radiusKm = 6371,
    radius = radiusKm * 1000,
    allocated = 48;
  const evaluate = async (
    name: string,
    values: Float32Array,
    invalid = false,
    benchmark = false,
  ) => {
    const input = storage(
      new StorageBufferAttribute(values, 4),
      "vec4",
      values.length / 4,
    ).toReadOnly();
    const attribute = new StorageBufferAttribute(new Float32Array(allocated * 20).fill(99), 4);
    const output = storage(attribute, "vec4", allocated * 5);
    const system = createPlateStress({
      cellCount: values.length / 8,
      plateCount: allocated,
      radiusKm,
      cell: (slot) => ({
        plate: uint(input.element(slot.mul(2)).w),
        position: input.element(slot.mul(2)).xyz,
        tractionPa: input.element(slot.mul(2).add(1)).xyz,
      }),
      write: (plate, center, count, rows) => {
        const eig = principalStress(center, rows);
        output.element(plate.mul(5)).assign(vec4(center, count));
        output.element(plate.mul(5).add(1)).assign(vec4(rows[0], eig.maximum));
        output.element(plate.mul(5).add(2)).assign(vec4(rows[1], eig.minimum));
        output.element(plate.mul(5).add(3)).assign(vec4(rows[2], eig.valid));
        output.element(plate.mul(5).add(4)).assign(vec4(eig.direction, 0));
      },
    });
    const totals = Array.from({ length: allocated }, () => new Float64Array(16));
    for (let i = 0; i < values.length; i += 8) {
      const owner = values[i + 3];
      if (owner >= allocated) continue;
      const row = totals[owner];
      row[15]++;
      for (let k = 0; k < 3; k++) {
        row[k] += values[i + k];
        row[3 + k] += values[i + 4 + k];
        for (let j = 0; j < 3; j++) row[6 + 3 * k + j] += values[i + k] * values[i + 4 + j];
      }
    }
    const expected = totals.map((row) => {
      const n = row[15];
      if (!n) return null;
      const center = Array.from(row.slice(0, 3), (v) => v / n),
        force = Array.from(row.slice(3, 6), (v) => v / n);
      const matrix = Array.from({ length: 3 }, (_, i) =>
        Array.from(
          { length: 3 },
          (_, j) =>
            radius *
            ((row[6 + 3 * i + j] + row[6 + 3 * j + i]) / (2 * n) -
              (center[i] * force[j] + center[j] * force[i]) / 2),
        ),
      );
      const length = Math.hypot(...center),
        normal = center.map((v) => v / length);
      const axis = normal.map(Math.abs).indexOf(Math.min(...normal.map(Math.abs)));
      const ref = [0, 0, 0];
      ref[axis] = 1;
      const cross = (a: number[], b: number[]) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const e0 = cross(normal, ref);
      const l = Math.hypot(...e0);
      for (let k = 0; k < 3; k++) e0[k] /= l;
      const e1 = cross(normal, e0);
      const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0);
      const apply = (v: number[]) => matrix.map((row) => dot(row, v));
      const a = dot(e0, apply(e0)),
        b = dot(e0, apply(e1)),
        d = dot(e1, apply(e1));
      const half = Math.hypot((a - d) / 2, b),
        angle = Math.atan2(2 * b, a - d) / 2;
      return {
        count: n,
        center,
        matrix,
        maximum: (a + d) / 2 + half,
        minimum: (a + d) / 2 - half,
        direction: e0.map((v, k) => v * Math.cos(angle) + e1[k] * Math.sin(angle)),
      };
    });
    try {
      const execute = () => renderer.compute(system.passes as never);
      execute();
      const first = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
      const flags = new Uint32Array(await renderer.getArrayBufferAsync(system.attribute));
      execute();
      const repeat =
        JSON.stringify(first) ===
        JSON.stringify(Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute))));
      let error = 0,
        directionError = 0,
        countError = 0,
        empty = true;
      for (let p = 0; p < allocated; p++) {
        const e = expected[p];
        if (!e) {
          empty &&= first.slice(p * 20, p * 20 + 16).every((v) => v === 0);
          continue;
        }
        const scale = Math.max(1e6, ...e.matrix.flat().map(Math.abs));
        countError = Math.max(countError, Math.abs(first[p * 20 + 3] - e.count));
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++)
            error = Math.max(
              error,
              Math.abs(first[p * 20 + 4 + i * 4 + j] - e.matrix[i][j]) / scale,
            );
        error = Math.max(
          error,
          Math.abs(first[p * 20 + 7] - e.maximum) / scale,
          Math.abs(first[p * 20 + 11] - e.minimum) / scale,
        );
        if (e.maximum - e.minimum > scale * 1e-5)
          directionError = Math.max(
            directionError,
            Math.abs(
              1 - Math.abs(e.direction.reduce((s, v, k) => s + v * first[p * 20 + 16 + k], 0)),
            ),
          );
      }
      const timings: unknown[] = [],
        repetitions = 32;
      if (time && benchmark)
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await time(() => {
              for (let i = 0; i < repetitions; i++) execute();
            }),
          );
      cases.push({
        name,
        error,
        directionError,
        countError,
        empty,
        repeat,
        bytes: system.bytes,
        repetitions,
        timings,
        actual: first.slice(0, expected.filter(Boolean).length * 20),
        expected: expected.filter(Boolean),
        pass:
          repeat &&
          (invalid
            ? flags[allocated * 26] === 1 && first.every((v) => v === 99)
            : flags[allocated * 26] === 0 &&
              error < 2e-5 &&
              directionError < 2e-5 &&
              countError === 0 &&
              empty),
      });
      return first;
    } finally {
      system.dispose();
    }
  };
  const resolution = 33,
    halfWidth = 500e3,
    halfHeight = 300e3;
  const strips = new Float32Array(resolution ** 2 * 6 * 8);
  for (let p = 0; p < 6; p++)
    for (let j = 0; j < resolution; j++)
      for (let i = 0; i < resolution; i++) {
        const x = (((i + 0.5) / resolution) * 2 - 1) * halfWidth,
          y = (((j + 0.5) / resolution) * 2 - 1) * halfHeight;
        const position = [x / radius, y / radius, 1];
        let force =
          p === 2
            ? [0.2 * y, 0.2 * x, 0]
            : p === 3
              ? [-0.2 * y, 0.2 * x, 0]
              : p === 4
                ? [1e5, 2e5, 0]
                : [0.25 * x, 0.125 * y, 0];
        if (p === 1) force = force.map((v) => -v);
        if (p === 5) {
          position.push(position.shift()!);
          force.push(force.shift()!);
        }
        const offset = ((p * resolution + j) * resolution + i) * 8;
        strips.set([...position, p, ...force, 0], offset);
      }
  const strip = await evaluate(
    "finite strip extension/compression/shear/rotation/uniform force and rotated frame",
    strips,
  );
  // Closed-form free-edge strip solution Nxx=kx(Lx²-x²)/2 (and Nyy similarly).
  const continuum = [(0.25 * halfWidth ** 2) / 3, (0.125 * halfHeight ** 2) / 3];
  cases.push({
    name: "analytic free-edge membrane equilibrium",
    continuum,
    actual: [strip[4], strip[9]],
    relativeError: Math.max(
      Math.abs(strip[4] / continuum[0] - 1),
      Math.abs(strip[9] / continuum[1] - 1),
    ),
    pass:
      Math.abs(strip[4] / continuum[0] - (1 - 1 / resolution ** 2)) < 2e-6 &&
      Math.abs(strip[9] / continuum[1] - (1 - 1 / resolution ** 2)) < 2e-6,
  });
  const invalid = strips.slice();
  invalid[4] = 1e9;
  await evaluate("invalid traction preserves prior publication", invalid, true);
  const n = 2 ** level,
    width = 2 * n + 1,
    values = new Float32Array(width ** 2 * 8),
    canonical = [0, 0],
    center = [0, 0, 0];
  for (let slot = 0; slot < width ** 2; slot++) {
    values[slot * 8 + 3] = allocated;
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, canonical);
    if (canonical[0] !== i || canonical[1] !== j) continue;
    hexCenter(i, j, level, center);
    const [x, y, z] = center;
    // Independent smooth tangent traction; these are quadrature tests of the
    // local-plane approximation, not an analytic curved-shell stress solution.
    const q = [-x, 0, z],
      radial = -x * x + z * z;
    const force = q.map((v, k) => (v - center[k] * radial) * 1e5);
    values.set([...center, (x >= 0 ? 0 : 1) + (y >= 0 ? 0 : 2), ...force, 0], slot * 8);
  }
  await evaluate(
    "spherical equal-area traction quadrature, 48 allocated slots",
    values,
    false,
    true,
  );
  return { level, cases, pass: cases.every((c) => c.pass) };
}
