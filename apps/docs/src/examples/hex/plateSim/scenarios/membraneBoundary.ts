import { float, select, storage, uint, vec2 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { createMembraneBoundary } from "../systems/membraneBoundary";
import { createMembraneBalance } from "../systems/membraneBalance";

/** Finite-edge assembly against direct velocity quadrature. The coupled check
 * uses an analytic positive cell block and unequal plate areas to independently
 * verify all four contact blocks, normal load signs and symmetric area scaling.
 * This is not yet an adapter to the live world's physical edge selection. */
export async function checkMembraneBoundary(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  plateCapacity = 3,
  resistance: "tangent" | "normal" | "both" = "tangent",
) {
  const count = 257,
    plates = 3,
    pairs = (plateCapacity * (plateCapacity - 1)) / 2,
    data = new Float32Array(count * 12);
  const inputAttribute = new StorageBufferAttribute(data, 4),
    input = storage(inputAttribute, "vec4", count * 3).toReadOnly();
  const boundary = createMembraneBoundary({
    edgeCount: count,
    plateCount: plateCapacity,
    maximumSlip: resistance === "normal" ? 0 : 4,
    maximumNormalResistance: resistance === "tangent" ? 0 : 16,
    maximumPressure: 8,
    edge: (i) => ({
      before: input.element(i.mul(3)).xyz,
      first: input.element(i.mul(3)).w,
      after: input.element(i.mul(3).add(1)).xyz,
      second: input.element(i.mul(3).add(1)).w,
      slip: resistance === "normal" ? float(0) : input.element(i.mul(3).add(2)).x,
      normalResistance:
        resistance === "tangent" ? undefined : input.element(i.mul(3).add(2)).x.mul(4),
      pressure: input.element(i.mul(3).add(2)).y,
    }),
  });
  const area = [1, 5, 11],
    mantle = [0.02, -0.01, 0.01, 0.005, -0.003, 0.007, 0.002, -0.004];
  const numberAt = (p: Node, values: number[]) =>
    select(p.equal(0), float(values[0]), select(p.equal(1), float(values[1]), float(values[2])));
  const balance = createMembraneBalance({
    plateCount: plates,
    matrix: (row, col) => {
      const p = row.div(8),
        q = col.div(8),
        i = row.mod(8),
        j = col.mod(8);
      const sum = vec2(0).toVar();
      for (let a = 0; a < plates; a++)
        for (let b = a + 1; b < plates; b++) {
          const k = boundary.contact(uint(a), uint(b), i, j);
          sum.assign(
            addFloatPair(
              sum,
              multiplyFloatPair(
                k,
                select(
                  p.equal(a).and(q.equal(a)),
                  float(1 / area[a]),
                  select(
                    p.equal(b).and(q.equal(b)),
                    float(1 / area[b]),
                    select(
                      p
                        .equal(a)
                        .and(q.equal(b))
                        .or(p.equal(b).and(q.equal(a))),
                      float(-1 / Math.sqrt(area[a] * area[b])),
                      float(0),
                    ),
                  ),
                ),
              ),
            ),
          );
        }
      return addFloatPair(
        sum,
        vec2(
          select(row.equal(col), select(i.lessThan(3), float(2 / 3), float(0.244)), float(0)),
          0,
        ),
      );
    },
    drive: (row) => {
      const i = row.mod(8),
        p = row.div(8),
        m = float(0).toVar();
      for (let k = 0; k < 8; k++)
        m.addAssign(select(i.equal(k), float(mantle[k] * (k < 3 ? 2 / 3 : 0.2)), float(0)));
      return addFloatPair(
        vec2(m.mul(numberAt(p, area.map(Math.sqrt))), 0),
        multiplyFloatPair(
          boundary.load(p, i),
          numberAt(
            p,
            area.map((v) => 1 / Math.sqrt(v)),
          ),
        ),
      );
    },
  });
  const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0),
    cross = (a: number[], b: number[]) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));
  const quadrature = Array.from({ length: 24 }, (_, i) => {
    let x = Math.cos((Math.PI * (i + 0.75)) / 24.5),
      derivative = 0;
    for (let iteration = 0; iteration < 16; iteration++) {
      let p = 1,
        q = 0;
      for (let j = 1; j <= 24; j++) {
        const previous = q;
        q = p;
        p = ((2 * j - 1) * x * q - (j - 1) * previous) / j;
      }
      derivative = (24 * (x * p - q)) / (x * x - 1);
      const next = x - p / derivative;
      if (Math.abs(next - x) < 1e-15) {
        x = next;
        break;
      }
      x = next;
    }
    return { x, weight: 2 / ((1 - x * x) * derivative * derivative) };
  });
  const reference = () => {
    const blocks = Array.from({ length: pairs }, () => Array<number>(64).fill(0)),
      loads = Array<number>(plateCapacity * 8).fill(0),
      counts = Array<number>(pairs).fill(0);
    for (let slot = 0; slot < count; slot++) {
      const row = Array.from(data.slice(slot * 12, slot * 12 + 12)),
        a = row[3],
        b = row[7];
      if (a >= plateCapacity || a === b) continue;
      const pair = (Math.max(a, b) * (Math.max(a, b) - 1)) / 2 + Math.min(a, b);
      counts[pair]++;
      const before = row.slice(0, 3),
        after = row.slice(4, 7),
        chord = after.map((v, k) => v - before[k]),
        theta = 2 * Math.asin(Math.hypot(...chord) / 2),
        m = unit(before.map((v, k) => v + after[k])),
        n = unit(cross(m, chord)),
        t = cross(n, m);
      for (const { x, weight } of quadrature) {
        const s = (x * theta) / 2,
          r = m.map((v, k) => v * Math.cos(s) + t[k] * Math.sin(s)),
          tangent = m.map((v, k) => -v * Math.sin(s) + t[k] * Math.cos(s)),
          w = (weight * theta) / 2;
        const fields = Array.from({ length: 8 }, (_, mode) => {
          if (mode < 3) {
            const axis = [+(mode === 0), +(mode === 1), +(mode === 2)];
            return cross(axis, r);
          }
          const er = sphericalMembraneBasis(mode - 3).map((row) => dot(row, r)),
            radial = dot(er, r);
          return er.map((v, k) => v - r[k] * radial);
        });
        const along = fields.map((v) => dot(v, tangent)),
          normal = fields.map((v) => dot(v, n));
        for (let i = 0; i < 8; i++) {
          for (let j = 0; j < 8; j++)
            blocks[pair][i * 8 + j] +=
              row[8] *
              w *
              ((resistance === "normal" ? 0 : along[i] * along[j]) +
                (resistance === "tangent" ? 0 : 4 * normal[i] * normal[j]));
          if (i >= 3) {
            const force = row[9] * w * dot(fields[i], n);
            loads[a * 8 + i] += force;
            loads[b * 8 + i] -= force;
          }
        }
      }
      for (let k = 0; k < 3; k++) {
        const torque = row[9] * (before[k] - after[k]);
        loads[a * 8 + k] += torque;
        loads[b * 8 + k] -= torque;
      }
    }
    return { blocks, loads, counts };
  };
  const gaussian = (matrix: number[][], drive: number[]) => {
    const a = matrix.map((row, i) => [...row, drive[i]]),
      n = drive.length;
    for (let j = 0; j < n; j++) {
      let pivot = j;
      for (let k = j + 1; k < n; k++) if (Math.abs(a[k][j]) > Math.abs(a[pivot][j])) pivot = k;
      [a[j], a[pivot]] = [a[pivot], a[j]];
      for (let k = j + 1; k < n; k++) {
        const ratio = a[k][j] / a[j][j];
        for (let c = j; c <= n; c++) a[k][c] -= ratio * a[j][c];
      }
    }
    const x = Array<number>(n).fill(0);
    for (let i = n - 1; i >= 0; i--)
      x[i] =
        (a[i][n] - a[i].slice(i + 1, n).reduce((s, v, k) => s + v * x[i + 1 + k], 0)) / a[i][i];
    return x;
  };
  const read = async () => new Float32Array(await renderer.getArrayBufferAsync(boundary.attribute)),
    control = async () =>
      new Uint32Array(await renderer.getArrayBufferAsync(boundary.counterAttribute));
  const execute = () => {
    inputAttribute.needsUpdate = true;
    renderer.compute(boundary.passes as never);
  };
  const cases = [];
  const check = async (name: string, closed = false) => {
    const expected = reference();
    execute();
    const first = await read(),
      state = await control();
    execute();
    const second = await read();
    const decoded = Array.from(
        { length: first.length / 2 },
        (_, i) => first[i * 2] + first[i * 2 + 1],
      ),
      wanted = [...expected.blocks.flat(), ...expected.loads];
    const error =
      Math.hypot(...decoded.map((v, i) => v - wanted[i])) / Math.max(Math.hypot(...wanted), 1e-30);
    const repeat = first.every((v, i) => v === second[i]),
      counts = expected.counts.every((v, i) => v === state[boundary.indices.count + i]);
    const total = Array.from({ length: 8 }, (_, i) =>
      expected.loads.reduce((s, _, j) => (j % 8 === i ? s + decoded[pairs * 64 + j] : s), 0),
    );
    const closure = closed
      ? [0, 1, 2].every((k) => [0, 1].every((p) => decoded[pairs * 64 + p * 8 + k] === 0))
      : true;
    const matrix = Array.from({ length: 24 }, (_, row) =>
      Array.from({ length: 24 }, (_, col) => (row === col ? (row % 8 < 3 ? 2 / 3 : 0.244) : 0)),
    );
    const rhs = Array.from(
      { length: 24 },
      (_, row) =>
        Math.sqrt(area[Math.floor(row / 8)]) * mantle[row % 8] * (row % 8 < 3 ? 2 / 3 : 0.2) +
        expected.loads[row] / Math.sqrt(area[Math.floor(row / 8)]),
    );
    for (let a = 0; a < plates; a++)
      for (let b = a + 1; b < plates; b++)
        for (let i = 0; i < 8; i++)
          for (let j = 0; j < 8; j++) {
            const k = expected.blocks[(b * (b - 1)) / 2 + a][i * 8 + j];
            matrix[a * 8 + i][a * 8 + j] += k / area[a];
            matrix[b * 8 + i][b * 8 + j] += k / area[b];
            matrix[a * 8 + i][b * 8 + j] -= k / Math.sqrt(area[a] * area[b]);
            matrix[b * 8 + i][a * 8 + j] -= k / Math.sqrt(area[a] * area[b]);
          }
    const solution = gaussian(matrix, rhs);
    balance.initialize(renderer);
    balance.step(renderer, 128);
    const solved = new Float32Array(await renderer.getArrayBufferAsync(balance.attribute)),
      solver = new Float32Array(await renderer.getArrayBufferAsync(balance.controlAttribute));
    const actual = solution.map((_, i) => solved[i * 10] + solved[i * 10 + 1]),
      solutionError =
        Math.hypot(...actual.map((v, i) => v - solution[i])) / Math.hypot(...solution);
    const rawForce = state.slice(boundary.indices.force, boundary.indices.count);
    const mask = (1n << 64n) - 1n;
    const exactOpposite = Array.from({ length: 8 }, (_, k) =>
      [0, 1, 2].reduce(
        (sum, p) =>
          (sum + BigInt(rawForce[p * 16 + k * 2]) + (BigInt(rawForce[p * 16 + k * 2 + 1]) << 32n)) &
          mask,
        0n,
      ),
    ).every((v) => v === 0n);
    cases.push({
      name,
      error,
      repeat,
      counts,
      closure,
      total,
      exactOpposite,
      solutionError,
      solver: Array.from(solver),
      pass:
        error < 2e-6 &&
        repeat &&
        counts &&
        closure &&
        exactOpposite &&
        solutionError < 5e-6 &&
        solver[0] === 3 &&
        state[boundary.indices.error] === 0,
    });
    return first;
  };
  try {
    for (let i = 0; i < count; i++) data[i * 12 + 3] = plateCapacity;
    const vertices = Array.from({ length: 4 }, (_, i) =>
      unit([Math.cos((i * Math.PI) / 2), Math.sin((i * Math.PI) / 2), 2]),
    );
    for (let i = 0; i < 4; i++)
      data.set([...vertices[i], 0, ...vertices[(i + 1) % 4], 1, 2, 3, 0, 0], i * 12);
    await check("closed constant-pressure rim", true);
    for (let i = 0; i < 4; i++) data[i * 12 + 9] = i - 1;
    await check("variable pressure on closed rim");
    for (let i = 0; i < count; i++) {
      const m = unit([Math.sin(i + 0.1), Math.cos(i * 0.7), Math.sin(i * 1.3)]),
        t = unit(cross(m, Math.abs(m[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0])),
        angle = 0.002 + (i % 13) * 0.03;
      const before = m.map((v, k) => v * Math.cos(angle / 2) - t[k] * Math.sin(angle / 2)),
        after = m.map((v, k) => v * Math.cos(angle / 2) + t[k] * Math.sin(angle / 2));
      data.set([...before, i % 3, ...after, (i + 1) % 3, (i % 5) / 2, (i % 11) - 5, 0, 0], i * 12);
    }
    await check("257 edges, mixed plates and unequal area-scaled solve");
    for (let i = 0; i < 128; i++) data[i * 12 + 3] = plateCapacity;
    const previous = await check("leading unused edges retain all modes");
    renderer.compute(boundary.initializationPasses as never);
    renderer.compute(boundary.stepPasses as never);
    const partial = await read(),
      running = await control();
    renderer.compute(boundary.passes as never);
    const reset = await read();
    renderer.compute(boundary.stepPasses as never);
    renderer.compute(boundary.stepPasses as never);
    const idle = await read(),
      done = await control();
    cases.push({
      name: "partial/reset/idle publication",
      pass:
        partial.every((v, i) => v === previous[i]) &&
        running[boundary.indices.phase] === 1 &&
        reset.every((v, i) => v === previous[i]) &&
        idle.every((v, i) => v === previous[i]) &&
        done[boundary.indices.phase] === 3,
    });
    const saved = data[128 * 12 + 8];
    data[128 * 12 + 8] = 5;
    execute();
    const invalid = await read(),
      failed = await control();
    cases.push({
      name: "invalid coefficient preserves matrix and loads",
      pass: invalid.every((v, i) => v === previous[i]) && failed[boundary.indices.error] === 1,
    });
    data[128 * 12 + 8] = saved;
    await check("reset recovers from failure");
    for (let i = 0; i < count; i++) {
      data[i * 12 + 8] *= 0.5;
      data[i * 12 + 9] *= 0.5;
    }
    await check("linear coefficient scaling");
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let cycle = 0; cycle < 32; cycle++) {
              renderer.compute(boundary.initializationPasses as never);
              for (let k = 0; k < boundary.batches; k++)
                renderer.compute(boundary.stepPasses as never);
            }
          }),
        );
    return {
      cases,
      bytes: boundary.bytes,
      edgeCount: count,
      plateCapacity,
      batches: boundary.batches,
      timings,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    boundary.dispose();
    balance.dispose();
  }
}
