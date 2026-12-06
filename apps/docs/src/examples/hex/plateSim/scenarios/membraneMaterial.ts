import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import { Fn, min, uint, uniform } from "three/tsl";
import type { WebGPURenderer } from "three/webgpu";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { createComputeDispatchGate } from "../systems/computeDispatchGate";
import { createMembraneMaterial } from "../systems/membraneMaterial";
import { createMembraneTimeStep } from "../systems/membraneTimeStep";
import { createMoveCrust } from "../systems/moveCrust";
import { createWorld } from "../world";

/** Existing ownership/column mover driven by prescribed membrane motion.
 * Material transfer uses its existing face reconstruction and provenance law;
 * the new adapter replaces velocity/trajectory only. All evolving work is GPU.
 * Requested fixture intervals are bounded on GPU, never from GPU readback. */
export async function checkMembraneMaterial(
  renderer: WebGPURenderer,
  level = 8,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const world = createWorld(
      level,
      { erosion: 0, sediment: 0, collapse: 0, creep: 0 },
      true,
      true,
      true,
    ),
    material = createMembraneMaterial(world),
    bound = createMembraneTimeStep(world, material.rate),
    requested = uniform(0),
    move = createMoveCrust(world, material.motion);
  const choose = Fn(() => {
    world.clock.element(uint(1)).x.assign(bound.failed.select(-1, min(requested, bound.maximum)));
  })()
    .compute(1)
    .setName("plateSimMembraneMaterialChooseCheck");
  const apply = world
    .forEachCell((slot) => {
      world.rest.write[0].element(slot).assign(world.rest.read[1].element(slot));
      world.crust.write[0].element(slot).assign(world.crust.read[1].element(slot));
      world.tag.write[0].element(slot).assign(world.tag.read[1].element(slot));
      world.provenance!.element(0, slot).assign(world.provenance!.element(1, slot));
    })
    .setName("plateSimMembraneMaterialApplyCheck");
  const gate = createComputeDispatchGate(),
    passes = [
      ...bound.passes,
      choose,
      ...material.pose.passes,
      ...gate.group(material.pose.failed.not(), [move, apply], "plateSimMembraneMaterialGate"),
    ];
  const canonical = [0, 0],
    center = [0, 0, 0],
    valid: number[] = [],
    centers = new Float64Array(world.slotCount * 3),
    columns = [0.9375, 0.0625, 0.03125],
    tracedFractions = [0.25, 0.5, 0.75],
    modes = [0.03, -0.012, 0.015, 0.006, -0.009],
    rotation = [0.01, -0.015, 0.02];
  for (let slot = 0; slot < world.slotCount; slot++) {
    const i = (slot % world.width) - world.n,
      j = Math.floor(slot / world.width) - world.n;
    hexCanonical(i, j, level, canonical);
    if (canonical[0] !== i || canonical[1] !== j) continue;
    valid.push(slot);
    hexCenter(i, j, level, center);
    centers.set(center, slot * 3);
  }
  const configure = (kind: "rigid" | "strain" | "coupled") => {
    world.rest.data.fill(0);
    world.crust.data.fill(0);
    world.tag.data.fill(0);
    world.provenance!.data.fill(0);
    for (const slot of valid) {
      const [x, y, z] = centers.subarray(slot * 3, slot * 3 + 3);
      world.rest.data.set([...packDirectionCpu(x, y, z), columns[1], 1], slot * 4);
      world.crust.data.set([columns[0], 0, materialWordCpu(1, 0), 80], slot * 4);
      world.tag.data[slot * 4 + 3] = columns[2];
      world.provenance!.data.set(
        columns.map((v, k) => v * tracedFractions[k]),
        slot * 4,
      );
    }
    world.plates.data.fill(0);
    world.plates.data[3] = 1;
    world.plates.data[7] = 1;
    if (kind !== "strain") world.plates.data.set(rotation, 4);
    world.membraneMotion!.data.fill(0);
    if (kind !== "rigid") world.membraneMotion!.data.set(modes, 0);
    world.plates.attribute.needsUpdate = true;
    for (const field of [world.rest, world.crust, world.tag])
      field.attributes[0].needsUpdate = true;
    world.uniforms.mountainRate.value = 0;
  };
  const submit = (steps: number) => {
    for (let k = 0; k < steps; k++) renderer.compute(passes as never);
  };
  const read = async () => {
    const source = new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute));
    return {
      rest: new Float32Array(await renderer.getArrayBufferAsync(world.rest.attributes[0])),
      crust: new Float32Array(await renderer.getArrayBufferAsync(world.crust.attributes[0])),
      tag: new Float32Array(await renderer.getArrayBufferAsync(world.tag.attributes[0])),
      provenance: source.slice(
        world.provenance!.offset,
        world.provenance!.offset + world.slotCount * 4,
      ),
      interval: source[world.clock.offset + 4],
      failed:
        new Uint32Array(await renderer.getArrayBufferAsync(material.pose.controlAttribute))[0] !==
        0,
    };
  };
  // Double-precision RK4 of dM/dt=-A*M supplies the inverse continuum flow.
  const referenceMap = (spin: number[], e: number[][], time: number) => {
    const a = e.map((row) => row.slice());
    a[0][1] -= spin[2];
    a[0][2] += spin[1];
    a[1][0] += spin[2];
    a[1][2] -= spin[0];
    a[2][0] -= spin[1];
    a[2][1] += spin[0];
    let matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const derivative = (m: number[]) =>
      m.map((_, i) => -a[Math.floor(i / 3)].reduce((s, v, k) => s + v * m[k * 3 + (i % 3)], 0));
    const dt = time / 256;
    for (let k = 0; k < 256; k++) {
      const a = derivative(matrix),
        b = derivative(matrix.map((v, i) => v + (dt * a[i]) / 2)),
        c = derivative(matrix.map((v, i) => v + (dt * b[i]) / 2)),
        d = derivative(matrix.map((v, i) => v + dt * c[i]));
      matrix = matrix.map((v, i) => v + (dt * (a[i] + 2 * b[i] + 2 * c[i] + d[i])) / 6);
    }
    return matrix;
  };
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    cold: unknown[] = [];
  const duration = 0.2,
    rateBound = Math.hypot(...rotation) + Math.hypot(...modes),
    steps = Math.max(1, Math.ceil((duration * rateBound) / (0.06 * world.cellAngle)));
  let prior: Awaited<ReturnType<typeof read>> | undefined;
  try {
    for (const kind of ["rigid", "strain", "coupled"] as const) {
      configure(kind);
      requested.value = duration / steps;
      if (timed && kind === "rigid") cold.push(await timed(() => submit(1)));
      else submit(1);
      submit(steps - 1);
      const result = await read(),
        totals = [0, 0, 0],
        traced = [0, 0, 0],
        squared = [0, 0, 0];
      let minimum = Infinity,
        maximum = -Infinity,
        owners = true,
        maximumRigidError = 0;
      const spin = kind === "strain" ? [0, 0, 0] : rotation,
        e = Array.from({ length: 3 }, () => [0, 0, 0]);
      if (kind !== "rigid")
        for (let mode = 0; mode < 5; mode++) {
          const basis = sphericalMembraneBasis(mode);
          for (let row = 0; row < 3; row++)
            for (let col = 0; col < 3; col++)
              e[row][col] += Math.fround(modes[mode]) * basis[row][col];
        }
      const inverse = referenceMap(spin, e, duration);
      let observedMoment = 0,
        expectedMoment = 0,
        referenceDeviation = 0;
      for (const slot of valid) {
        const r = Array.from(centers.subarray(slot * 3, slot * 3 + 3)),
          mapped = [0, 1, 2].map((row) =>
            inverse.slice(row * 3, row * 3 + 3).reduce((s, v, k) => s + v * r[k], 0),
          ),
          density = Math.hypot(...mapped) ** -3,
          potential = e.reduce(
            (sum, row, i) => sum + r[i] * row.reduce((s, v, j) => s + v * r[j], 0),
            0,
          ),
          actual = [result.crust[slot * 4], result.rest[slot * 4 + 2], result.tag[slot * 4 + 3]];
        owners &&= result.rest[slot * 4 + 3] === 1;
        for (let k = 0; k < 3; k++) {
          totals[k] += actual[k];
          traced[k] += result.provenance[slot * 4 + k];
          minimum = Math.min(minimum, actual[k] / columns[k]);
          maximum = Math.max(maximum, actual[k] / columns[k]);
          squared[k] += (actual[k] / columns[k] - density) ** 2;
          if (kind === "rigid")
            maximumRigidError = Math.max(maximumRigidError, Math.abs(actual[k] / columns[k] - 1));
        }
        observedMoment += (actual[0] / columns[0] - 1) * potential;
        expectedMoment += (density - 1) * potential;
        referenceDeviation += (density - 1) ** 2;
      }
      const provenanceError = Math.max(
          ...traced.map((v, k) =>
            Math.abs(v / (valid.length * columns[k] * tracedFractions[k]) - 1),
          ),
        ),
        inventoryError = Math.max(
          ...totals.map((v, k) => Math.abs(v / (valid.length * columns[k]) - 1)),
        ),
        densityError = Math.sqrt(Math.max(...squared) / valid.length),
        momentError = kind === "rigid" ? 0 : Math.abs(observedMoment / expectedMoment - 1);
      cases.push({
        name: `full conservative mover with ${kind} membrane motion`,
        steps,
        inventoryError,
        provenanceError,
        densityError,
        momentError,
        referenceRmsDeviation: Math.sqrt(referenceDeviation / valid.length),
        maximumRigidError,
        minimum,
        maximum,
        owners,
        pass:
          !result.failed &&
          Math.abs(result.interval / (duration / steps) - 1) < 1e-6 &&
          provenanceError < 2e-6 &&
          inventoryError < 2e-6 &&
          densityError < 2e-3 &&
          momentError < (level >= 7 ? 0.03 : 0.15) &&
          maximumRigidError < 2e-5 &&
          minimum >= 0 &&
          owners,
      });
      prior = result;
    }
    // Sharp contacts and smooth ramps exercise both reconstruction branches
    // at the full GPU-selected bound, with no host interval adaptation.
    configure("coupled");
    // Two adjoining plates share one continuous physical velocity field.
    // Their interface still exercises owner/origin transfer and provenance.
    world.plates.data.copyWithin(12, 0, 12);
    world.membraneMotion!.data.copyWithin(20, 0, 20);
    const original = [0, 0, 0],
      originalTrace = [0, 0, 0];
    for (const slot of valid) {
      const [x, y, z] = centers.subarray(slot * 3, slot * 3 + 3),
        values = [0.2 + (x > 0 ? 1.5 : 0), Math.max(0, y) * 0.75, 0.5 * (1 + Math.sin(31 * z))];
      world.crust.data[slot * 4] = values[0];
      const owner = z > 0 ? 2 : 1;
      world.rest.data[slot * 4 + 3] = owner;
      world.crust.data[slot * 4 + 2] = materialWordCpu(owner, 0);
      world.rest.data[slot * 4 + 2] = values[1];
      world.tag.data[slot * 4 + 3] = values[2];
      for (let k = 0; k < 3; k++) {
        world.provenance!.data[slot * 4 + k] = values[k] * tracedFractions[k];
        original[k] += Math.fround(values[k]);
        originalTrace[k] += Math.fround(values[k] * tracedFractions[k]);
      }
    }
    requested.value = 1e6;
    submit(16);
    const sharp = await read(),
      total = [0, 0, 0],
      totalTrace = [0, 0, 0];
    let owners = true,
      minimum = Infinity,
      traceExcess = 0;
    for (const slot of valid) {
      owners &&= sharp.rest[slot * 4 + 3] === 1 || sharp.rest[slot * 4 + 3] === 2;
      const values = [sharp.crust[slot * 4], sharp.rest[slot * 4 + 2], sharp.tag[slot * 4 + 3]];
      for (let k = 0; k < 3; k++) {
        total[k] += values[k];
        totalTrace[k] += sharp.provenance[slot * 4 + k];
        minimum = Math.min(minimum, values[k], sharp.provenance[slot * 4 + k]);
        traceExcess = Math.max(traceExcess, sharp.provenance[slot * 4 + k] - values[k]);
      }
    }
    const inventoryError = Math.max(...total.map((v, k) => Math.abs(v / original[k] - 1))),
      provenanceError = Math.max(...totalTrace.map((v, k) => Math.abs(v / originalTrace[k] - 1)));
    cases.push({
      name: "GPU-bounded two-plate sharp and smooth columns conserve rock and passive provenance",
      interval: sharp.interval,
      inventoryError,
      provenanceError,
      minimum,
      traceExcess,
      owners,
      pass:
        !sharp.failed &&
        sharp.interval > 0 &&
        sharp.interval < requested.value &&
        inventoryError < 2e-6 &&
        provenanceError < 2e-6 &&
        owners &&
        minimum >= 0 &&
        traceExcess <= 1e-6,
    });
    prior = sharp;
    requested.value = -0.1;
    submit(1);
    const rejected = await read();
    const exact = (a: Float32Array, b: Float32Array) =>
      new Uint32Array(a.buffer).every((v, k) => v === new Uint32Array(b.buffer)[k]);
    cases.push({
      name: "failed pose suppresses the whole material step on GPU",
      pass:
        rejected.failed &&
        !!prior &&
        exact(prior.rest, rejected.rest) &&
        exact(prior.crust, rejected.crust) &&
        exact(prior.tag, rejected.tag) &&
        exact(prior.provenance, rejected.provenance),
    });
    configure("coupled");
    requested.value = duration / steps;
    submit(1);
    await read();
    const timings: unknown[] = [];
    if (timed) for (let trial = 0; trial < 3; trial++) timings.push(await timed(() => submit(8)));
    return {
      level,
      steps,
      cases,
      cold,
      timings,
      bytes: material.bytes + gate.bytes + bound.bytes,
      provenanceBytes: world.provenance!.bytes,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    material.dispose();
    bound.dispose();
    choose.dispose();
    gate.dispose();
    move.dispose();
    apply.dispose();
  }
}
