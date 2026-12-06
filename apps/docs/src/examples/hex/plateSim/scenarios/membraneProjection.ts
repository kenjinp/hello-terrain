import {
  hexCellCount,
  hexCanonical as canonicalCpu,
  hexCenter as centerCpu,
} from "@hello-terrain/hex";
import { float, int, ivec2, select, storage, uint, vec2 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { createMembraneProjection } from "../systems/membraneProjection";
import { createMembraneBalance } from "../systems/membraneBalance";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { createPlateGeometry } from "../geometry";

/** Direct velocity/strain quadrature, independent of the GPU cap-factor and
 * fixed-point assembly formulas. Eight modes are inputs to both calculations. */
function capMatrix(normal: number[], angle: number) {
  const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0);
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));
  const n = unit(normal),
    u = unit(cross(n, Math.abs(n[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0])),
    v = cross(n, u);
  const points = [
    -0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664,
  ];
  const weights = [
    0.2369268850561891, 0.4786286704993665, 0.5688888888888889, 0.4786286704993665,
    0.2369268850561891,
  ];
  const basal = Array<number>(64).fill(0),
    membrane = Array<number>(64).fill(0);
  for (let ring = 0; ring < 5; ring++)
    for (let azimuth = 0; azimuth < 16; azimuth++) {
      const mu = 1 - ((angle / (2 * Math.PI)) * (points[ring] + 1)) / 2;
      const sine = Math.sqrt((1 - mu) * (1 + mu)),
        phi = (2 * Math.PI * (azimuth + 0.37)) / 16;
      const r = n.map((x, k) => mu * x + sine * (u[k] * Math.cos(phi) + v[k] * Math.sin(phi)));
      const fields = Array.from({ length: 8 }, (_, mode) => {
        const rotation = [+(mode === 0), +(mode === 1), +(mode === 2)];
        const e =
          mode < 3
            ? [
                [0, 0, 0],
                [0, 0, 0],
                [0, 0, 0],
              ]
            : sphericalMembraneBasis(mode - 3);
        const er = e.map((row) => dot(row, r)),
          scalar = dot(r, er),
          spin = cross(rotation, r);
        const velocity = r.map((x, k) => spin[k] + er[k] - x * scalar);
        const strain = e.map((row, i) =>
          row.map(
            (x, j) =>
              x - r[i] * er[j] - er[i] * r[j] + 2 * scalar * r[i] * r[j] - (i === j ? scalar : 0),
          ),
        );
        return { velocity, strain, trace: strain[0][0] + strain[1][1] + strain[2][2] };
      });
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
          const a = fields[i],
            b = fields[j],
            w = weights[ring] / 32;
          basal[i * 8 + j] += w * dot(a.velocity, b.velocity);
          membrane[i * 8 + j] +=
            w * (a.strain.reduce((s, row, k) => s + dot(row, b.strain[k]), 0) + a.trace * b.trace);
        }
    }
  return { basal, membrane };
}

