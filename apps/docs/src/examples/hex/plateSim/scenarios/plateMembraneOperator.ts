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
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import { createPlateMembraneOperator } from "../systems/plateMembraneOperator";

/** Whole-sphere discrete energy/work, reciprocal work and rigid-motion checks.
 * The degree-two analytic integral is independent of the triangle construction:
 * integral 2*(D:D+trace(D)^2) dOmega = 88*pi/5 for ||E||_F=1.
 * Readbacks observe fixed experiments only; none drives operator execution. */
export async function checkPlateMembraneOperator(
  renderer: WebGPURenderer,
  level = 9,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const mesh = createPlateTriangleMesh(level),
    n = 2 ** level,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    source = storage(attribute, "vec4", mesh.slots),
    read = storage(attribute, "vec4", mesh.slots).toReadOnly(),
    mode = uniform(0, "int"),
    viscosity = uniform(1),
    drag = uniform(0),
    variation = uniform(0);
  const seed = Fn(() => {
    const slot = uint(instanceIndex),
      v = vec3(0).toVar();
    If(mesh.active(slot), () => {
      const p = mesh.position(slot).toVar(),
        er = vec3(p.x.mul(1 / Math.sqrt(2)), p.y.mul(-1 / Math.sqrt(2)), 0).toVar(),
        e = er.sub(p.mul(er.dot(p).div(p.dot(p)))).toVar(),
        arbitrary = vec3(
          sin(p.y.mul(7)).add(p.z.mul(0.3)),
          sin(p.z.mul(11)).sub(p.x.mul(0.2)),
          sin(p.x.mul(13)).add(p.y.mul(0.4)),
        ).toVar();
      If(mode.equal(0), () => {
        v.assign(e);
      });
      If(mode.equal(1), () => {
        v.assign(arbitrary);
      });
      If(mode.equal(2), () => {
        v.assign(arbitrary.mul(0.7).add(e));
      });
      If(mode.equal(3), () => {
        v.assign(cross(vec3(0.2, -0.3, 0.7), p));
      });
      v.subAssign(p.mul(v.dot(p).div(p.dot(p))));
    });
    source.element(slot).assign(vec4(v, 0));
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalMembraneFixtureSeed");
  const operator = createPlateMembraneOperator({
    mesh,
    velocity: (slot) => read.element(slot).xyz,
    basal: () => drag,
    etaH: (a, b, c) =>
      float(viscosity).mul(
        float(1).add(
          mesh.position(a).z.add(mesh.position(b).z).add(mesh.position(c).z).div(3).mul(variation),
        ),
      ),
  });
  const cases: Record<string, unknown>[] = [];
  try {
    // Mesh storage has not been initialized. Its completion gate must reject use.
    renderer.compute(operator.passes as never);
    const before = new Float32Array(await renderer.getArrayBufferAsync(operator.attribute)),
      beforeState = new Uint32Array(await renderer.getArrayBufferAsync(operator.controlAttribute));
    cases.push({
      name: "uninitialized mesh cannot complete",
      pass: beforeState[0] === 0 && beforeState[1] === 0 && before.every((v) => v === 0),
    });
    renderer.compute(mesh.passes as never);
    const positions = new Float32Array(await renderer.getArrayBufferAsync(mesh.attribute));
    const sample = async (sampleMode: number, weight = 1, basal = 0) => {
      mode.value = sampleMode;
      viscosity.value = weight;
      drag.value = basal;
      renderer.compute(seed);
      renderer.compute(operator.passes as never);
      const [raw, vel, state] = await Promise.all([
        renderer.getArrayBufferAsync(operator.attribute),
        renderer.getArrayBufferAsync(attribute),
        renderer.getArrayBufferAsync(operator.controlAttribute),
      ]);
      const actions = new Float32Array(raw),
        velocities = new Float32Array(vel),
        flags = new Uint32Array(state);
      let power = 0,
        work = 0,
        tangentError = 0,
        maxForce = 0,
        nonfinite = 0,
        negative = 0;
      for (let slot = 0; slot < mesh.slots; slot++) {
        const b = slot * 4,
          p = slot * 16;
        const f = actions.subarray(b, b + 3),
          v = velocities.subarray(b, b + 3);
        const magnitude = Math.hypot(...f);
        maxForce = Math.max(maxForce, magnitude);
        tangentError = Math.max(
          tangentError,
          Math.abs(f[0] * positions[p] + f[1] * positions[p + 1] + f[2] * positions[p + 2]),
        );
        power += actions[b + 3];
        work += f[0] * v[0] + f[1] * v[1] + f[2] * v[2];
        if (!actions.subarray(b, b + 4).every(Number.isFinite)) nonfinite++;
        if (actions[b + 3] < 0) negative++;
      }
      return {
        actions,
        velocities,
        flags,
        power,
        work,
        tangentError: tangentError / Math.max(maxForce, 1e-30),
        nonfinite,
        negative,
      };
    };
    const low = await sample(0),
      expected = (88 * Math.PI) / 5,
      relativeEnergyError = Math.abs(low.power / expected - 1);
    cases.push({
      name: "degree-two strain approaches analytic spherical energy",
      power: low.power,
      expected,
      relativeEnergyError,
      pass: low.flags[0] === 1 && low.flags[1] === 0 && relativeEnergyError < 4 / (n * n) + 1e-6,
    });
    for (const [name, s] of [
      ["degree-two", low],
      ["local oscillatory", await sample(1)],
    ] as const) {
      const workError = Math.abs(s.work - s.power) / Math.max(s.power, 1e-30);
      cases.push({
        name: `${name} positive work and tangent action`,
        power: s.power,
        work: s.work,
        workError,
        tangentError: s.tangentError,
        pass:
          s.flags[0] === 1 &&
          s.flags[1] === 0 &&
          s.nonfinite === 0 &&
          s.negative === 0 &&
          s.power > 0 &&
          workError < 3e-5 &&
          s.tangentError < 3e-6,
      });
    }
    const a = await sample(1),
      b = await sample(2);
    let aKb = 0,
      bKa = 0;
    for (let slot = 0; slot < mesh.slots; slot++)
      for (let k = 0; k < 3; k++) {
        const at = slot * 4 + k;
        aKb += a.velocities[at] * b.actions[at];
        bKa += b.velocities[at] * a.actions[at];
      }
    const reciprocityError = Math.abs(aKb - bKa) / Math.max(Math.abs(aKb), Math.abs(bKa), 1e-30);
    cases.push({
      name: "assembled local operator has reciprocal work",
      aKb,
      bKa,
      reciprocityError,
      pass: reciprocityError < 3e-5,
    });
    const rigid = await sample(3),
      rigidPower = rigid.power / (4 * Math.PI * (0.2 ** 2 + 0.3 ** 2 + 0.7 ** 2));
    cases.push({
      name: "rigid rotation has only float32 residual strain",
      power: rigid.power,
      normalizedPower: rigidPower,
      pass:
        rigid.flags[0] === 1 && rigid.flags[1] === 0 && rigid.nonfinite === 0 && rigidPower < 1e-7,
    });
    const zero = await sample(4),
      noViscosity = await sample(1, 0),
      invalid = await sample(1, -1),
      recovered = await sample(1);
    cases.push({
      name: "zero velocity and viscosity give zero action",
      pass:
        zero.flags[0] === 1 &&
        zero.flags[1] === 0 &&
        zero.actions.every((v) => v === 0) &&
        noViscosity.flags[0] === 1 &&
        noViscosity.flags[1] === 0 &&
        noViscosity.actions.every((v) => v === 0),
    });
    cases.push({
      name: "invalid viscosity rejects and reset recovers exactly",
      error: invalid.flags[1],
      pass:
        invalid.flags[1] === 1 &&
        invalid.actions.every((v) => v === 0) &&
        recovered.flags[0] === 1 &&
        recovered.flags[1] === 0 &&
        recovered.actions.every((v, i) => v === a.actions[i]),
    });
    variation.value = 0.8;
    const weightedA = await sample(1),
      weightedB = await sample(2);
    let weightedAKb = 0,
      weightedBKa = 0,
      changedActionSquared = 0,
      originalActionSquared = 0;
    for (let slot = 0; slot < mesh.slots; slot++)
      for (let k = 0; k < 3; k++) {
        const at = slot * 4 + k;
        weightedAKb += weightedA.velocities[at] * weightedB.actions[at];
        weightedBKa += weightedB.velocities[at] * weightedA.actions[at];
        changedActionSquared += (weightedA.actions[at] - a.actions[at]) ** 2;
        originalActionSquared += a.actions[at] ** 2;
      }
    const weightedWorkError = Math.abs(weightedA.work / weightedA.power - 1),
      relativeActionChange = Math.sqrt(changedActionSquared / originalActionSquared),
      weightedReciprocityError =
        Math.abs(weightedAKb - weightedBKa) /
        Math.max(Math.abs(weightedAKb), Math.abs(weightedBKa));
    cases.push({
      name: "spatially varying viscosity preserves work and symmetry",
      power: weightedA.power,
      workError: weightedWorkError,
      reciprocityError: weightedReciprocityError,
      relativeActionChange,
      pass:
        weightedA.flags[1] === 0 &&
        weightedB.flags[1] === 0 &&
        weightedA.power > 0 &&
        relativeActionChange > 0.05 &&
        weightedWorkError < 3e-5 &&
        weightedReciprocityError < 3e-5,
    });
    variation.value = 0;
    const draggedRotation = await sample(3, 1, 1),
      expectedDragPower = ((8 * Math.PI) / 3) * (0.2 ** 2 + 0.3 ** 2 + 0.7 ** 2),
      dragPowerError = Math.abs(draggedRotation.power / expectedDragPower - 1);
    cases.push({
      name: "basal drag has the independent spherical rotation integral",
      power: draggedRotation.power,
      expected: expectedDragPower,
      relativeError: dragPowerError,
      pass: draggedRotation.flags[1] === 0 && dragPowerError < 4 / (n * n) + 1e-6,
    });
    const basalOnly = await sample(1, 0, 1),
      both = await sample(1, 1, 1),
      negativeDrag = await sample(1, 1, -1);
    let superpositionDifference = 0,
      superpositionScale = 0;
    for (let i = 0; i < a.actions.length; i++) {
      superpositionDifference += (both.actions[i] - a.actions[i] - basalOnly.actions[i]) ** 2;
      superpositionScale += both.actions[i] ** 2;
    }
    const superpositionError = Math.sqrt(superpositionDifference / superpositionScale),
      basalWorkError = Math.abs(basalOnly.work / basalOnly.power - 1);
    cases.push({
      name: "basal and membrane actions add with positive work",
      superpositionError,
      basalWorkError,
      pass:
        both.flags[1] === 0 &&
        basalOnly.flags[1] === 0 &&
        basalOnly.power > 0 &&
        basalWorkError < 3e-6 &&
        superpositionError < 3e-6,
    });
    cases.push({
      name: "negative basal resistance rejects",
      pass: negativeDrag.flags[1] === 1 && negativeDrag.actions.every((v) => v === 0),
    });
    // Restore the same uniform-viscosity input for comparable timing.
    await sample(1);
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let repeat = 0; repeat < 16; repeat++) renderer.compute(operator.passes as never);
          }),
        );
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      meshBytes: mesh.bytes,
      operatorBytes: operator.bytes,
      velocityBytes: attribute.array.byteLength,
      passes: operator.passes.length,
      timingApplications: 16,
      timings,
    };
  } finally {
    seed.dispose();
    operator.dispose();
    mesh.dispose();
  }
}
