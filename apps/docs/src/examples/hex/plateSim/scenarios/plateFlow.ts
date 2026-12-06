import { hexCanonical as canonicalCpu, hexCenter as centerCpu } from "@hello-terrain/hex";
import { hexCenter } from "@hello-terrain/hex/tsl";
import { cross, int, ivec2, storage, uint, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createMantleFlow } from "../behaviours/mantleFlow";
import { createPlateFlow } from "../systems/plateFlow";

/** Signed carry/cancellation, partial workgroups, rejected input and unchanged
 * output on failure, followed by the actual Stokes field on a spherical grid. */
export async function checkPlateFlow(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases = [];
  for (const invalid of [false, true]) {
    const count = 513,
      expected = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    const values = new Float32Array(count * 8);
    for (let i = 0; i < count; i++) {
      const plate = i % 3,
        weight = plate === 2 ? 3 : 1;
      const drive =
        plate === 0
          ? [0.75, -0.75, 0]
          : plate === 1
            ? [-0.75, 0.75, 0]
            : [Math.sin(i) * 0.001, Math.cos(i) * 0.001, -1e-9];
      if (invalid && i === 5) drive[0] = 3;
      values.set([...drive, weight, plate, 0, 0, 0], i * 8);
      for (let k = 0; k < 3; k++) expected[plate][k] += values[i * 8 + k] * weight;
      expected[plate][3] += weight;
    }
    const input = storage(new StorageBufferAttribute(values, 4), "vec4", count * 2).toReadOnly();
    const attribute = new StorageBufferAttribute(new Float32Array(16).fill(99), 4);
    const output = storage(attribute, "vec4", 4);
    const projection = createPlateFlow({
      cellCount: count,
      plateCount: 4,
      cell: (slot) => ({
        plate: uint(input.element(slot.mul(2).add(1)).x),
        weight: input.element(slot.mul(2)).w,
        angularDrive: input.element(slot.mul(2)).xyz,
      }),
      write: (plate, flow) => output.element(plate).assign(vec4(flow, 0)),
    });
    try {
      renderer.compute(projection.passes as never);
      const first = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
      const raw = Array.from(
        new Uint32Array(await renderer.getArrayBufferAsync(projection.attribute)),
      );
      renderer.compute(projection.passes as never);
      const second = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
      const error = Math.max(
        ...first.map((x, i) => {
          const p = Math.floor(i / 4),
            k = i % 4;
          const wanted =
            k < 3 && expected[p][3] > 0 ? expected[p][k] / ((expected[p][3] * 2) / 3) : 0;
          return Math.abs(x - wanted);
        }),
      );
      const repeat = JSON.stringify(first) === JSON.stringify(second);
      cases.push({
        name: invalid
          ? "invalid drive preserves all prior flow"
          : "signed wide sums, weighted projection, empty plate and partial workgroup",
        actual: first,
        raw,
        expected,
        error,
        repeat,
        pass:
          repeat &&
          (invalid ? raw[32] === 1 && first.every((x) => x === 99) : raw[32] === 0 && error < 1e-7),
      });
    } finally {
      projection.dispose();
    }
  }
  const n = 2 ** level,
    width = 2 * n + 1,
    count = width ** 2;
  const model = createMantleFlow({
    innerRadiusKm: 3480,
    outerRadiusKm: 6171,
    viscosityPaS: 1e21,
    gravityMPerSecond2: 9.81,
    innerBoundary: "free-slip",
    outerBoundary: "free-slip",
  });
  // Independent direct four-boundary-equation solution, before factoring the
  // radial polynomial: -P'(1)*g*R²/eta in km/Myr per kg/m³.
  const surfaceFactor = 33.63177759694178;
  const totals = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  // Ownership is an input field, as in the live simulation. Independently
  // deciding owners from CPU/GPU signs near zero would test different domains.
  const ownerData = new Uint32Array(count).fill(48);
  const canonical = [0, 0],
    position = [0, 0, 0];
  for (let slot = 0; slot < count; slot++) {
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    canonicalCpu(i, j, level, canonical);
    if (i !== canonical[0] || j !== canonical[1]) continue;
    centerCpu(i, j, level, position);
    const [x, y, z] = position,
      plate = (x >= 0 ? 1 : 0) + (y >= 0 ? 2 : 0);
    ownerData[slot] = plate;
    const drive = [y * z, -2 * x * z, x * y].map((v) => (2 * surfaceFactor * v) / 6371);
    for (let k = 0; k < 3; k++) totals[plate][k] += drive[k];
    totals[plate][3]++;
  }
  const expected = totals.map((row) => row.slice(0, 3).map((x) => x / ((row[3] * 2) / 3)));
  const owners = storage(new StorageBufferAttribute(ownerData, 1), "uint", count).toReadOnly();
  const attribute = new StorageBufferAttribute(new Float32Array(48 * 4), 4);
  const output = storage(attribute, "vec4", 48);
  const projection = createPlateFlow({
    cellCount: count,
    plateCount: 48,
    cell: (slot) => {
      const cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
      const center = hexCenter(cell, int(level)).toVar();
      const velocity = model.velocity(center.mul(6171), {
        diagonal: vec3(-1, 0, 1),
        offDiagonal: vec3(0),
      });
      return {
        plate: owners.element(slot),
        weight: uint(1),
        angularDrive: cross(center, velocity).div(6371),
      };
    },
    write: (plate, flow) => output.element(plate).assign(vec4(flow, 0)),
  });
  try {
    const execute = () => renderer.compute(projection.passes as never);
    execute();
    const first = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
    execute();
    const second = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
    const error = Math.max(
      ...expected.flatMap((row, p) => row.map((v, k) => Math.abs(first[p * 4 + k] - v))),
    );
    const analytic = (2 * surfaceFactor) / (Math.PI * 6371);
    const quadratureError = Math.max(
      ...[0, 1, 2, 3].map((p) =>
        Math.abs(first[p * 4 + 2] / ((p === 0 || p === 3 ? 1 : -1) * analytic) - 1),
      ),
    );
    const repeat = JSON.stringify(first) === JSON.stringify(second);
    const timings: unknown[] = [],
      repetitions = 32;
    if (time)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await time(() => {
            for (let i = 0; i < repetitions; i++) execute();
          }),
        );
    cases.push({
      name: "spherical Stokes field / four quarter-sphere plates",
      expected,
      actual: first,
      error,
      analytic,
      quadratureError,
      repeat,
      bytes: projection.bytes,
      repetitions,
      timings,
      pass:
        error < 1e-7 && quadratureError < 0.02 && repeat && first.slice(16).every((x) => x === 0),
    });
  } finally {
    projection.dispose();
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
