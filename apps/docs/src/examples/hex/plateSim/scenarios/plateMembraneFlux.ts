import { Fn, If, instanceIndex, storage, uint, uniform, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, Vector3, type WebGPURenderer } from "three/webgpu";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import { createPlateMembraneFlux } from "../systems/plateMembraneFlux";
import { createPlateMembranePressure } from "../systems/plateMembranePressure";

/** Observer checks for the local weak form plus a separately represented rigid
 * background. This does not replace the stricter matrix perturbation witness. */
export async function checkPlateMembraneFlux(
  renderer: WebGPURenderer,
  level = 3,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const mesh = createPlateTriangleMesh(level),
    scale = uniform(1),
    rotation = uniform(new Vector3()),
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    source = storage(attribute, "vec4", mesh.slots),
    flux = createPlateMembraneFlux({
      mesh,
      velocity: (slot) => source.element(slot).xyz,
      rotation,
    }),
    pressure = createPlateMembranePressure({
      mesh,
      velocity: (slot) => source.element(slot).xyz,
      pressure: (slot) => source.element(slot).w,
    }),
    seed = Fn(() => {
      const slot = uint(instanceIndex);
      source.element(slot).assign(vec4(0));
      If(mesh.active(slot), () => {
        const p = mesh.position(slot).toVar(),
          er = vec3(p.x.mul(1 / Math.sqrt(2)), p.y.mul(-1 / Math.sqrt(2)), 0),
          v = er.sub(p.mul(er.dot(p).div(p.dot(p)))).mul(scale);
        source.element(slot).assign(
          vec4(
            v,
            p.x
              .mul(p.x)
              .sub(p.y.mul(p.y))
              .mul(1 / Math.sqrt(2)),
          ),
        );
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimLocalFluxFixtureSeed");
  const cases: Record<string, unknown>[] = [],
    timings: unknown[] = [];
  try {
    renderer.compute(flux.passes as never);
    const before = new Uint32Array(await renderer.getArrayBufferAsync(flux.controlAttribute));
    cases.push({ name: "uninitialized mesh cannot complete material flux", pass: before[0] === 0 });
    renderer.compute(mesh.passes as never);
    const topology = new Float32Array(await renderer.getArrayBufferAsync(mesh.attribute)),
      reverse = new Int32Array(mesh.slots * 6).fill(-1);
    let edgeEnds = 0,
      missingReverse = 0;
    for (let slot = 0; slot < mesh.slots; slot++)
      for (let k = 0; k < 6; k++) {
        const neighbor = topology[slot * 16 + 4 + 2 * k];
        if (neighbor < 0) continue;
        edgeEnds++;
        for (let j = 0; j < 6; j++)
          if (topology[neighbor * 16 + 4 + 2 * j] === slot)
            reverse[slot * 6 + k] = neighbor * 6 + j;
        if (reverse[slot * 6 + k] < 0) missingReverse++;
      }
    const sample = async (amplitude: number, omega: [number, number, number]) => {
      scale.value = amplitude;
      rotation.value.set(...omega);
      renderer.compute(seed);
      renderer.compute(flux.passes as never);
      renderer.compute(pressure.passes as never);
      const [raw, ref, input, control] = await Promise.all([
          renderer.getArrayBufferAsync(flux.attribute),
          renderer.getArrayBufferAsync(pressure.attribute),
          renderer.getArrayBufferAsync(attribute),
          renderer.getArrayBufferAsync(flux.controlAttribute),
        ]),
        entries = new Float32Array(raw),
        values = Float32Array.from(
          { length: mesh.slots * 12 },
          (_, index) => entries[Math.floor(index / 12) * 14 + (index % 12)],
        ),
        reference = new Float32Array(ref),
        field = new Float32Array(input),
        flags = Array.from(new Uint32Array(control));
      let unequal = 0,
        inflowNorm = 0,
        difference = 0,
        divergenceDifference = 0,
        maxDivergence = 0,
        maxInflow = 0,
        work = 0,
        volumeWork = 0;
      const inflow = new Float64Array(mesh.slots);
      for (let slot = 0; slot < mesh.slots; slot++) {
        let rate = 0;
        for (let k = 0; k < 6; k++) {
          const at = slot * 6 + k,
            other = reverse[at];
          if (other < 0) continue;
          if (
            values[at * 2] !== -values[other * 2] ||
            values[at * 2 + 1] !== -values[other * 2 + 1]
          )
            unequal++;
          rate -= values[at * 2] + values[at * 2 + 1];
        }
        inflow[slot] = rate;
        maxInflow = Math.max(maxInflow, Math.abs(rate));
        inflowNorm += reference[slot * 4 + 3] ** 2;
        difference += (rate - reference[slot * 4 + 3]) ** 2;
        const divergence = entries[slot * 14 + 12] + entries[slot * 14 + 13];
        maxDivergence = Math.max(maxDivergence, Math.abs(divergence));
        divergenceDifference += (-divergence - reference[slot * 4 + 3]) ** 2;
        for (let k = 0; k < 3; k++) work += field[slot * 4 + k] * reference[slot * 4 + k];
        volumeWork += field[slot * 4 + 3] * rate;
      }
      return {
        values,
        inflow,
        flags,
        unequal,
        maxInflow,
        maxDivergence,
        relativeDivergenceError: Math.sqrt(
          divergenceDifference / Math.max(inflowNorm, Number.MIN_VALUE),
        ),
        relativeInflowError: Math.sqrt(difference / Math.max(inflowNorm, Number.MIN_VALUE)),
        work,
        volumeWork,
        workError:
          Math.abs(work + volumeWork) /
          Math.max(Math.abs(work), Math.abs(volumeWork), Number.MIN_VALUE),
      };
    };
    const local = await sample(1, [0, 0, 0]);
    cases.push({
      name: "paired edge transfer is exactly antisymmetric",
      edgeEnds,
      missingReverse,
      unequal: local.unequal,
      pass:
        local.flags[0] === 1 && local.flags[1] === 0 && missingReverse === 0 && local.unequal === 0,
    });
    cases.push({
      name: "local inflow and pressure work retain the existing weak form",
      relativeInflowError: local.relativeInflowError,
      relativeDivergenceError: local.relativeDivergenceError,
      workError: local.workError,
      pass:
        local.relativeInflowError < 3e-6 &&
        local.relativeDivergenceError < 3e-6 &&
        local.workError < 3e-6,
    });
    const rigid = await sample(0, [0.2, -0.3, 0.7]);
    cases.push({
      name: "rigid stream-function differences telescope at each node",
      maxInflow: rigid.maxInflow,
      maxDivergence: rigid.maxDivergence,
      unequal: rigid.unequal,
      pass:
        rigid.flags[1] === 0 &&
        rigid.unequal === 0 &&
        rigid.maxInflow < 1e-12 &&
        rigid.maxDivergence === 0,
    });
    const tiny = await sample(1e-8, [0, 0, 0]),
      mixed = await sample(1e-8, [0.2, -0.3, 0.7]);
    let error = 0,
      norm = 0;
    for (let at = 0; at < tiny.values.length; at += 2) {
      const expected = tiny.values[at] + tiny.values[at + 1],
        observed =
          mixed.values[at] - rigid.values[at] + (mixed.values[at + 1] - rigid.values[at + 1]);
      error += (observed - expected) ** 2;
      norm += expected * expected;
    }
    const correctionError = Math.sqrt(error / norm);
    cases.push({
      name: "separate local correction survives a large rigid background",
      correctionError,
      pass: mixed.flags[1] === 0 && mixed.unequal === 0 && correctionError < 1e-4,
    });
    const zero = await sample(0, [0, 0, 0]),
      bad = await sample(Number.NaN, [0, 0, 0]),
      badRotation = await sample(0, [Number.NaN, 0, 0]),
      recovered = await sample(1, [0, 0, 0]);
    cases.push({
      name: "zero, invalid input and exact recovery",
      pass:
        zero.flags[1] === 0 &&
        zero.values.every((v) => v === 0) &&
        bad.flags[1] !== 0 &&
        badRotation.flags[1] !== 0 &&
        recovered.flags[1] === 0 &&
        recovered.values.every((v, i) => v === local.values[i]),
    });
    if (timed)
      for (let repeat = 0; repeat < 3; repeat++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 8; k++) renderer.compute(flux.passes as never);
          }),
        );
    return { level, pass: cases.every((c) => c.pass), cases, bytes: flux.bytes, timings };
  } finally {
    seed.dispose();
    flux.dispose();
    pressure.dispose();
    mesh.dispose();
  }
}
