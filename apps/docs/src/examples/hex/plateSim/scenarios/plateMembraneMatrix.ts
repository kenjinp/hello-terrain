import {
  Fn,
  If,
  cross,
  instanceIndex,
  sin,
  storage,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import {
  createPlateMembranePairedOperator,
  plateTangentFrame,
} from "../systems/plateMembranePairedOperator";
import { createPlateMembraneMatrix } from "../systems/plateMembraneMatrix";
import { createPlateMembraneMatrixOperator } from "../systems/plateMembraneMatrixOperator";

/** Sparse-cache comparison to the original element action. The reference also
 * reports independent element dissipation; no cache entry constructs targets. */
export async function checkPlateMembraneMatrix(
  renderer: WebGPURenderer,
  level = 3,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const mesh = createPlateTriangleMesh(level),
    mode = uniform(0, "int"),
    eta = uniform(1),
    drag = uniform(0),
    invalidInput = uniform(Number.NaN),
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    field = storage(attribute, "vec4", mesh.slots),
    pairDot = (v: Node, d: Node) =>
      (["x", "y", "z"] as const).reduce<Node>(
        (sum, axis) => addFloatPair(sum, multiplyFloatPair(vec2(v[axis], 0), d[axis])),
        vec2(0),
      ),
    matrix = createPlateMembraneMatrix({
      mesh,
      etaH: () => eta,
      basal: () => drag,
      batchSize: level <= 3 ? 128 : 16384,
    }),
    operator = createPlateMembraneMatrixOperator({
      matrix,
      velocity: (slot) => field.element(slot),
    }),
    reference = createPlateMembranePairedOperator({
      mesh,
      etaH: () => eta,
      basal: () => drag,
      velocity: (slot) => field.element(slot),
    }),
    seed = Fn(() => {
      const slot = uint(instanceIndex);
      field.element(slot).assign(vec4(0));
      If(mode.equal(4), () => {
        field.element(slot).assign(vec4(invalidInput));
      });
      If(mesh.active(slot), () => {
        const p = mesh.position(slot),
          { t, u } = plateTangentFrame(p),
          er = vec3(p.x.mul(1 / Math.sqrt(2)), p.y.mul(-1 / Math.sqrt(2)), 0),
          v = er.sub(p.mul(er.dot(p).div(p.dot(p)))).toVar();
        If(mode.equal(1), () => {
          v.assign(
            vec3(
              sin(p.y.mul(7)).add(p.z.mul(0.3)),
              sin(p.z.mul(11)).sub(p.x.mul(0.2)),
              sin(p.x.mul(13)).add(p.y.mul(0.4)),
            ),
          );
        });
        If(mode.equal(2), () => {
          v.assign(cross(vec3(0.2, -0.3, 0.7), p));
        });
        If(mode.equal(3).or(mode.equal(4)), () => {
          v.assign(vec3(0));
        });
        field.element(slot).assign(vec4(pairDot(v, t), pairDot(v, u)));
        If(mode.equal(5), () => {
          field.element(slot).assign(vec4(invalidInput));
        });
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimMatrixFixtureSeed");
  const cases: Record<string, unknown>[] = [],
    timings: unknown[] = [];
  const sample = async (kind: number) => {
    mode.value = kind;
    renderer.compute(seed);
    renderer.compute(reference.passes as never);
    renderer.compute(operator.passes as never);
    const [raw, ref, input, control, assembled] = await Promise.all([
        renderer.getArrayBufferAsync(operator.attribute),
        renderer.getArrayBufferAsync(reference.attribute),
        renderer.getArrayBufferAsync(attribute),
        renderer.getArrayBufferAsync(operator.controlAttribute),
        renderer.getArrayBufferAsync(matrix.controlAttribute),
      ]),
      actual = new Float32Array(raw),
      expected = new Float32Array(ref),
      velocity = new Float32Array(input),
      flags = Array.from(new Uint32Array(control)),
      matrixFlags = Array.from(new Uint32Array(assembled));
    let error = 0,
      norm = 0,
      speed = 0,
      work = 0,
      power = 0;
    const action = new Float64Array(mesh.slots * 2),
      v = new Float64Array(mesh.slots * 2);
    for (let slot = 0; slot < mesh.slots; slot++) {
      for (let k = 0; k < 2; k++) {
        const at = slot * 4 + k * 2,
          rt = slot * 6 + k * 2,
          a = actual[at] + actual[at + 1],
          b = expected[rt] + expected[rt + 1],
          c = velocity[at] + velocity[at + 1];
        error += (a - b) ** 2;
        norm += b * b;
        speed += c * c;
        work += a * c;
        action[slot * 2 + k] = a;
        v[slot * 2 + k] = c;
      }
      power += expected[slot * 6 + 4] + expected[slot * 6 + 5];
    }
    return {
      actual,
      action,
      v,
      flags,
      matrixFlags,
      relativeError: Math.sqrt(error / Math.max(norm, Number.MIN_VALUE)),
      absoluteError: Math.sqrt(error / Math.max(speed, Number.MIN_VALUE)),
      work,
      power,
      workError: Math.abs(work - power) / Math.max(Math.abs(power), Number.MIN_VALUE),
    };
  };
  try {
    renderer.compute(operator.passes as never);
    const initial = new Uint32Array(await renderer.getArrayBufferAsync(operator.controlAttribute));
    cases.push({
      name: "unassembled matrix cannot complete action",
      pass: initial[0] === 0 && initial[1] === 1,
    });
    renderer.compute(mesh.passes as never);
    if (timed) timings.push(await timed(() => renderer.compute(matrix.geometryPasses as never)));
    else renderer.compute(matrix.geometryPasses as never);
    let topology;
    if (level <= 3) {
      const [edgeRaw, meshRaw, mapRaw] = await Promise.all([
        renderer.getArrayBufferAsync(matrix.edges.attribute),
        renderer.getArrayBufferAsync(mesh.attribute),
        renderer.getArrayBufferAsync(matrix.mapAttribute),
      ]);
      const edgeData = new Uint32Array(edgeRaw),
        meshData = new Float32Array(meshRaw),
        mapData = new Uint32Array(mapRaw),
        failures = [];
      for (let i = 0; i < edgeData[0]; i++) {
        const encoded = edgeData[i + 3],
          slot = Math.floor(encoded / 6),
          side = encoded % 6,
          neighbor = meshData[slot * 16 + 4 + side * 2];
        let matches = 0;
        for (let k = 0; k < 6; k++) if (meshData[neighbor * 16 + 4 + k * 2] === slot) matches++;
        if (matches !== 1 || mapData[encoded * 2] !== neighbor) {
          if (failures.length < 12)
            failures.push({ encoded, slot, side, neighbor, matches, mapped: mapData[encoded * 2] });
        }
      }
      topology = { flags: Array.from(edgeData.slice(0, 3)), failures };
    }
    renderer.compute(matrix.begin as never);
    renderer.compute(matrix.batch as never);
    renderer.compute(operator.passes as never);
    const partial = new Uint32Array(await renderer.getArrayBufferAsync(matrix.controlAttribute)),
      partialAction = new Uint32Array(
        await renderer.getArrayBufferAsync(operator.controlAttribute),
      );
    cases.push({
      name: "partial batched assembly cannot complete cached action",
      flags: Array.from(partial),
      pass:
        partial[0] === 0 &&
        partial[1] === 0 &&
        partial[4] === matrix.batchSize &&
        partialAction[0] === 0 &&
        partialAction[1] === 1,
    });
    if (timed) timings.push(await timed(() => renderer.compute(matrix.passes as never)));
    else renderer.compute(matrix.passes as never);
    const low = await sample(0),
      high = await sample(1),
      rigid = await sample(2);
    for (const [name, s] of [
      ["degree two", low],
      ["oscillatory", high],
    ] as const)
      cases.push({
        name: name + " cached action matches element action and power",
        flags: s.flags,
        matrixFlags: s.matrixFlags,
        relativeError: s.relativeError,
        absoluteError: s.absoluteError,
        workError: s.workError,
        pass:
          s.flags[0] === 1 &&
          s.flags[1] === 0 &&
          s.relativeError < 1e-6 &&
          s.work > 0 &&
          s.workError < 1e-9,
      });
    cases.push({
      name: "rigid field retains element action without a spurious cache force",
      absoluteError: rigid.absoluteError,
      relativeError: rigid.relativeError,
      pass: rigid.flags[1] === 0 && rigid.absoluteError < 1e-10,
    });
    let ab = 0,
      ba = 0;
    for (let k = 0; k < low.action.length; k++) {
      ab += low.v[k] * high.action[k];
      ba += high.v[k] * low.action[k];
    }
    const reciprocityError = Math.abs(ab - ba) / Math.sqrt(low.work * high.work);
    cases.push({
      name: "single stored off-diagonal block has reciprocal work",
      reciprocityError,
      pass: reciprocityError < 1e-10,
    });
    const ignored = await sample(4),
      bad = await sample(5);
    cases.push({
      name: "inactive folded duplicates do not inject nonfinite velocity",
      pass:
        ignored.flags[0] === 1 && ignored.flags[1] === 0 && ignored.actual.every((v) => v === 0),
    });
    cases.push({
      name: "nonfinite active velocity prevents complete action",
      pass: bad.flags[1] !== 0 && bad.actual.every((v) => v === 0),
    });
    drag.value = 1;
    renderer.compute(matrix.passes as never);
    const basal = await sample(2);
    cases.push({
      name: "basal resistance composes with cached internal action",
      relativeError: basal.relativeError,
      workError: basal.workError,
      pass: basal.flags[1] === 0 && basal.relativeError < 1e-6 && basal.workError < 1e-9,
    });
    eta.value = -1;
    renderer.compute(matrix.passes as never);
    const invalid = await sample(1);
    cases.push({
      name: "invalid reassembly prevents cached action",
      matrixFlags: invalid.matrixFlags,
      pass:
        invalid.matrixFlags[1] !== 0 &&
        invalid.flags[0] === 0 &&
        invalid.flags[1] !== 0 &&
        invalid.actual.every((v) => v === 0),
    });
    eta.value = 0;
    drag.value = 0;
    renderer.compute(matrix.passes as never);
    const zero = await sample(1);
    cases.push({
      name: "zero resistance rebuild clears old coefficients",
      pass: zero.flags[0] === 1 && zero.flags[1] === 0 && zero.actual.every((v) => v === 0),
    });
    eta.value = 1;
    renderer.compute(matrix.geometryPasses as never);
    renderer.compute(matrix.passes as never);
    const recovered = await sample(1);
    cases.push({
      name: "topology rebuild is independent of atomic edge order",
      pass: recovered.flags[1] === 0 && recovered.actual.every((v, i) => v === high.actual[i]),
    });
    let assemblyBatchTiming;
    if (timed)
      assemblyBatchTiming = await timed(() => {
        renderer.compute(matrix.begin as never);
        for (let k = 0; k < matrix.assemblyBatches; k++) renderer.compute(matrix.batch as never);
      });
    if (timed)
      for (let repeat = 0; repeat < 3; repeat++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 16; k++) renderer.compute(operator.passes as never);
          }),
        );
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      topology,
      matrixBytes: matrix.bytes,
      operatorBytes: operator.bytes,
      meshBytes: mesh.bytes,
      matrixBindingBytes: matrix.attribute.array.byteLength,
      batchSize: matrix.batchSize,
      assemblyBatches: matrix.assemblyBatches,
      timings,
      assemblyBatchTiming,
    };
  } finally {
    seed.dispose();
    operator.dispose();
    matrix.dispose();
    reference.dispose();
    mesh.dispose();
  }
}