/** Symmetric Jacobi rotations in double precision; used only by the observer. */
function eigenvalues(matrix: number[]) {
  const a = matrix.slice();
  for (let step = 0; step < 256; step++) {
    let p = 0,
      q = 1;
    for (let i = 0; i < 8; i++)
      for (let j = i + 1; j < 8; j++)
        if (Math.abs(a[i * 8 + j]) > Math.abs(a[p * 8 + q])) {
          p = i;
          q = j;
        }
    if (Math.abs(a[p * 8 + q]) < 1e-18) break;
    const angle = 0.5 * Math.atan2(2 * a[p * 8 + q], a[q * 8 + q] - a[p * 8 + p]),
      c = Math.cos(angle),
      s = Math.sin(angle);
    const app = a[p * 8 + p],
      aqq = a[q * 8 + q],
      apq = a[p * 8 + q];
    a[p * 8 + p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    a[q * 8 + q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    a[p * 8 + q] = a[q * 8 + p] = 0;
    for (let k = 0; k < 8; k++)
      if (k !== p && k !== q) {
        const x = a[k * 8 + p],
          y = a[k * 8 + q];
        a[k * 8 + p] = a[p * 8 + k] = c * x - s * y;
        a[k * 8 + q] = a[q * 8 + k] = s * x + c * y;
      }
  }
  return Array.from({ length: 8 }, (_, i) => a[i * 8 + i]).sort((a, b) => a - b);
}

export async function checkMembraneProjection(
  renderer: WebGPURenderer,
  level = 9,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const cellCount = 257,
    plateCount = 3,
    angle = (4 * Math.PI) / hexCellCount(level);
  const data = new Float32Array(cellCount * 8);
  const inputAttribute = new StorageBufferAttribute(data, 4),
    input = storage(inputAttribute, "vec4", cellCount * 2).toReadOnly();
  const projection = createMembraneProjection({
    cellCount,
    plateCount,
    cellSolidAngle: angle,
    maximumBasal: 3,
    maximumMembrane: 1,
    cell: (slot) => ({
      plate: input.element(slot.mul(2)).w,
      position: input.element(slot.mul(2)).xyz,
      basal: input.element(slot.mul(2).add(1)).x,
      membrane: input.element(slot.mul(2).add(1)).y,
    }),
  });
  // A prescribed degree-two mantle velocity is in the same global five
  // deformation modes. Its basal forcing is B*m, integrated over the same caps.
  // The solver consumes GPU matrices directly, with no round trip or host RHS.
  const mantle = [0, 0, 0, 0.03, -0.01, 0.02, 0.005, -0.015];
  const balance = createMembraneBalance({
    plateCount,
    matrix: (row, col) => {
      const plate = row.div(8),
        other = col.div(8);
      return select(
        plate.equal(other),
        select(
          projection.count(plate).greaterThan(0),
          projection.resistance(plate, row.mod(8), col.mod(8)),
          vec2(float(row.equal(col)), 0),
        ),
        vec2(0),
      );
    },
    drive: (row) => {
      const sum = vec2(0).toVar();
      for (let k = 0; k < 8; k++)
        sum.assign(
          addFloatPair(
            sum,
            multiplyFloatPair(projection.basal(row.div(8), row.mod(8), uint(k)), float(mantle[k])),
          ),
        );
      return sum;
    },
  });
  const solveReference = (a: number[], b: number[]) => {
    // Independent double-precision Gaussian elimination with partial pivoting.
    const rows = Array.from({ length: 8 }, (_, i) => [...a.slice(i * 8, i * 8 + 8), b[i]]);
    for (let j = 0; j < 8; j++) {
      let pivot = j;
      for (let k = j + 1; k < 8; k++)
        if (Math.abs(rows[k][j]) > Math.abs(rows[pivot][j])) pivot = k;
      [rows[j], rows[pivot]] = [rows[pivot], rows[j]];
      for (let k = j + 1; k < 8; k++) {
        const ratio = rows[k][j] / rows[j][j];
        for (let c = j; c <= 8; c++) rows[k][c] -= ratio * rows[j][c];
      }
    }
    const x = Array<number>(8).fill(0);
    for (let i = 7; i >= 0; i--)
      x[i] =
        (rows[i][8] - rows[i].slice(i + 1, 8).reduce((sum, v, k) => sum + v * x[i + 1 + k], 0)) /
        rows[i][i];
    return x;
  };
  const cases = [];
  const read = async () =>
    new Float32Array(await renderer.getArrayBufferAsync(projection.attribute));
  const control = async () =>
    new Uint32Array(await renderer.getArrayBufferAsync(projection.counterAttribute));
  const execute = () => renderer.compute(projection.passes as never);
  const compare = async (name: string, weak: boolean) => {
    const reference = Array.from({ length: plateCount }, () => ({
      total: Array<number>(64).fill(0),
      basal: Array<number>(64).fill(0),
      count: 0,
    }));
    for (let k = 0; k < cellCount; k++) {
      const plate = data[k * 8 + 3];
      if (plate >= plateCount) continue;
      const cell = capMatrix(Array.from(data.subarray(k * 8, k * 8 + 3)), angle),
        at = reference[plate];
      at.count++;
      for (let j = 0; j < 64; j++) {
        at.basal[j] += cell.basal[j] * data[k * 8 + 4];
        at.total[j] += cell.basal[j] * data[k * 8 + 4] + cell.membrane[j] * data[k * 8 + 5];
      }
    }
    for (const r of reference)
      if (r.count)
        for (let j = 0; j < 64; j++) {
          r.basal[j] /= r.count;
          r.total[j] /= r.count;
        }
    inputAttribute.needsUpdate = true;
    execute();
    const first = await read(),
      raw = await control();
    execute();
    const second = await read();
    const repeated = new Uint32Array(first.buffer).every(
      (v, i) => v === new Uint32Array(second.buffer)[i],
    );
    let error = 0,
      symmetric = true,
      positive = true,
      weakError = 0;
    const eigen = [];
    for (let p = 0; p < plateCount; p++) {
      for (const basal of [false, true]) {
        const actual = Array.from(
          { length: 64 },
          (_, i) =>
            first[(p * 128 + (basal ? 64 : 0) + i) * 2] +
            first[(p * 128 + (basal ? 64 : 0) + i) * 2 + 1],
        );
        const expected = basal ? reference[p].basal : reference[p].total;
        error = Math.max(
          error,
          Math.hypot(...actual.map((v, i) => v - expected[i])) /
            Math.max(Math.hypot(...expected), 1e-30),
        );
        for (let i = 0; i < 8; i++)
          for (let j = 0; j < 8; j++)
            for (let part = 0; part < 2; part++)
              symmetric &&=
                first[(p * 128 + (basal ? 64 : 0) + i * 8 + j) * 2 + part] ===
                first[(p * 128 + (basal ? 64 : 0) + j * 8 + i) * 2 + part];
        if (!basal && reference[p].count) {
          const values = eigenvalues(actual),
            wanted = eigenvalues(expected);
          positive &&= values[0] > 0;
          if (weak) weakError = Math.max(weakError, Math.abs(values[0] - wanted[0]) / wanted[0]);
          eigen.push({ plate: p, smallest: values[0], expectedSmallest: wanted[0] });
        }
      }
    }
    const counts = Array.from(raw.slice(plateCount * 144, plateCount * 144 + plateCount));
    const countsMatch = counts.every((v, p) => v === reference[p].count);
    balance.initialize(renderer);
    balance.step(renderer, 32);
    const solution = new Float32Array(await renderer.getArrayBufferAsync(balance.attribute));
    const solverState = new Float32Array(
      await renderer.getArrayBufferAsync(balance.controlAttribute),
    );
    let solutionError = 0,
      powerError = 0;
    for (let p = 0; p < plateCount; p++) {
      if (!reference[p].count) continue;
      const a = reference[p].total,
        b = reference[p].basal;
      const rhs = Array.from({ length: 8 }, (_, i) =>
        mantle.reduce((s, v, j) => s + b[i * 8 + j] * v, 0),
      );
      const expected = solveReference(a, rhs);
      const actual = Array.from(
        { length: 8 },
        (_, i) => solution[(p * 8 + i) * 10] + solution[(p * 8 + i) * 10 + 1],
      );
      solutionError = Math.max(
        solutionError,
        Math.hypot(...actual.map((v, i) => v - expected[i])) / Math.hypot(...expected),
      );
      const power = actual.reduce(
        (s, v, i) => s + v * actual.reduce((t, w, j) => t + a[i * 8 + j] * w, 0),
        0,
      );
      const work = actual.reduce((s, v, i) => s + v * rhs[i], 0);
      powerError = Math.max(powerError, Math.abs(power - work) / Math.max(Math.abs(work), 1e-30));
    }
    const coupled = {
      solutionError,
      powerError,
      phase: solverState[0],
      iterations: solverState[1],
      residual: solverState[11],
    };
    cases.push({
      name,
      error,
      coupled,
      weakError,
      eigen,
      symmetric,
      positive,
      repeated,
      counts,
      errorCode: raw[projection.indices.error],
      pass:
        error < 2e-6 &&
        solutionError < 2e-4 &&
        powerError < 2e-6 &&
        solverState[0] === 3 &&
        weakError < 2e-4 &&
        symmetric &&
        positive &&
        repeated &&
        countsMatch &&
        raw[projection.indices.error] === 0,
    });
    return first;
  };
  try {
    for (let k = 0; k < cellCount; k++) data[k * 8 + 3] = plateCount;
    const ratio = (2 * 1e19 * 100e3) / ((1e20 / 200e3) * 6371e3 ** 2);
    data.set([0, 0, 1, 0, 1, ratio, 0, 0]);
    await compare("single axial cap weak modes and empty plates", true);
    const direction = [1, 2, 3],
      length = Math.hypot(...direction);
    data.set([...direction.map((v) => v / length), 0, 1, ratio, 0, 0]);
    await compare("single oblique cap weak modes", true);
    for (let k = 0; k < cellCount; k++) {
      const n = [Math.sin(k * 1.7), Math.cos(k * 2.3), Math.sin(k * 0.71 + 0.1)],
        length = Math.hypot(...n);
      data.set(
        [...n.map((v) => v / length), k % 3, 1 + (k % 3), 0.001 + (0.1 * (k % 7)) / 7, 0, 0],
        k * 8,
      );
    }
    for (let k = 0; k < 128; k++) data[k * 8 + 3] = plateCount;
    await compare("valid cells after leading unused slots retain every mode", false);
    for (let k = 0; k < 128; k++) data[k * 8 + 3] = k % 3;
    const previous = await compare(
      "heterogeneous material, mixed plates and partial workgroup",
      false,
    );
    const saved = data[4];
    data[4] = 4;
    inputAttribute.needsUpdate = true;
    execute();
    const invalid = await read(),
      failed = await control();
    cases.push({
      name: "invalid material preserves previous matrix",
      pass: failed[projection.indices.error] === 1 && invalid.every((v, i) => v === previous[i]),
    });
    data[4] = saved;
    inputAttribute.needsUpdate = true;
    execute();
    const recovered = await read(),
      state = await control();
    cases.push({
      name: "reset recovers exact previous matrix",
      pass: state[projection.indices.error] === 0 && recovered.every((v, i) => v === previous[i]),
    });
    for (let k = 0; k < cellCount; k++) {
      data[k * 8 + 4] *= 0.5;
      data[k * 8 + 5] *= 0.5;
    }
    await compare("linear material coefficient scaling", false);
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 16; k++) execute();
          }),
        );
    return {
      level,
      cases,
      bytes: projection.bytes,
      cellCount,
      timingCycles: 16,
      timings,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    balance.dispose();
    projection.dispose();
  }
}

