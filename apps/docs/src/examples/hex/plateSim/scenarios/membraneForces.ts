import { hexCanonical, hexCellCount, hexCenter } from "@hello-terrain/hex";
import { bool, int, ivec2, select, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateEdgeGeometry } from "../behaviours/plateEdgeGeometry";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { createPlateGeometry } from "../geometry";
import { createMembraneForces } from "../systems/membraneForces";
import { createPlateEdgeList } from "../systems/plateEdgeList";

/** Independent double-precision pivoted elimination for the observer only. */
function solveDense(matrix: number[], drive: number[]) {
  const n = drive.length,
    rows = drive.map((v, k) => [...matrix.slice(k * n, (k + 1) * n), v]);
  for (let j = 0; j < n; j++) {
    let pivot = j;
    for (let k = j + 1; k < n; k++) if (Math.abs(rows[k][j]) > Math.abs(rows[pivot][j])) pivot = k;
    [rows[j], rows[pivot]] = [rows[pivot], rows[j]];
    for (let k = j + 1; k < n; k++) {
      const ratio = rows[k][j] / rows[j][j];
      for (let col = j; col <= n; col++) rows[k][col] -= ratio * rows[j][col];
    }
  }
  const result = Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--)
    result[i] =
      (rows[i][n] - rows[i].slice(i + 1, n).reduce((s, v, k) => s + v * result[i + 1 + k], 0)) /
      rows[i][i];
  return result;
}

/** Actual spherical cell/edge producers, three unequal plates and unused slots.
 * Readbacks inspect fixed submissions; no observation selects a GPU work budget.
 * Child operators have independent quadrature tests. Here an unscaled dense
 * reference assembled from their completed outputs verifies their composition,
 * in addition to analytic common rotation and full-sphere degree-two loads. */
