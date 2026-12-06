import { hexCanonical, hexCellCount, hexCenter, hexNeighbor } from "@hello-terrain/hex";
import { bool, float, storage, uint, vec3 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createMembraneBoundary } from "../systems/membraneBoundary";
import { createPlateEdgeGeometry } from "../behaviours/plateEdgeGeometry";
import { createPlateEdgeList } from "../systems/plateEdgeList";

/** Exact CPU/GPU edge-set comparison over every folded-grid slot. Independent
 * CPU topology includes square cells, fold seams and triple junctions. Readback
 * and sorting are observers only; neither selects work in the GPU builder. */
export async function checkPlateEdgeList(
  renderer: WebGPURenderer,
  level = 9,
  timed?: (run: () => void) => Promise<unknown>,
  normalResistance = false,
) {
  const n = 2 ** level,
    width = 2 * n + 1,
    size = width * width,
    maximumEdges = 3 * hexCellCount(level) - 6;
  const owners = new Uint32Array(size),
    attribute = new StorageBufferAttribute(owners, 1),
    input = storage(attribute, "uint", size).toReadOnly();
  const canonical = [0, 0],
    center = [0, 0, 0],
    neighbor = [0, 0];
  for (let slot = 0; slot < size; slot++) {
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, canonical);
    if (canonical[0] !== i || canonical[1] !== j) continue;
    hexCenter(i, j, level, center);
    const [x, y, z] = center;
    owners[slot] =
      x > 0.15 + 0.12 * Math.sin(5 * y) * Math.cos(3 * z)
        ? 1
        : y > 0.2 + 0.1 * Math.sin(4 * z)
          ? 2
          : 3;
  }
  const expected = (all: boolean) => {
    const out = new Uint32Array(maximumEdges);
    let count = 0;
    for (let slot = 0; slot < size; slot++) {
      const i = (slot % width) - n,
        j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      for (let k = 0; k < 6; k++) {
        const valid = hexNeighbor(i, j, level, k, neighbor),
          other = (neighbor[1] + n) * width + neighbor[0] + n;
        if (
          valid &&
          slot < other &&
          (all || (owners[slot] > 0 && owners[other] > 0 && owners[slot] !== owners[other]))
        )
          out[count++] = slot * 6 + k;
      }
    }
    return out.slice(0, count);
  };
  const boundary = createPlateEdgeList(level, (a, b) =>
    input
      .element(a)
      .greaterThan(0)
      .and(input.element(b).greaterThan(0))
      .and(input.element(a).notEqual(input.element(b))),
  );
  const all = createPlateEdgeList(level, () => bool(true));
  const overflow = createPlateEdgeList(level, () => bool(true), 1);
  const edgeGeometry = createPlateEdgeGeometry(level);
  const assembly = createMembraneBoundary({
    edgeCount: boundary.capacity,
    activeEdgeCount: boundary.count,
    inputFailed: boundary.failed,
    plateCount: 3,
    maximumSlip: 1,
    maximumNormalResistance: normalResistance ? 4 : 0,
    maximumPressure: 2,
    edge: (index) => {
      const edge = edgeGeometry(boundary.encoded(index));
      return {
        first: input.element(edge.slot).sub(1),
        second: input.element(edge.otherSlot).sub(1),
        before: edge.before,
        after: edge.after,
        slip: float(1),
        normalResistance: normalResistance ? float(4) : undefined,
        pressure: float(2),
      };
    },
  });
  const sourceData = new Uint32Array(2),
    sourceAttribute = new StorageBufferAttribute(sourceData, 1),
    source = storage(sourceAttribute, "uint", 2).toReadOnly();
  const guarded = createMembraneBoundary({
    edgeCount: 1,
    plateCount: 3,
    maximumSlip: 1,
    maximumPressure: 1,
    activeEdgeCount: source.element(0),
    inputFailed: source.element(1).notEqual(0),
    edge: () => ({
      first: uint(0),
      second: uint(1),
      before: vec3(1, 0, 0),
      after: vec3(0, 1, 0),
      slip: float(1),
      pressure: float(1),
    }),
  });
  const cases = [];
  const check = async (
    name: string,
    list: typeof boundary,
    allEdges = false,
    benchmark = false,
  ) => {
    const reference = expected(allEdges);
    attribute.needsUpdate = true;
    renderer.compute(list.passes as never);
    const raw = new Uint32Array(await renderer.getArrayBufferAsync(list.attribute)),
      first = raw.slice(3, 3 + raw[0]).sort();
    renderer.compute(list.passes as never);
    const rawAgain = new Uint32Array(await renderer.getArrayBufferAsync(list.attribute)),
      second = rawAgain.slice(3, 3 + rawAgain[0]).sort();
    const exact = first.length === reference.length && first.every((v, i) => v === reference[i]);
    const repeated = second.length === first.length && second.every((v, i) => v === first[i]);
    const unique = first.every((v, i) => i === 0 || v !== first[i - 1]);
    const hash = first.reduce((h, v) => Math.imul(h ^ v, 16777619) >>> 0, 2166136261);
    const timings = [];
    if (benchmark && timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 32; k++) renderer.compute(list.passes as never);
          }),
        );
    cases.push({
      name,
      count: first.length,
      expected: reference.length,
      exact,
      repeated,
      unique,
      hash,
      timings,
      pass: exact && repeated && unique && raw[1] === 0 && raw[2] === 1,
    });
  };
  try {
    await check("every distinct spherical edge", all, true);
    await check("irregular plate boundaries", boundary, false, true);
    const referenceEdges = expected(false);
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0),
      cross = (a: number[], b: number[]) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ],
      unit = (a: number[]) => a.map((v) => v / Math.hypot(...a));
    const centerAt = (i: number, j: number) => {
      const r = [0, 0, 0];
      hexCenter(i, j, level, r);
      return r;
    };
    const wanted = Array.from({ length: 3 }, () => Array<number>(9).fill(0));
    for (const encoded of referenceEdges) {
      const slot = Math.floor(encoded / 6),
        side = encoded % 6,
        i = (slot % width) - n,
        j = Math.floor(slot / width) - n,
        c = centerAt(i, j);
      hexNeighbor(i, j, level, side, neighbor);
      const other = (neighbor[1] + n) * width + neighbor[0] + n,
        at = centerAt(neighbor[0], neighbor[1]),
        edge = at.map((v, k) => v - c[k]),
        direction = unit(edge);
      let before = c,
        after = c,
        beforeScore = -2,
        afterScore = -2;
      for (let k = 0; k < 6; k++) {
        const valid = hexNeighbor(i, j, level, k, neighbor);
        if (!valid || k === side) continue;
        const p = centerAt(neighbor[0], neighbor[1]),
          offset = p.map((v, k) => v - c[k]),
          score = dot(direction, unit(offset)),
          sign = dot(cross(edge, offset), c);
        if (sign > 0 && score > afterScore) {
          after = p;
          afterScore = score;
        }
        if (sign < 0 && score > beforeScore) {
          before = p;
          beforeScore = score;
        }
      }
      const start = unit(c.map((v, k) => v + at[k] + before[k])),
        end = unit(c.map((v, k) => v + at[k] + after[k]));
      const chord = end.map((v, k) => v - start[k]),
        normal = unit(
          cross(
            start.map((v, k) => v + end[k]),
            chord,
          ),
        ),
        theta = 2 * Math.asin(Math.hypot(...chord) / 2);
      const a = owners[slot] - 1,
        b = owners[other] - 1,
        p = (Math.max(a, b) * (Math.max(a, b) - 1)) / 2 + Math.min(a, b);
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 3; col++)
          wanted[p][row * 3 + col] += theta * normal[row] * normal[col];
      if (normalResistance) {
        const middle = unit(start.map((v, k) => v + end[k])),
          tangent = cross(normal, middle);
        // Independent velocity quadrature of omega×r projected onto the
        // conormal. Four Gauss points resolve these short physical edges.
        for (const [x, weight] of [
          [-0.8611363115940526, 0.34785484513745385],
          [-0.3399810435848563, 0.6521451548625461],
          [0.3399810435848563, 0.6521451548625461],
          [0.8611363115940526, 0.34785484513745385],
        ]) {
          const s = (x * theta) / 2,
            r = middle.map((v, k) => v * Math.cos(s) + tangent[k] * Math.sin(s)),
            velocity = cross(r, normal);
          for (let row = 0; row < 3; row++)
            for (let col = 0; col < 3; col++)
              wanted[p][row * 3 + col] +=
                ((4 * weight * theta) / 2) * velocity[row] * velocity[col];
        }
      }
    }
    const submit = (budget = 256) => {
      renderer.compute(boundary.passes as never);
      renderer.compute(assembly.initializationPasses as never);
      // A fixed diagnostic budget, including idle tails; the GPU chooses when
      // the compact list ends and never reads more than its published length.
      for (let k = 0; k < budget; k++) renderer.compute(assembly.stepPasses as never);
    };
    submit();
    const matrix = new Float32Array(await renderer.getArrayBufferAsync(assembly.attribute)),
      assemblyState = new Uint32Array(
        await renderer.getArrayBufferAsync(assembly.counterAttribute),
      );
    submit();
    const again = new Float32Array(await renderer.getArrayBufferAsync(assembly.attribute));
    let matrixError = 0;
    for (let p = 0; p < 3; p++) {
      const actual = Array.from(
        { length: 9 },
        (_, k) =>
          matrix[(p * 64 + Math.floor(k / 3) * 8 + (k % 3)) * 2] +
          matrix[(p * 64 + Math.floor(k / 3) * 8 + (k % 3)) * 2 + 1],
      );
      matrixError = Math.max(
        matrixError,
        Math.hypot(...actual.map((v, k) => v - wanted[p][k])) / Math.hypot(...wanted[p]),
      );
    }
    const pressureClosure = [0, 1, 2].every((p) =>
      [0, 1, 2].every(
        (k) =>
          assemblyState[assembly.indices.force + p * 16 + k * 2] === 0 &&
          assemblyState[assembly.indices.force + p * 16 + k * 2 + 1] === 0,
      ),
    );
    const matrixRepeat = matrix.every((v, i) => v === again[i]);
    const compositionTimings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++) compositionTimings.push(await timed(() => submit()));
    // A separate cost measurement uses the static independent fixture's edge
    // count. It is never a production scheduler or a readback-dependent limit.
    const activeTimings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        activeTimings.push(await timed(() => submit(Math.ceil(referenceEdges.length / 256))));
    const activeEnd = new Uint32Array(
      await renderer.getArrayBufferAsync(assembly.counterAttribute),
    );
    const activeRunComplete =
      activeEnd[assembly.indices.phase] === 2 && activeEnd[assembly.indices.error] === 0;
    cases.push({
      name: "GPU compact list to finite-edge force assembly",
      count: referenceEdges.length,
      matrixError,
      pressureClosure,
      matrixRepeat,
      phase: assemblyState[assembly.indices.phase],
      error: assemblyState[assembly.indices.error],
      activeBatches: Math.ceil(referenceEdges.length / 256),
      submittedBatches: 256,
      timings: compositionTimings,
      activeTimings,
      activeRunComplete,
      pass:
        activeRunComplete &&
        matrixError < 2e-5 &&
        pressureClosure &&
        matrixRepeat &&
        assemblyState[assembly.indices.total] === referenceEdges.length &&
        assemblyState[assembly.indices.phase] === 3 &&
        assemblyState[assembly.indices.error] === 0,
    });

    for (let slot = 0; slot < size; slot++) if (slot % 7 === 0) owners[slot] = 0;
    await check("excluded material cells", boundary);
    owners.fill(1);
    await check("empty boundary set after reset", boundary);
    renderer.compute(overflow.passes as never);
    const failed = new Uint32Array(await renderer.getArrayBufferAsync(overflow.attribute));
    cases.push({
      name: "capacity overflow fails without an out-of-bounds write",
      count: failed[0],
      pass: failed[0] === maximumEdges && failed[1] === 1 && failed[2] === 1,
    });
    for (const [name, length, failed, accepted] of [
      ["GPU source count above capacity", 2, 0, false],
      ["GPU source failure propagates", 0, 1, false],
      ["empty GPU source publishes zero", 0, 0, true],
    ] as [string, number, number, boolean][]) {
      sourceData.set([length, failed]);
      sourceAttribute.needsUpdate = true;
      guarded.attribute.array.fill(31);
      guarded.attribute.needsUpdate = true;
      renderer.compute(guarded.passes as never);
      const output = new Float32Array(await renderer.getArrayBufferAsync(guarded.attribute)),
        state = new Uint32Array(await renderer.getArrayBufferAsync(guarded.counterAttribute));
      cases.push({
        name,
        pass: accepted
          ? state[guarded.indices.phase] === 2 &&
            state[guarded.indices.error] === 0 &&
            output.every((v) => v === 0)
          : state[guarded.indices.phase] === 4 &&
            state[guarded.indices.error] === 1 &&
            output.every((v) => v === 31),
      });
    }
    return {
      level,
      cases,
      capacity: boundary.capacity,
      bytes: boundary.bytes,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    boundary.dispose();
    all.dispose();
    overflow.dispose();
    assembly.dispose();
    guarded.dispose();
  }
}