/** Actual folded sphere grid, compared with independently summed second and
 * fourth moments. The small fixture above checks those cap products against
 * direct quadrature; this checks every occupied sphere cell and measures cost. */
export async function checkMembraneProjectionSphere(
  renderer: WebGPURenderer,
  level = 6,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const n = 2 ** level,
    width = 2 * n + 1,
    cellCount = width * width,
    plateCount = 48;
  const angle = (4 * Math.PI) / hexCellCount(level),
    sheet = 0.02,
    geometry = createPlateGeometry(level);
  const projection = createMembraneProjection({
    cellCount,
    plateCount,
    cellSolidAngle: angle,
    maximumBasal: 3,
    maximumMembrane: 1,
    cell: (slot) => {
      const cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
      const canonical = geometry.canonical(cell).toVar();
      return {
        plate: select(canonical.equal(cell).all(), uint(0), uint(plateCount)),
        position: geometry.center(cell),
        basal: float(1),
        membrane: float(sheet),
      };
    },
  });
  const second = Array<number>(9).fill(0),
    fourth = Array<number>(81).fill(0);
  const combinations: number[][] = [];
  for (let a = 0; a < 3; a++)
    for (let b = a; b < 3; b++)
      for (let c = b; c < 3; c++) for (let d = c; d < 3; d++) combinations.push([a, b, c, d]);
  const sums = Array<number>(combinations.length).fill(0),
    lookup = new Map(combinations.map((v, k) => [v.join(""), k]));
  const canonical = [0, 0],
    r = [0, 0, 0];
  let occupied = 0;
  for (let slot = 0; slot < cellCount; slot++) {
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    canonicalCpu(i, j, level, canonical);
    if (canonical[0] !== i || canonical[1] !== j) continue;
    centerCpu(i, j, level, r);
    occupied++;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) second[a * 3 + b] += r[a] * r[b];
    for (let k = 0; k < combinations.length; k++) {
      const [a, b, c, d] = combinations[k];
      sums[k] += r[a] * r[b] * r[c] * r[d];
    }
  }
  for (let k = 0; k < 9; k++) second[k] /= occupied;
  for (let a = 0; a < 3; a++)
    for (let b = 0; b < 3; b++)
      for (let c = 0; c < 3; c++)
        for (let d = 0; d < 3; d++)
          fourth[((a * 3 + b) * 3 + c) * 3 + d] =
            sums[lookup.get([a, b, c, d].sort().join(""))!] / occupied;
  const q = angle / (2 * Math.PI),
    A = q / 2 - (q * q) / 6,
    B = 1 - 1.5 * q + 0.5 * q * q;
  const alpha = (q * q) / 6 - q ** 3 / 8 + q ** 4 / 40,
    beta = q / 2 - q * q + (5 * q ** 3) / 8 - q ** 4 / 8,
    gamma = 1 - 5 * q + 7.5 * q * q - (35 * q ** 3) / 8 + (7 * q ** 4) / 8;
  const delta = (a: number, b: number) => +(a === b),
    s = (a: number, b: number) => second[a * 3 + b];
  const m2 = (a: number, b: number) => A * delta(a, b) + B * s(a, b);
  const m4 = (a: number, b: number, c: number, d: number) =>
    alpha * (delta(a, b) * delta(c, d) + delta(a, c) * delta(b, d) + delta(a, d) * delta(b, c)) +
    beta *
      (s(a, b) * delta(c, d) +
        s(a, c) * delta(b, d) +
        s(a, d) * delta(b, c) +
        s(b, c) * delta(a, d) +
        s(b, d) * delta(a, c) +
        s(c, d) * delta(a, b)) +
    gamma * fourth[((a * 3 + b) * 3 + c) * 3 + d];
  const basal = Array<number>(64).fill(0),
    total = Array<number>(64).fill(0);
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) basal[i * 8 + j] = total[i * 8 + j] = delta(i, j) - m2(i, j);
  for (let i = 0; i < 3; i++)
    for (let mode = 0; mode < 5; mode++) {
      const e = sphericalMembraneBasis(mode);
      let value = 0;
      for (let b = 0; b < 3; b++)
        for (let c = 0; c < 3; c++)
          for (let a = 0; a < 3; a++) value += cross(axes[i], axes[b])[a] * e[a][c] * m2(b, c);
      basal[i * 8 + mode + 3] =
        basal[(mode + 3) * 8 + i] =
        total[i * 8 + mode + 3] =
        total[(mode + 3) * 8 + i] =
          value;
    }
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 5; j++) {
      const e = sphericalMembraneBasis(i),
        f = sphericalMembraneBasis(j);
      let trace = 0,
        quadratic = 0,
        quartic = 0;
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 3; b++) {
          trace += e[a][b] * f[a][b];
          for (let c = 0; c < 3; c++) {
            quadratic += e[a][b] * f[a][c] * m2(b, c);
            for (let d = 0; d < 3; d++) quartic += e[a][b] * f[c][d] * m4(a, b, c, d);
          }
        }
      basal[(i + 3) * 8 + j + 3] = quadratic - quartic;
      total[(i + 3) * 8 + j + 3] =
        quadratic - quartic + sheet * (trace - 2 * quadratic + 14 * quartic);
    }
  const execute = () => renderer.compute(projection.passes as never);
  try {
    execute();
    const first = new Float32Array(await renderer.getArrayBufferAsync(projection.attribute));
    const raw = new Uint32Array(await renderer.getArrayBufferAsync(projection.counterAttribute));
    execute();
    const second = new Float32Array(await renderer.getArrayBufferAsync(projection.attribute));
    const repeat = new Uint32Array(first.buffer).every(
      (v, k) => v === new Uint32Array(second.buffer)[k],
    );
    const actualTotal = Array.from({ length: 64 }, (_, i) => first[i * 2] + first[i * 2 + 1]),
      actualBasal = Array.from({ length: 64 }, (_, i) => first[128 + i * 2] + first[129 + i * 2]);
    const error = Math.max(
      Math.hypot(...total.map((v, i) => actualTotal[i] - v)) / Math.hypot(...total),
      Math.hypot(...basal.map((v, i) => actualBasal[i] - v)) / Math.hypot(...basal),
    );
    const empty = first.slice(256).every((v) => v === 0),
      counts = Array.from(raw.slice(plateCount * 144, plateCount * 145));
    const eigen = eigenvalues(actualTotal);
    let partialPreserved = true,
      resetPreserved = true,
      idlePreserved = true;
    if (projection.batches > 1) {
      renderer.compute(projection.initializationPasses as never);
      renderer.compute(projection.stepPasses as never);
      const partial = new Float32Array(await renderer.getArrayBufferAsync(projection.attribute));
      const running = new Uint32Array(
        await renderer.getArrayBufferAsync(projection.counterAttribute),
      );
      partialPreserved =
        partial.every((v, k) => v === first[k]) && running[projection.indices.phase] === 1;
      // Abandon that partial sum and reproduce the complete transaction.
      execute();
      const recovered = new Float32Array(await renderer.getArrayBufferAsync(projection.attribute));
      resetPreserved = recovered.every((v, k) => v === first[k]);
    }
    renderer.compute(projection.stepPasses as never);
    renderer.compute(projection.stepPasses as never);
    const idle = new Float32Array(await renderer.getArrayBufferAsync(projection.attribute));
    const ended = new Uint32Array(await renderer.getArrayBufferAsync(projection.counterAttribute));
    idlePreserved = idle.every((v, k) => v === first[k]) && ended[projection.indices.phase] === 3;
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            renderer.compute(projection.initializationPasses as never);
            for (let batch = 0; batch < projection.batches; batch++)
              renderer.compute(projection.stepPasses as never);
          }),
        );
    return {
      level,
      cellCount,
      batches: projection.batches,
      cellsPerBatch: projection.cellsPerBatch,
      partialPreserved,
      resetPreserved,
      idlePreserved,
      occupied,
      counts,
      error,
      repeat,
      empty,
      eigen,
      bytes: projection.bytes,
      timings,
      actualTotal,
      actualBasal,
      expectedTotal: total,
      expectedBasal: basal,
      pass:
        partialPreserved &&
        resetPreserved &&
        idlePreserved &&
        error < 2e-6 &&
        repeat &&
        empty &&
        counts[0] === occupied &&
        counts.slice(1).every((v) => v === 0) &&
        eigen[0] > 0 &&
        raw[projection.indices.error] === 0,
    };
  } finally {
    projection.dispose();
  }
}
