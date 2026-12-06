import {
  Fn,
  If,
  cross,
  float,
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

/** Whole-sphere work/symmetry and continuum checks in the solver's actual
 * tangent coordinates and paired representation, including a sub-ulp update. */
export async function checkPlateMembranePairedOperator(
  renderer: WebGPURenderer,
  level = 9,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const mesh = createPlateTriangleMesh(level),
    n = 2 ** level,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    field = storage(attribute, "vec4", mesh.slots),
    read = storage(attribute, "vec4", mesh.slots).toReadOnly(),
    mode = uniform(0, "int"),
    eta = uniform(1),
    drag = uniform(0),
    correction = uniform(0);
  const pairDot = (a: Node, b: Node) =>
    (["x", "y", "z"] as const).reduce<Node>(
      (sum, axis) => addFloatPair(sum, multiplyFloatPair(vec2(a[axis], 0), b[axis])),
      vec2(0),
    );
  const seed = Fn(() => {
    const slot = uint(instanceIndex),
      out = vec4(0).toVar();
    If(mesh.active(slot), () => {
      const p = mesh.position(slot).toVar(),
        { t, u } = plateTangentFrame(p),
        er = vec3(p.x.mul(1 / Math.sqrt(2)), p.y.mul(-1 / Math.sqrt(2)), 0).toVar(),
        e = er.sub(p.mul(er.dot(p).div(p.dot(p)))).toVar(),
        oscillation = vec3(
          sin(p.y.mul(7)).add(p.z.mul(0.3)),
          sin(p.z.mul(11)).sub(p.x.mul(0.2)),
          sin(p.x.mul(13)).add(p.y.mul(0.4)),
        ).toVar(),
        v = e.toVar();
      If(mode.equal(1), () => {
        v.assign(oscillation);
      });
      If(mode.equal(2), () => {
        v.assign(oscillation.mul(0.7).add(e));
      });
      If(mode.equal(3), () => {
        v.assign(cross(vec3(0.2, -0.3, 0.7), p));
      });
      If(mode.equal(4), () => {
        v.assign(vec3(0));
      });
      out.assign(
        vec4(
          addFloatPair(pairDot(v, t), multiplyFloatPair(pairDot(e, t), correction)),
          addFloatPair(pairDot(v, u), multiplyFloatPair(pairDot(e, u), correction)),
        ),
      );
    });
    field.element(slot).assign(out);
  })()
    .compute(mesh.slots)
    .setName("plateSimPairedMembraneFixtureSeed");
  const operator = createPlateMembranePairedOperator({
    mesh,
    velocity: (slot) => read.element(slot),
    etaH: () => float(eta),
    basal: () => float(drag),
  });
  const cases: Record<string, unknown>[] = [];
  try {
    renderer.compute(operator.passes as never);
    const before = new Uint32Array(await renderer.getArrayBufferAsync(operator.controlAttribute));
    cases.push({
      name: "uninitialized mesh cannot complete paired action",
      pass: before[0] === 0 && before[1] === 0,
    });
    renderer.compute(mesh.passes as never);
    const sample = async (kind: number, viscosity = 1, basal = 0, delta = 0) => {
      mode.value = kind;
      eta.value = viscosity;
      drag.value = basal;
      correction.value = delta;
      renderer.compute(seed);
      renderer.compute(operator.passes as never);
      const [raw, input, status] = await Promise.all([
          renderer.getArrayBufferAsync(operator.attribute),
          renderer.getArrayBufferAsync(attribute),
          renderer.getArrayBufferAsync(operator.controlAttribute),
        ]),
        values = new Float32Array(raw),
        velocities = new Float32Array(input),
        flags = new Uint32Array(status),
        actions = new Float64Array(mesh.slots * 2),
        v = new Float64Array(mesh.slots * 2);
      let work = 0,
        power = 0,
        negative = 0,
        nonfinite = 0;
      for (let slot = 0; slot < mesh.slots; slot++) {
        for (let k = 0; k < 2; k++) {
          const at = slot * 2 + k,
            force = values[slot * 6 + k * 2] + values[slot * 6 + k * 2 + 1],
            speed = velocities[slot * 4 + k * 2] + velocities[slot * 4 + k * 2 + 1];
          actions[at] = force;
          v[at] = speed;
          work += force * speed;
        }
        const p = values[slot * 6 + 4] + values[slot * 6 + 5];
        power += p;
        if (p < 0) negative++;
        if (!values.subarray(slot * 6, slot * 6 + 6).every(Number.isFinite)) nonfinite++;
      }
      return { actions, v, values, flags, work, power, negative, nonfinite };
    };
    const low = await sample(0),
      expected = (88 * Math.PI) / 5,
      error = Math.abs(low.power / expected - 1);
    cases.push({
      name: "paired tangent coordinates retain continuum strain energy",
      power: low.power,
      expected,
      relativeError: error,
      pass: low.flags[0] === 1 && low.flags[1] === 0 && error < 4 / (n * n) + 1e-6,
    });
    const a = await sample(1),
      b = await sample(2);
    for (const [name, s] of [
      ["degree two", low],
      ["oscillatory", a],
    ] as const) {
      const workError = Math.abs(s.work / s.power - 1);
      cases.push({
        name: `${name}: paired force work equals dissipation`,
        workError,
        power: s.power,
        pass:
          s.flags[0] === 1 &&
          s.flags[1] === 0 &&
          s.negative === 0 &&
          s.nonfinite === 0 &&
          workError < 1e-10,
      });
    }
    let aKb = 0,
      bKa = 0;
    for (let k = 0; k < a.actions.length; k++) {
      aKb += a.v[k] * b.actions[k];
      bKa += b.v[k] * a.actions[k];
    }
    const reciprocityError = Math.abs(aKb - bKa) / Math.max(Math.abs(aKb), Math.abs(bKa));
    cases.push({
      name: "paired local resistance has reciprocal work",
      aKb,
      bKa,
      reciprocityError,
      pass: reciprocityError < 1e-10,
    });
    const perturbed = await sample(1, 1, 0, 1e-8);
    let errorSquared = 0,
      signalSquared = 0;
    for (let k = 0; k < a.actions.length; k++) {
      const expected = low.actions[k] * Math.fround(1e-8),
        observed = perturbed.actions[k] - a.actions[k];
      errorSquared += (observed - expected) ** 2;
      signalSquared += expected ** 2;
    }
    const correctionError = Math.sqrt(errorSquared / signalSquared);
    cases.push({
      name: "sub-ulp tangent correction survives assembled action",
      relativeCorrection: 1e-8,
      correctionError,
      pass: correctionError < 1e-4,
    });
    const rigid = await sample(3),
      rigidScale = 4 * Math.PI * (0.2 ** 2 + 0.3 ** 2 + 0.7 ** 2),
      rigidError = rigid.power / rigidScale,
      dragged = await sample(3, 1, 1),
      expectedDrag = (rigidScale * 2) / 3,
      dragError = Math.abs(dragged.power / expectedDrag - 1),
      dragWorkError = Math.abs(dragged.work / dragged.power - 1);
    cases.push({
      name: "rigid motion and physical basal integral",
      rigidError,
      dragError,
      dragWorkError,
      pass:
        rigid.flags[1] === 0 &&
        dragged.flags[1] === 0 &&
        rigidError < 1e-7 &&
        dragError < 4 / (n * n) + 1e-6 &&
        dragWorkError < 1e-10,
    });
    const zero = await sample(4),
      invalid = await sample(1, -1),
      recovered = await sample(1);
    cases.push({
      name: "zero input, invalid resistance and exact recovery",
      pass:
        zero.values.every((v) => v === 0) &&
        zero.flags[1] === 0 &&
        invalid.flags[1] === 1 &&
        invalid.values.every((v) => v === 0) &&
        recovered.flags[1] === 0 &&
        recovered.values.every((v, i) => v === a.values[i]),
    });
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 8; k++) renderer.compute(operator.passes as never);
          }),
        );
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      bytes: operator.bytes,
      meshBytes: mesh.bytes,
      inputBytes: attribute.array.byteLength,
      timingApplications: 8,
      timings,
    };
  } finally {
    seed.dispose();
    operator.dispose();
    mesh.dispose();
  }
}
