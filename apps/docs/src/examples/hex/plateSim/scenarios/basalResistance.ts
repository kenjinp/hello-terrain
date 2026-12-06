import { hexCanonical, hexCellCount, hexCenter } from "@hello-terrain/hex";
import { storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateFlow } from "../systems/plateFlow";

/** Independent area quadrature for a spherical cap. Integration is uniform in
 * cos(theta) and azimuth; no production tensor formula is used here. */
function capQuadrature(normal: number[], solidAngle: number) {
  const length = Math.hypot(...normal),
    n = normal.map((v) => v / length);
  const axis = n.map(Math.abs).indexOf(Math.min(...n.map(Math.abs)));
  const ref = [0, 0, 0];
  ref[axis] = 1;
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const a = cross(n, ref),
    al = Math.hypot(...a);
  for (let k = 0; k < 3; k++) a[k] /= al;
  const b = cross(n, a),
    result = Array(9).fill(0),
    resolution = 256;
  for (let i = 0; i < resolution; i++)
    for (let j = 0; j < resolution; j++) {
      const mu = 1 - ((solidAngle / (2 * Math.PI)) * (i + 0.5)) / resolution,
        s = Math.sqrt(Math.max(0, 1 - mu * mu)),
        theta = (2 * Math.PI * (j + 0.5)) / resolution;
      const r = n.map((v, k) => v * mu + s * (a[k] * Math.cos(theta) + b[k] * Math.sin(theta)));
      for (let k = 0; k < 3; k++)
        for (let l = 0; l < 3; l++)
          result[k * 3 + l] += ((k === l ? 1 : 0) - r[k] * r[l]) / (resolution * resolution);
    }
  return result;
}

/** Weighted shape/flow projection on actual GPU storage; cap quadrature and
 * double-precision spherical sums are independent references. */