export async function checkMembraneForces(
  renderer: WebGPURenderer,
  level = 3,
  timed?: (run: () => void) => Promise<unknown>,
  plateCount = 3,
  lifecycle = true,
  occupiedPlateCount = 3,
) {
  if (occupiedPlateCount !== 3 && (occupiedPlateCount !== 48 || plateCount !== 48))
    throw new Error("Membrane force fixture uses either 3 or 48 occupied plates");
  const n = 2 ** level,
    width = 2 * n + 1,
    slots = width * width,
    cells = hexCellCount(level),
    solidAngle = (4 * Math.PI) / cells,
    modes = plateCount * 8;
  // owner, basal coefficient, membrane coefficient, prescribed column pressure.
  const fieldData = new Float32Array(slots * 4),
    fieldAttribute = new StorageBufferAttribute(fieldData, 4),
    field = storage(fieldAttribute, "vec4", slots).toReadOnly();
  const mantleData = new Float32Array(modes),
    mantleAttribute = new StorageBufferAttribute(mantleData, 1),
    mantle = storage(mantleAttribute, "float", modes).toReadOnly();
  // requested, sequence, external source failure, spare.
  const requestData = new Uint32Array([0, 0, 0, 0]),
    requestAttribute = new StorageBufferAttribute(requestData, 1),
    request = storage(requestAttribute, "uint", 4).toReadOnly();
  // tangent, normal, prescribed external pressure, spare.
  const contactData = new Float32Array([1, 4, 0, 0]),
    contactAttribute = new StorageBufferAttribute(contactData, 1),
    coefficients = storage(contactAttribute, "float", 4).toReadOnly();
  const geometry = createPlateGeometry(level),
    edgeGeometry = createPlateEdgeGeometry(level);
  const all = createPlateEdgeList(level, () => bool(true));
  const boundary = createPlateEdgeList(level, (a, b) =>
    field.element(a).x.notEqual(field.element(b).x),
  );
  const forces = createMembraneForces({
    plateCount,
    request: request.element(0).equal(1),
    sequence: request.element(1),
    sources: {
      passes: [...all.passes, ...boundary.passes],
      failed: all.failed.or(boundary.failed).or(request.element(2).equal(1)),
    },
    projection: {
      cellCount: slots,
      cellSolidAngle: solidAngle,
      maximumBasal: 3,
      maximumMembrane: 1,
      cell: (slot) => {
        const cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
        return {
          plate: select(
            geometry.canonical(cell).equal(cell).all(),
            uint(field.element(slot).x),
            uint(plateCount),
          ),
          position: geometry.center(cell),
          basal: field.element(slot).y,
          membrane: field.element(slot).z,
        };
      },
    },
    contact: {
      edgeCount: boundary.capacity,
      activeEdgeCount: boundary.count,
      inputFailed: boundary.failed,
      maximumSlip: 1e6,
      maximumNormalResistance: 4e6,
      edge: (index) => {
        const edge = edgeGeometry(boundary.encoded(index));
        return {
          first: uint(field.element(edge.slot).x),
          second: uint(field.element(edge.otherSlot).x),
          before: edge.before,
          after: edge.after,
          slip: coefficients.element(0),
          normalResistance: coefficients.element(1),
        };
      },
    },
    pressure: {
      edgeCount: all.capacity,
      activeEdgeCount: all.count,
      inputFailed: all.failed,
      maximumPressure: 16 / solidAngle,
      edge: (index) => {
        const edge = edgeGeometry(all.encoded(index));
        return {
          first: uint(field.element(edge.slot).x),
          second: uint(field.element(edge.otherSlot).x),
          before: edge.before,
          after: edge.after,
          internalFirst: field.element(edge.slot).w,
          internalSecond: field.element(edge.otherSlot).w,
          external: coefficients.element(2),
        };
      },
    },
    mantle: (plate, mode) => mantle.element(plate.mul(8).add(mode)),
  });
  const counts = Array<number>(plateCount).fill(0),
    canonical = [0, 0],
    center = [0, 0, 0];
  const rotation = [0.012, -0.017, 0.009],
    deformation = [0.03, -0.01, 0.02, 0.005, -0.015],
    q = [0.007, -0.002, 0.003, -0.004, 0.001],
    basis = q.map((_, k) => sphericalMembraneBasis(k));
  const setField = (kind: "rotation" | "mixed" | "sphere" | "zero") => {
    counts.fill(0);
    fieldData.fill(0);
    mantleData.fill(0);
    for (let slot = 0; slot < slots; slot++) {
      const i = (slot % width) - n,
        j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      hexCenter(i, j, level, center);
      const [x, y, z] = center;
      const owner =
        kind === "sphere"
          ? 0
          : occupiedPlateCount === 48
            ? Math.min(5, Math.floor((z + 1) * 3)) * 8 +
              Math.min(7, Math.floor(((Math.atan2(y, x) + Math.PI) * 4) / Math.PI))
            : x > 0.4 + 0.12 * y * z
              ? 0
              : y > 0.2
                ? 1
                : 2;
      counts[owner]++;
      let pressure = 0;
      if (kind === "mixed" || kind === "sphere")
        for (let k = 0; k < 5; k++)
          for (let a = 0; a < 3; a++)
            for (let b = 0; b < 3; b++)
              pressure += (q[k] * center[a] * basis[k][a][b] * center[b]) / solidAngle;
      fieldData.set([owner, kind === "mixed" ? 1 + (owner % 3) * 0.5 : 1, 0.2, pressure], slot * 4);
    }
    if (kind !== "zero")
      for (let p = 0; p < plateCount; p++) {
        mantleData.set(rotation, p * 8);
        if (kind !== "rotation")
          mantleData.set(
            deformation.map((v) => v * (kind === "mixed" ? (p % 3) + 1 : 1)),
            p * 8 + 3,
          );
      }
    fieldAttribute.needsUpdate = true;
    mantleAttribute.needsUpdate = true;
  };
  const updateRequest = () => {
    requestAttribute.needsUpdate = true;
    contactAttribute.needsUpdate = true;
  };
  const begin = () => {
    requestData[0] = 1;
    requestData[1]++;
    updateRequest();
  };
  // Includes full-grid pressure/projection assembly and 128 equilibrium steps.
  // Fixed bound, independent of readback; controller suppresses completed work.
  const budget =
    Math.max(forces.projection.batches, forces.pressure.batches, Math.ceil((12 * n) / 256)) + 128;
  const submit = (ticks = budget) => forces.tick(renderer, ticks);
  const read = async () => {
    const output = new Float32Array(await renderer.getArrayBufferAsync(forces.attribute)),
      state = new Uint32Array(await renderer.getArrayBufferAsync(forces.controlAttribute)),
      solve = new Float32Array(await renderer.getArrayBufferAsync(forces.solve.controlAttribute));
    return {
      output,
      state,
      solve,
      values: Array.from({ length: modes }, (_, k) => output[k * 2] + output[k * 2 + 1]),
    };
  };
  const pairValues = (a: Float32Array) =>
    Array.from({ length: a.length / 2 }, (_, k) => a[k * 2] + a[k * 2 + 1]);
  const error = (actual: number[], expected: number[]) =>
    Math.hypot(...actual.map((v, k) => v - expected[k])) / Math.max(Math.hypot(...expected), 1e-30);
  const same = (a: Float32Array, b: Float32Array) =>
    new Uint32Array(a.buffer).every((v, k) => v === new Uint32Array(b.buffer)[k]);
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [];
  const stateSummary = (value: Awaited<ReturnType<typeof read>>) => ({
    state: Array.from(value.state),
    solve: Array.from(value.solve),
  });
  const timings: { measurement: unknown; state: number[]; solve: number[]; pass: boolean }[] = [];
  try {
    setField("rotation");
    updateRequest();
    submit(2);
    let previous = await read();
    cases.push({
      name: "no request leaves initial output untouched",
      pass: previous.state[0] === 0 && previous.values.every((v) => v === 0),
    });
    begin();
    submit();
    const common = await read();
    const expected = Array.from({ length: modes }, (_, row) =>
      counts[Math.floor(row / 8)] ? (rotation[row % 8] ?? 0) : 0,
    );
    const commonError = error(common.values, expected);
    cases.push({
      name: "unequal-area plates retain common rigid rotation with normal and tangent contacts",
      error: commonError,
      counts: counts.slice(),
      ...stateSummary(common),
      pass: common.state[0] === 5 && common.state[3] === 1 && commonError < 2e-6,
    });
    previous = common;
    if (lifecycle) {
      submit(4);
      const idle = await read();
      cases.push({
        name: "same completed sequence neither republishes nor changes motion",
        pass: same(common.output, idle.output) && idle.state[3] === 1,
      });
      contactData[0] = 1e6;
      contactData[1] = 4e6;
      begin();
      // Exercise the solver's full fixed 4096-iteration contract, not a
      // readback-selected iteration count. A difficult case must terminate
      // before later cases mutate its immutable source fields.
      submit(4098);
      const strong = await read(),
        strongError = error(strong.values, expected);
      cases.push({
        name: "strong contact preserves small common motion across unequal areas",
        error: strongError,
        ...stateSummary(strong),
        pass: strong.state[0] === 5 && strongError < 2e-6,
      });
      forces.reset(renderer);
      contactData[0] = 1;
      contactData[1] = 4;
      setField("mixed");
      begin();
      submit(1);
      const partial = await read();
      cases.push({
        name: "partial assembly or solve keeps last complete motion",
        ...stateSummary(partial),
        pass: partial.state[0] > 0 && partial.state[0] < 5 && same(strong.output, partial.output),
      });
      const accepted = requestData[1];
      requestData[1]++;
      updateRequest();
      submit(1);
      const inFlight = await read();
      cases.push({
        name: "new sequence cannot interrupt an active solve",
        ...stateSummary(inFlight),
        pass: inFlight.state[1] === accepted,
      });
      requestData[1] = accepted;
      updateRequest();
      submit();
      const mixed = await read();
      // Form the physical, unscaled equations from completed child output.
      const cell = pairValues(
          new Float32Array(await renderer.getArrayBufferAsync(forces.projection.attribute)),
        ),
        contact = pairValues(
          new Float32Array(await renderer.getArrayBufferAsync(forces.contact.attribute)),
        ),
        pressure = pairValues(
          new Float32Array(await renderer.getArrayBufferAsync(forces.pressure.attribute)),
        );
      const a = Array<number>(modes * modes).fill(0),
        b = Array<number>(modes).fill(0);
      for (let p = 0; p < plateCount; p++)
        for (let i = 0; i < 8; i++) {
          const row = p * 8 + i;
          if (!counts[p]) {
            a[row * modes + row] = 1;
            continue;
          }
          b[row] = pressure[row];
          for (let j = 0; j < 8; j++) {
            a[row * modes + p * 8 + j] = counts[p] * cell[p * 128 + i * 8 + j];
            b[row] += counts[p] * cell[p * 128 + 64 + i * 8 + j] * mantleData[p * 8 + j];
            for (let other = 0; other < plateCount; other++)
              if (other !== p && counts[other]) {
                const pair =
                    (Math.max(p, other) * (Math.max(p, other) - 1)) / 2 + Math.min(p, other),
                  k = contact[pair * 64 + i * 8 + j];
                a[row * modes + p * 8 + j] += k;
                a[row * modes + other * 8 + j] -= k;
              }
          }
        }
      const reference = solveDense(a, b),
        solutionError = error(mixed.values, reference),
        ax = b.map((_, row) =>
          a
            .slice(row * modes, (row + 1) * modes)
            .reduce((s, v, col) => s + v * mixed.values[col], 0),
        ),
        residual = error(ax, b),
        suppliedPower = mixed.values.reduce((s, v, row) => s + v * b[row], 0),
        resistancePower = mixed.values.reduce((s, v, row) => s + v * ax[row], 0);
      cases.push({
        name: "cell, pressure, mantle and contact composition matches unscaled independent dense solve",
        solutionError,
        residual,
        suppliedPower,
        resistancePower,
        ...stateSummary(mixed),
        pass:
          mixed.state[0] === 5 &&
          solutionError < 2e-6 &&
          residual < 1e-6 &&
          suppliedPower > 0 &&
          Math.abs(suppliedPower - resistancePower) / suppliedPower < 1e-6,
      });
      previous = mixed;
      begin();
      submit(1);
      const queuedSequence = requestData[1] + 1;
      requestData[1] = queuedSequence;
      updateRequest();
      submit(budget * 2);
      const queued = await read();
      cases.push({
        name: "latest pending sequence starts after active transaction completes",
        ...stateSummary(queued),
        pass:
          queued.state[0] === 5 &&
          queued.state[1] === queuedSequence &&
          queued.state[3] === mixed.state[3] + 2 &&
          same(mixed.output, queued.output),
      });
      requestData[1] = 0xffffffff;
      updateRequest();
      submit();
      const highSequence = await read();
      begin();
      submit();
      const wrapped = await read();
      cases.push({
        name: "unsigned sequence identifiers retain all bits and wrap through zero",
        pass:
          highSequence.state[0] === 5 &&
          highSequence.state[1] === 0xffffffff &&
          wrapped.state[0] === 5 &&
          wrapped.state[1] === 0 &&
          wrapped.state[3] === highSequence.state[3] + 1 &&
          same(mixed.output, wrapped.output),
      });
      begin();
      submit(1);
      forces.reset(renderer);
      requestData[0] = 0;
      updateRequest();
      submit(2);
      const reset = await read();
      cases.push({
        name: "reset abandons partial work and retains published motion",
        pass:
          reset.state[0] === 0 &&
          reset.state[2] === 0 &&
          reset.state[3] === 0 &&
          same(previous.output, reset.output),
      });
      begin();
      submit();
      const afterReset = await read();
      cases.push({
        name: "fresh request after reset rebuilds every source and repeats motion",
        pass:
          afterReset.state[0] === 5 &&
          afterReset.state[3] === 1 &&
          same(previous.output, afterReset.output),
      });
      previous = afterReset;
      const canonicalSlot =
        fieldData.findIndex((_, index) => index % 4 === 1 && fieldData[index] > 0) - 1;
      const failures = [
        {
          name: "upstream source failure",
          code: 1,
          change: () => {
            requestData[2] = 1;
          },
          restore: () => {
            requestData[2] = 0;
          },
        },
        {
          name: "invalid cell resistance",
          code: 2,
          change: () => {
            fieldData[canonicalSlot + 1] = -1;
          },
          restore: () => {
            fieldData[canonicalSlot + 1] = 1;
          },
        },
        {
          name: "invalid normal contact",
          code: 3,
          change: () => {
            contactData[1] = -1;
          },
          restore: () => {
            contactData[1] = 4;
          },
        },
        {
          name: "invalid pressure",
          code: 4,
          change: () => {
            fieldData[canonicalSlot + 3] = NaN;
          },
          restore: () => {
            setField("mixed");
          },
        },
        {
          name: "singular physical resistance",
          code: 5,
          change: () => {
            for (let slot = 0; slot < slots; slot++) {
              fieldData[slot * 4 + 1] = 0;
              fieldData[slot * 4 + 2] = 0;
            }
            contactData[0] = 0;
            contactData[1] = 0;
          },
          restore: () => {
            setField("mixed");
            contactData[0] = 1;
            contactData[1] = 4;
          },
        },
      ];
      for (const failure of failures) {
        failure.change();
        fieldAttribute.needsUpdate = true;
        begin();
        submit();
        const failed = await read();
        submit(2);
        const duplicate = await read();
        cases.push({
          name: `${failure.name} preserves publication and does not retry same sequence`,
          ...stateSummary(failed),
          pass:
            failed.state[0] === 6 &&
            failed.state[4] === failure.code &&
            same(previous.output, failed.output) &&
            same(previous.output, duplicate.output) &&
            failed.state[3] === previous.state[3],
        });
        failure.restore();
      }
    }
    setField("sphere");
    begin();
    submit();
    const sphere = await read(),
      continuum = Array<number>(modes).fill(0);
    continuum.splice(0, 3, ...rotation);
    for (let k = 0; k < 5; k++)
      continuum[k + 3] = (deformation[k] / 5 - (2 * q[k]) / 5) / (1 / 5 + (0.2 * 11) / 5);
    const sphereError = error(sphere.values, continuum);
    cases.push({
      name: "global degree-two pressure and mantle forcing converge to spherical continuum equilibrium",
      error: sphereError,
      actual: sphere.values.slice(0, 8),
      expected: continuum.slice(0, 8),
      ...stateSummary(sphere),
      pass:
        sphere.state[0] === 5 &&
        sphereError < (level < 7 ? 0.03 : 2e-4) &&
        sphere.values.slice(8).every((v) => v === 0),
    });
    setField("zero");
    begin();
    submit();
    const zero = await read();
    cases.push({
      name: "zero physical load publishes exactly zero motion",
      ...stateSummary(zero),
      pass: zero.state[0] === 5 && zero.values.every((v) => v === 0),
    });
    for (let slot = 0; slot < slots; slot++) fieldData[slot * 4] = plateCount;
    fieldAttribute.needsUpdate = true;
    begin();
    submit();
    const empty = await read();
    cases.push({
      name: "empty world completes with exactly zero motion",
      ...stateSummary(empty),
      pass: empty.state[0] === 5 && empty.values.every((v) => v === 0),
    });
    if (timed) {
      setField("mixed");
      begin();
      submit();
      await read();
      for (let trial = 0; trial < 3; trial++) {
        begin();
        const measurement = await timed(() => submit()),
          completed = await read();
        timings.push({
          measurement,
          ...stateSummary(completed),
          pass: completed.state[0] === 5 && completed.state[1] === requestData[1],
        });
      }
    }
    return {
      level,
      plateCount,
      occupiedPlateCount,
      cells,
      slots,
      ticksPerTransaction: budget,
      cases,
      timings,
      bytes: {
        forces: forces.bytes,
        lists: all.bytes + boundary.bytes,
        fields:
          fieldAttribute.array.byteLength +
          mantleAttribute.array.byteLength +
          requestAttribute.array.byteLength +
          contactAttribute.array.byteLength,
      },
      pass: cases.every((c) => c.pass) && timings.every((t) => t.pass),
    };
  } finally {
    forces.dispose();
    all.dispose();
    boundary.dispose();
  }
}
