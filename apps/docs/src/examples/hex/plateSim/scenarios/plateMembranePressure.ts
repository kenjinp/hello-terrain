import { Fn, If, cross, instanceIndex, sin, storage, uint, uniform, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import { createPlateMembranePressure } from "../systems/plateMembranePressure";

/** Whole-sphere pressure/volume adjoint test, including the independent
 * degree-two continuum integral -int grad(r.E.r) dot PEr = -8*pi/5. */
export async function checkPlateMembranePressure(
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
    offset = uniform(0);
  const seed = Fn(() => {
    const slot = uint(instanceIndex),
      value = vec4(0).toVar();
    If(mesh.active(slot), () => {
      const p = mesh.position(slot).toVar(),
        er = vec3(p.x.mul(1 / Math.sqrt(2)), p.y.mul(-1 / Math.sqrt(2)), 0).toVar(),
        e = er.sub(p.mul(er.dot(p).div(p.dot(p)))).toVar(),
        v = e.toVar(),
        q = p.dot(er).add(offset).toVar();
      If(mode.equal(1), () => {
        v.assign(vec3(sin(p.y.mul(7)), sin(p.z.mul(11)), sin(p.x.mul(13))));
      });
      If(mode.equal(2), () => {
        v.assign(cross(vec3(0.2, -0.3, 0.7), p));
      });
      If(mode.equal(3), () => {
        q.assign(offset);
      });
      v.subAssign(p.mul(v.dot(p).div(p.dot(p))));
      value.assign(vec4(v, q));
    });
    source.element(slot).assign(value);
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalPressureFixtureSeed");
  const pressure = createPlateMembranePressure({
    mesh,
    pressure: (slot) => read.element(slot).w,
    velocity: (slot) => read.element(slot).xyz,
  });
  const cases: Record<string, unknown>[] = [];
  try {
    renderer.compute(pressure.passes as never);
    const before = new Float32Array(await renderer.getArrayBufferAsync(pressure.attribute)),
      beforeFlags = new Uint32Array(await renderer.getArrayBufferAsync(pressure.controlAttribute));
    cases.push({
      name: "pressure cannot consume uninitialized mesh",
      pass: beforeFlags[0] === 0 && before.every((v) => v === 0),
    });
    renderer.compute(mesh.passes as never);
    const sample = async (kind: number, gauge = 0) => {
      mode.value = kind;
      offset.value = gauge;
      renderer.compute(seed);
      renderer.compute(pressure.passes as never);
      const [raw, inputs, status] = await Promise.all([
          renderer.getArrayBufferAsync(pressure.attribute),
          renderer.getArrayBufferAsync(attribute),
          renderer.getArrayBufferAsync(pressure.controlAttribute),
        ]),
        out = new Float32Array(raw),
        values = new Float32Array(inputs),
        flags = new Uint32Array(status);
      let forceWork = 0,
        columnWork = 0,
        workScale = 0,
        inflow = 0,
        inflowScale = 0,
        nonfinite = 0;
      for (let slot = 0; slot < mesh.slots; slot++) {
        const b = slot * 4,
          work = out[b] * values[b] + out[b + 1] * values[b + 1] + out[b + 2] * values[b + 2],
          transfer = -out[b + 3] * values[b + 3];
        forceWork += work;
        columnWork += transfer;
        workScale += Math.abs(work) + Math.abs(transfer);
        inflow += out[b + 3];
        inflowScale += Math.abs(out[b + 3]);
        if (!out.subarray(b, b + 4).every(Number.isFinite)) nonfinite++;
      }
      return { out, flags, forceWork, columnWork, workScale, inflow, inflowScale, nonfinite };
    };
    const low = await sample(0),
      expected = (-8 * Math.PI) / 5,
      continuumError = Math.abs(low.forceWork / expected - 1);
    cases.push({
      name: "pressure force approaches independent continuum work",
      forceWork: low.forceWork,
      expected,
      continuumError,
      pass: low.flags[0] === 1 && low.flags[1] === 0 && continuumError < 4 / (n * n) + 1e-6,
    });
    const arbitrary = await sample(1),
      rigid = await sample(2);
    for (const [name, s] of [
      ["degree two", low],
      ["oscillatory", arbitrary],
      ["rigid rotation", rigid],
    ] as const) {
      const workError = Math.abs(s.forceWork - s.columnWork) / Math.max(s.workScale, 1e-30),
        volumeError = Math.abs(s.inflow) / Math.max(s.inflowScale, 1e-30);
      cases.push({
        name: `${name}: pressure/volume work and closed transfer`,
        forceWork: s.forceWork,
        columnWork: s.columnWork,
        workError,
        totalInflow: s.inflow,
        absoluteInflow: s.inflowScale,
        volumeError,
        pass:
          s.flags[0] === 1 &&
          s.flags[1] === 0 &&
          s.nonfinite === 0 &&
          workError < 3e-5 &&
          volumeError < 3e-5,
      });
    }
    const constant = await sample(3, 1024);
    let maxConstantForce = 0,
      unchangedInflow = true;
    for (let slot = 0; slot < mesh.slots; slot++) {
      const b = slot * 4;
      maxConstantForce = Math.max(
        maxConstantForce,
        ...Array.from(constant.out.subarray(b, b + 3), Math.abs),
      );
      if (constant.out[b + 3] !== low.out[b + 3]) unchangedInflow = false;
    }
    cases.push({
      name: "constant pressure gives zero force and unchanged flux",
      maxConstantForce,
      unchangedInflow,
      pass: constant.flags[1] === 0 && maxConstantForce === 0 && unchangedInflow,
    });
    const invalid = await sample(0, NaN),
      recovered = await sample(0);
    cases.push({
      name: "invalid pressure rejects and reset recovers exactly",
      pass:
        invalid.flags[1] === 1 &&
        invalid.out.every((v) => v === 0) &&
        recovered.flags[0] === 1 &&
        recovered.flags[1] === 0 &&
        recovered.out.every((v, i) => v === low.out[i]),
    });
    const timings = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let repeat = 0; repeat < 16; repeat++) renderer.compute(pressure.passes as never);
          }),
        );
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      bytes: pressure.bytes,
      meshBytes: mesh.bytes,
      inputBytes: attribute.array.byteLength,
      passes: pressure.passes.length,
      timingApplications: 16,
      timings,
    };
  } finally {
    seed.dispose();
    pressure.dispose();
    mesh.dispose();
  }
}