export async function checkBasalResistance(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    allocated = 48;
  const evaluate = async (
    name: string,
    values: Float32Array,
    solidAngle: number,
    expected: number[][],
    invalid = false,
    benchmark = false,
  ) => {
    const samples = values.length / 8,
      input = storage(new StorageBufferAttribute(values, 4), "vec4", samples * 2).toReadOnly();
    const attribute = new StorageBufferAttribute(new Float32Array(allocated * 16).fill(99), 4),
      output = storage(attribute, "vec4", allocated * 4);
    const projection = createPlateFlow({
      cellCount: samples,
      plateCount: allocated,
      cell: (slot) => ({
        plate: uint(input.element(slot.mul(2)).w),
        position: input.element(slot.mul(2)).xyz,
        angularDrive: input.element(slot.mul(2).add(1)).xyz,
        weight: input.element(slot.mul(2).add(1)).w,
      }),
      write: (plate, flow) => output.element(plate.mul(4)).assign(vec4(flow, 0)),
      resistance: {
        cellSolidAngle: solidAngle,
        write: (plate, rows, weight) => {
          for (let k = 0; k < 3; k++)
            output.element(plate.mul(4).add(k + 1)).assign(vec4(rows[k], k === 0 ? weight : 0));
        },
      },
    });
    const flow = Array.from({ length: allocated }, () => [0, 0, 0, 0]);
    for (let i = 0; i < values.length; i += 8) {
      const p = values[i + 3];
      if (p >= allocated) continue;
      const w = values[i + 7];
      for (let k = 0; k < 3; k++) flow[p][k] += values[i + 4 + k] * w;
      flow[p][3] += w;
    }
    try {
      const execute = () => renderer.compute(projection.passes as never);
      execute();
      const first = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute))),
        raw = new Uint32Array(await renderer.getArrayBufferAsync(projection.attribute));
      execute();
      const second = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
      let tensorError = 0,
        flowError = 0,
        weightError = 0;
      for (let p = 0; p < allocated; p++) {
        const want = expected[p] ?? Array(9).fill(0),
          scale = Math.max(1, ...want.map(Math.abs));
        for (let k = 0; k < 3; k++)
          for (let l = 0; l < 3; l++)
            tensorError = Math.max(
              tensorError,
              Math.abs(first[p * 16 + 4 + k * 4 + l] - want[k * 3 + l]) / scale,
            );
        for (let k = 0; k < 3; k++)
          flowError = Math.max(
            flowError,
            Math.abs(first[p * 16 + k] - (flow[p][3] ? flow[p][k] / ((flow[p][3] * 2) / 3) : 0)),
          );
        weightError = Math.max(weightError, Math.abs(first[p * 16 + 7] - flow[p][3]));
      }
      const repeat = JSON.stringify(first) === JSON.stringify(second),
        timings: unknown[] = [],
        repetitions = 32;
      if (time && benchmark) {
        for (let i = 0; i < 64; i++) execute();
        await renderer.getArrayBufferAsync(attribute);
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await time(() => {
              for (let i = 0; i < repetitions; i++) execute();
            }),
          );
      }
      const record = {
        name,
        samples,
        solidAngle,
        tensorError,
        flowError,
        weightError,
        repeat,
        bytes: projection.bytes,
        first,
        expected,
        repetitions,
        timings,
        pass:
          repeat &&
          (invalid
            ? raw[raw.length - 1] === 1 && first.every((v) => v === 99)
            : raw[raw.length - 1] === 0 &&
              tensorError < 2e-6 &&
              flowError < 1e-7 &&
              weightError === 0),
      };
      cases.push(record);
      return record;
    } finally {
      projection.dispose();
    }
  };
  for (const solidAngle of [(4 * Math.PI) / hexCellCount(level), 0.2]) {
    const normals = [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
        [0.36, 0.48, 0.8],
      ],
      samples = new Float32Array(normals.length * 8);
    for (let p = 0; p < normals.length; p++)
      samples.set([...normals[p], p, 0.001, -0.002, 0.003, p === 3 ? 1024 : 3], p * 8);
    const reference = normals.map((r, p) =>
      capQuadrature(r, solidAngle).map((v) => v * (p === 3 ? 1024 : 3)),
    );
    // Large weight is valid; the projected angular input remains within 2.
    samples[3 * 8 + 5] = -0.001;
    samples[3 * 8 + 6] = 0.001;
    const result = await evaluate(
      "finite-cap quadrature / axes / rotation / wide weighted terms",
      samples,
      solidAngle,
      reference,
    );
    const radialExpected = ((3 * solidAngle) / (2 * Math.PI)) * (1 - solidAngle / (6 * Math.PI));
    const radialActual = result.first[4 + 2 * 4 + 2];
    cases.push({
      name: "one-cell axial resistance comes from finite area",
      radialExpected,
      radialActual,
      pass: Math.abs(radialActual / radialExpected - 1) < 1e-3,
    });
    const invalid = samples.slice();
    invalid[0] = NaN;
    await evaluate(
      "invalid position preserves flow and resistance",
      invalid,
      solidAngle,
      reference,
      true,
    );
  }
  const n = 2 ** level,
    width = 2 * n + 1,
    values = new Float32Array(width * width * 8),
    canonical = [0, 0],
    center = [0, 0, 0];
  const expected = Array.from({ length: allocated }, () => Array(9).fill(0)),
    q = 2 / hexCellCount(level),
    a = 1 - q + (q * q) / 3,
    b = (1 - a) / 2;
  for (let slot = 0; slot < width * width; slot++) {
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, canonical);
    hexCenter(i, j, level, center);
    const owner =
        canonical[0] !== i || canonical[1] !== j
          ? 48
          : (center[0] >= 0 ? 1 : 0) + (center[1] >= 0 ? 2 : 0),
      weight = center[2] > 0.2 ? 3 : 1;
    values.set(
      [
        ...center,
        owner,
        center[1] * center[2] * 0.001,
        -center[0] * center[2] * 0.002,
        center[0] * center[1] * 0.001,
        weight,
      ],
      slot * 8,
    );
    if (owner < allocated)
      for (let k = 0; k < 3; k++)
        for (let l = 0; l < 3; l++) {
          // Independent second angular moment of a cap, evaluated in doubles from
          // exactly the uploaded float inputs. Full matrix, not only the trace.
          const r = values.subarray(slot * 8, slot * 8 + 3),
            norm = Math.hypot(...r);
          expected[owner][k * 3 + l] +=
            weight * ((k === l ? 1 - b : 0) - ((a - b) * r[k] * r[l]) / (norm * norm));
        }
  }
  await evaluate(
    "weighted canonical sphere / four irregular coupling domains",
    values,
    (4 * Math.PI) / hexCellCount(level),
    expected,
    false,
    true,
  );
  return { level, cases, pass: cases.every((c) => c.pass) };
}
