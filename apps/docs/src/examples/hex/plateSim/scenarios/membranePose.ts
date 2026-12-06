import { Fn, If, instanceIndex, normalize, storage, uint, uniform, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { turn } from "../crust";
import { createMembranePose } from "../systems/membranePose";

/** Prescribed world-space fields, arbitrary old material frames, and complete
 * failure preservation. Independent RK4 integrates the world-space trajectory;
 * the GPU moves material coordinates through the cached relative map. */
export async function checkMembranePose(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const count = 48,
    inputData = new Float32Array(count * 16),
    fieldData = new Float32Array(count * 24),
    inputAttribute = new StorageBufferAttribute(inputData, 4),
    input = storage(inputAttribute, "vec4", count * 4).toReadOnly(),
    fieldAttribute = new StorageBufferAttribute(fieldData, 4),
    field = storage(fieldAttribute, "vec4", count * 6),
    years = uniform(1);
  const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0),
    cross = (a: number[], b: number[]) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));
  const rotate = (q: number[], v: number[]) => {
    const inner = cross(q, v).map((x, i) => x + q[3] * v[i]),
      outer = cross(q, inner);
    return v.map((x, i) => x + 2 * outer[i]);
  };
  for (let p = 0; p < count; p++) {
    const normal = unit([Math.sin(p + 0.2), Math.cos(p + 0.1), 0.7]),
      angle = 0.7 + p * 0.1,
      q = [...normal.map((v) => v * Math.sin(angle / 2)), Math.cos(angle / 2)],
      rest = unit([Math.cos(p + 0.1), 0.4, Math.sin(p * 0.7 + 0.2)]);
    fieldData.set(q, p * 24);
    fieldData.set(rest, p * 24 + 4);
    fieldData.set(rotate(q, rest), p * 24 + 20);
    inputData.set([0.03, -0.02, 0.01, p === count - 1 ? 0 : 1], p * 16);
    const scale = p === 0 ? 0 : p === 1 ? 1e-15 : 0.08,
      a = scale * Math.cos(p),
      b = scale * Math.sin(p) * 0.3;
    inputData.set([a, b, b * 0.7], p * 16 + 4);
    inputData.set([b, -a * 0.5, b * 0.2], p * 16 + 8);
    inputData.set([b * 0.7, b * 0.2, -a * 0.5], p * 16 + 12);
  }
  // Inactive garbage must not prevent the active physical transaction.
  inputData[count * 16 - 1] = NaN;
  fieldData[(count - 1) * 24] = NaN;
  const initialField = fieldData.slice(),
    initialInput = inputData.slice();
  const pose = createMembranePose({
    count,
    years,
    rotation: (p) => field.element(p.mul(6)),
    spin: (p) => input.element(p.mul(4)).xyz,
    rate: (p) => [
      input.element(p.mul(4).add(1)).xyz,
      input.element(p.mul(4).add(2)).xyz,
      input.element(p.mul(4).add(3)).xyz,
    ],
    active: (p) => input.element(p.mul(4)).w.equal(1),
    write(p, q, delta) {
      field.element(p.mul(6)).assign(q);
      for (let k = 0; k < 3; k++) field.element(p.mul(6).add(k + 2)).assign(vec4(delta[k], 0));
    },
  });
  const move = Fn(() => {
    const p = uint(instanceIndex),
      base = p.mul(6);
    If(pose.failed.not().and(input.element(p.mul(4)).w.equal(1)), () => {
      const r = field.element(base.add(1)).xyz.toVar(),
        delta = vec3(
          field.element(base.add(2)).xyz.dot(r),
          field.element(base.add(3)).xyz.dot(r),
          field.element(base.add(4)).xyz.dot(r),
        ).toVar();
      If(delta.dot(delta).greaterThan(0), () =>
        field.element(base.add(1)).assign(vec4(normalize(r.add(delta)), 0)),
      );
      field
        .element(base.add(5))
        .assign(vec4(turn(field.element(base), field.element(base.add(1)).xyz), 0));
    });
  })()
    .compute(count)
    .setName("plateSimMembranePoseMoveCheck");
  const passes = [...pose.passes, move];
  const reset = () => {
    fieldData.set(initialField);
    inputData.set(initialInput);
    fieldAttribute.needsUpdate = true;
    inputAttribute.needsUpdate = true;
  };
  const submit = (steps = 1) => {
    for (let k = 0; k < steps; k++) renderer.compute(passes as never);
  };
  const read = async () => ({
    field: new Float32Array(await renderer.getArrayBufferAsync(fieldAttribute)),
    failed: new Uint32Array(await renderer.getArrayBufferAsync(pose.controlAttribute))[0] !== 0,
  });
  const same = (a: Float32Array, b: Float32Array) =>
    new Uint32Array(a.buffer).every((v, k) => v === new Uint32Array(b.buffer)[k]);
  const reference = (p: number, time: number) => {
    const offset = p * 16,
      spin = Array.from(initialInput.slice(offset, offset + 3)),
      e = Array.from({ length: 3 }, (_, k) =>
        Array.from(initialInput.slice(offset + 4 + k * 4, offset + 7 + k * 4)),
      );
    const mean = (e[0][0] + e[1][1] + e[2][2]) / 3;
    for (let k = 0; k < 3; k++) e[k][k] -= mean;
    let r = unit(
      rotate(
        Array.from(initialField.slice(p * 24, p * 24 + 4)),
        Array.from(initialField.slice(p * 24 + 4, p * 24 + 7)),
      ),
    );
    const derivative = (at: number[]) => {
      const er = e.map((row) => dot(row, at)),
        radial = dot(at, er),
        spinVelocity = cross(spin, at);
      return at.map((v, k) => spinVelocity[k] + er[k] - v * radial);
    };
    const dt = time / 512;
    for (let k = 0; k < 512; k++) {
      const a = derivative(r),
        b = derivative(r.map((v, i) => v + (dt * a[i]) / 2)),
        c = derivative(r.map((v, i) => v + (dt * b[i]) / 2)),
        d = derivative(r.map((v, i) => v + dt * c[i]));
      r = r.map((v, i) => v + (dt * (a[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6);
    }
    return r;
  };
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [];
  try {
    for (const steps of [1, 4, 16, 64]) {
      reset();
      years.value = 1 / steps;
      submit(steps);
      const result = await read();
      let error = 0;
      for (let p = 0; p < count - 1; p++) {
        const expected = reference(p, 1),
          actual = Array.from(result.field.slice(p * 24 + 20, p * 24 + 23));
        error = Math.max(error, Math.hypot(...actual.map((v, i) => v - expected[i])));
      }
      const rigidDeltaZero = result.field.slice(8, 20).every((v) => v === 0),
        rigidRestExact = result.field.slice(4, 7).every((v, i) => v === initialField[4 + i]),
        weakMap = Math.hypot(...Array.from(result.field.slice(24 + 8, 24 + 20)));
      cases.push({
        name: `world trajectory through arbitrary material frames, ${steps} steps`,
        error,
        rigidDeltaZero,
        rigidRestExact,
        weakMap,
        pass: !result.failed && error < 2e-5 && rigidDeltaZero && rigidRestExact && weakMap > 1e-19,
      });
    }
    reset();
    years.value = 1;
    submit();
    const once = await read();
    reset();
    submit();
    const repeated = await read();
    cases.push({
      name: "identical source transaction repeats every output word",
      pass: !repeated.failed && same(once.field, repeated.field),
    });
    reset();
    years.value = 0;
    submit();
    const zero = await read();
    cases.push({
      name: "zero interval retains all active poses and material coordinates",
      pass:
        !zero.failed &&
        Array.from({ length: count - 1 }, (_, p) =>
          zero.field.slice(p * 24, p * 24 + 7).every((v, i) => v === initialField[p * 24 + i]),
        ).every(Boolean),
    });
    const failures = [
      {
        name: "negative interval",
        change: () => {
          years.value = -0.1;
        },
      },
      {
        name: "exponential accuracy bound exceeded",
        change: () => {
          years.value = 10;
        },
      },
      {
        name: "nonfinite strain on one active plate",
        change: () => {
          inputData[4 * 16 + 4] = NaN;
        },
      },
      {
        name: "nonsymmetric strain on one active plate",
        change: () => {
          inputData[4 * 16 + 5] += 0.01;
        },
      },
      {
        name: "invalid active material-frame quaternion",
        change: () => {
          fieldData[6 * 24] = 2;
        },
      },
    ];
    for (const failure of failures) {
      reset();
      years.value = 1;
      failure.change();
      fieldAttribute.needsUpdate = true;
      inputAttribute.needsUpdate = true;
      const expected = fieldData.slice();
      submit();
      const result = await read();
      cases.push({
        name: failure.name + " preserves all poses, caches and material coordinates",
        pass: result.failed && same(expected, result.field),
      });
    }
    reset();
    years.value = 1;
    submit();
    const recovered = await read();
    cases.push({
      name: "valid work after failure recovers without stale scratch",
      pass: !recovered.failed && same(once.field, recovered.field),
    });
    const timings = [];
    reset();
    years.value = 0.001;
    submit();
    await read();
    if (timed) for (let trial = 0; trial < 3; trial++) timings.push(await timed(() => submit(128)));
    return {
      cases,
      timings,
      bytes: pose.bytes,
      plateCount: count,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pose.dispose();
    move.dispose();
  }
}
