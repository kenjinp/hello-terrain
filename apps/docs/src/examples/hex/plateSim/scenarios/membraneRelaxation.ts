import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import {
  Fn,
  If,
  bool,
  float,
  int,
  instanceIndex,
  ivec2,
  min,
  storage,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { isostaticColumn } from "../behaviours/isostaticColumn";
import { createPlateEdgeGeometry } from "../behaviours/plateEdgeGeometry";
import { SEDIMENT_BULK_DENSITY, WATER_DENSITY } from "../behaviours/rockColumns";
import {
  CRUST_DENSITY,
  CRUST_KM_PER_HEIGHT,
  MANTLE_DENSITY,
  NORMAL_CRUST_KM,
  PLANET_RADIUS_KM,
} from "../constants";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { createComputeDispatchGate } from "../systems/computeDispatchGate";
import { createMembraneForces } from "../systems/membraneForces";
import { createMembraneMaterial } from "../systems/membraneMaterial";
import { createMembraneTimeStep } from "../systems/membraneTimeStep";
import { createMoveCrust } from "../systems/moveCrust";
import { createPlateEdgeList } from "../systems/plateEdgeList";
import { createWorld } from "../world";

/** Closed pressure -> equilibrium -> conservative deformation feedback.
 * Fully continental, everywhere above water: the existing homogeneous column
 * model is internally consistent here, without choosing oceanic thermal or
 * implicit-basalt semantics. A small degree-two thickness perturbation decays
 * analytically at lambda=6*C0*k/(1+11*mu), where k is nondimensional dGPE/dC
 * and mu=2*eta_l*H/((eta_a/h)*R²). Source fields stay fixed during each solve.
 * Fixed submitted solve budgets never depend on readback; incomplete/failed
 * work cannot publish motion or advance material. Observations only judge it. */
export async function checkMembraneRelaxation(
  renderer: WebGPURenderer,
  level = 5,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const world = createWorld(
      level,
      { erosion: 0, sediment: 0, collapse: 0, creep: 0 },
      false,
      true,
      true,
    ),
    material = createMembraneMaterial(world),
    bound = createMembraneTimeStep(world, material.rate),
    solidAngle = (4 * Math.PI) / world.cellCount,
    secondsPerMyr = 365.25 * 24 * 60 * 60 * 1e6,
    basalDrag = 1e20 / 200000,
    viscosity = 1e23,
    layerMetres = 100000,
    radius = PLANET_RADIUS_KM * 1000,
    membrane = (2 * viscosity * layerMetres) / (basalDrag * radius * radius),
    pressureScale = (1e12 * secondsPerMyr) / (basalDrag * radius * radius),
    referenceColumn = 40,
    amplitude = 1,
    duration = 10,
    pressureAttribute = new StorageBufferAttribute(new Float32Array(world.slotCount), 1),
    pressure = storage(pressureAttribute, "float", world.slotCount),
    edge = createPlateEdgeGeometry(level),
    edges = createPlateEdgeList(level, () => bool(true)),
    sequence = uniform(0, "uint"),
    requested = uniform(1);
  const prepare = world
    .forEachCell((slot) => {
      const c = world.crust.read[0].element(slot).x.mul(CRUST_KM_PER_HEIGHT).toVar(),
        column = isostaticColumn({
          thickness: vec4(0, 0, c, 0),
          density: vec4(SEDIMENT_BULK_DENSITY, CRUST_DENSITY, CRUST_DENSITY, CRUST_DENSITY),
          anomaly: vec2(0),
          referenceThickness: vec4(0, 0, NORMAL_CRUST_KM, 0),
          referenceAnomaly: vec2(0),
          mantleDensity: float(MANTLE_DENSITY),
          waterDensity: float(WATER_DENSITY),
          gravity: float(9.81),
        });
      // The force assembler rejects any source above its 16/solidAngle bound
      // before gauge subtraction. Invalid columns therefore fail the solve;
      // the helper's zero scratch output never becomes a physical pressure.
      pressure
        .element(slot)
        .assign(
          column.valid.select(
            column.pressureTN.mul(pressureScale / solidAngle),
            float(17 / solidAngle),
          ),
        );
    })
    .setName("plateSimMembraneRelaxationPressure");
  const forces = createMembraneForces({
    plateCount: 48,
    request: bool(true),
    sequence,
    sources: { passes: [prepare], failed: edges.failed },
    projection: {
      cellCount: world.slotCount,
      cellSolidAngle: solidAngle,
      maximumBasal: 1,
      maximumMembrane: 1,
      cell: (slot) => {
        const cell = ivec2(
            int(slot.mod(world.width)).sub(world.n),
            int(slot.div(world.width)).sub(world.n),
          ),
          owner = world.rest.read[0].element(slot).w;
        return {
          plate: owner.greaterThan(0).select(uint(owner.sub(1)), uint(48)),
          position: world.geometry.center(cell),
          basal: float(1),
          membrane: float(membrane),
        };
      },
    },
    contact: {
      edgeCount: 1,
      activeEdgeCount: uint(0),
      maximumSlip: 1,
      maximumNormalResistance: 0,
      edge: () => ({
        first: uint(0),
        second: uint(1),
        before: vec3(1, 0, 0),
        after: vec3(0, 1, 0),
        slip: float(0),
        normalResistance: float(0),
      }),
    },
    pressure: {
      edgeCount: edges.capacity,
      activeEdgeCount: edges.count,
      inputFailed: edges.failed,
      maximumPressure: 16 / solidAngle,
      edge: (index) => {
        const e = edge(edges.encoded(index));
        return {
          first: uint(0),
          second: uint(0),
          before: e.before,
          after: e.after,
          internalFirst: pressure.element(e.slot),
          internalSecond: pressure.element(e.otherSlot),
          external: float(0),
        };
      },
    },
  });
  const publish = Fn(() => {
    If(forces.complete, () => {
      const p = uint(instanceIndex),
        value = (k: number) => {
          const a = forces.amplitude(p, uint(k));
          return a.x.add(a.y);
        };
      world.plates.element(p.mul(3).add(1)).xyz.assign(vec3(value(0), value(1), value(2)));
      world.membraneMotion!.element(p, 0).assign(vec4(value(3), value(4), value(5), value(6)));
      world.membraneMotion!.element(p, 1).assign(vec4(value(7), 0, 0, 0));
    });
  })()
    .compute(48)
    .setName("plateSimMembraneRelaxationPublish");
  const choose = Fn(() => {
    world.clock.element(uint(1)).x.assign(bound.failed.select(-1, min(bound.maximum, requested)));
  })()
    .compute(1)
    .setName("plateSimMembraneRelaxationInterval");
  const move = createMoveCrust(world, material.motion),
    apply = world
      .forEachCell((slot) => {
        world.rest.write[0].element(slot).assign(world.rest.read[1].element(slot));
        world.crust.write[0].element(slot).assign(world.crust.read[1].element(slot));
        world.tag.write[0].element(slot).assign(world.tag.read[1].element(slot));
      })
      .setName("plateSimMembraneRelaxationApply");
  const finish = Fn(() => {
    world.clock.element(uint(0)).x.addAssign(world.years);
  })()
    .compute(1)
    .setName("plateSimMembraneRelaxationFinish");
  const gate = createComputeDispatchGate(),
    transfer = gate.group(
      forces.complete.and(material.pose.failed.not()),
      [move, apply, finish],
      "plateSimMembraneRelaxationMoveGate",
    ),
    afterSolve = [
      publish,
      ...gate.group(
        forces.complete,
        [...bound.passes, choose, ...material.pose.passes],
        "plateSimMembraneRelaxationPrepareGate",
      ),
      ...transfer,
    ],
    batches = Math.max(forces.projection.batches, forces.pressure.batches) + 128;
  const canonical = [0, 0],
    center = [0, 0, 0],
    slots: number[] = [],
    shape = new Float64Array(world.slotCount);
  for (let slot = 0; slot < world.slotCount; slot++) {
    const i = (slot % world.width) - world.n,
      j = Math.floor(slot / world.width) - world.n;
    hexCanonical(i, j, level, canonical);
    if (canonical[0] !== i || canonical[1] !== j) continue;
    slots.push(slot);
    hexCenter(i, j, level, center);
    shape[slot] = center[2] * center[2] - 1 / 3;
    world.rest.data.set(
      [...packDirectionCpu(...(center as [number, number, number])), 0, 1],
      slot * 4,
    );
  }
  const shapeMean = slots.reduce((s, i) => s + shape[i], 0) / slots.length;
  for (const i of slots) shape[i] -= shapeMean;
  const shapeNorm = slots.reduce((s, i) => s + shape[i] * shape[i], 0);
  let nextSequence = 1;
  const configure = () => {
    world.crust.data.fill(0);
    world.tag.data.fill(0);
    world.plates.data.fill(0);
    world.membraneMotion!.data.fill(0);
    world.clock.data.fill(0);
    world.plates.data[3] = 1;
    world.plates.data[7] = 1;
    for (const slot of slots)
      world.crust.data.set(
        [
          (referenceColumn + amplitude * shape[slot]) / CRUST_KM_PER_HEIGHT,
          0,
          materialWordCpu(1, 0),
          80,
        ],
        slot * 4,
      );
    world.plates.attribute.needsUpdate = true;
    for (const field of [world.rest, world.crust, world.tag])
      field.attributes[0].needsUpdate = true;
    forces.reset(renderer);
    renderer.compute(edges.passes as never);
  };
  const measure = (crust: Float32Array) => {
    let total = 0,
      moment = 0,
      minimum = Infinity,
      maximum = -Infinity;
    for (const slot of slots) {
      const c = crust[slot * 4] * CRUST_KM_PER_HEIGHT;
      total += c;
      moment += c * shape[slot];
      minimum = Math.min(minimum, c);
      maximum = Math.max(maximum, c);
    }
    return {
      total,
      amplitude: moment / shapeNorm,
      minimum,
      maximum,
    };
  };
  const observe = async () => {
    const crust = new Float32Array(await renderer.getArrayBufferAsync(world.crust.attributes[0])),
      source = new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute)),
      forceControl = new Uint32Array(await renderer.getArrayBufferAsync(forces.controlAttribute));
    return {
      ...measure(crust),
      time: source[world.clock.offset],
      forcePhase: forceControl[0],
      forceError: forceControl[4],
    };
  };
  const step = () => {
    sequence.value = nextSequence++;
    forces.tick(renderer, batches);
    renderer.compute(afterSolve as never);
  };
  const derivative =
      ((9.81e-6 * (MANTLE_DENSITY - CRUST_DENSITY) * CRUST_DENSITY) / MANTLE_DENSITY) *
      referenceColumn,
    // Derive the reference directly from physical work, not the coefficient
    // passed to projection. For ||E||_F=1, integral |v|²=4*pi/5 and integral
    // 2*(D:D+trace(D)^2)=88*pi/5; membrane/basal resistance ratio is22*etaH.
    lambda =
      (6 * referenceColumn * derivative * 1e12 * secondsPerMyr) /
      (basalDrag * radius * radius + 22 * viscosity * layerMetres),
    cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    timings: unknown[] = [];
  try {
    for (const interval of [2, 1, 0.5]) {
      configure();
      const initial = measure(world.crust.data);
      requested.value = interval;
      if (timed) timings.push(await timed(step));
      else step();
      for (let k = 1; k < duration / interval; k++) step();
      const result = await observe(),
        expected = initial.amplitude * Math.exp(-lambda * duration),
        relativeError = Math.abs(result.amplitude / expected - 1),
        rate = -Math.log(result.amplitude / initial.amplitude) / duration,
        inventoryError = Math.abs(result.total / initial.total - 1);
      cases.push({
        name: `physical pressure relaxation, requested interval ${interval} Myr`,
        initial,
        result,
        expected,
        relativeError,
        rate,
        rateError: Math.abs(rate / lambda - 1),
        inventoryError,
        pass:
          result.forcePhase === 5 &&
          result.forceError === 0 &&
          result.time === duration &&
          result.minimum > 0 &&
          inventoryError < 2e-6 &&
          Math.abs(rate / lambda - 1) < 0.04 &&
          relativeError < 0.004,
      });
    }
    // At a fixed coarse mesh, spatial error can cancel temporal error. Check
    // first-order temporal self-convergence separately from the unchanged
    // continuum amplitude/rate bounds above. The pressure is held through each
    // material interval, so halving it should halve the leading time error.
    const amplitudes = cases.map((c) => (c.result as { amplitude: number }).amplitude),
      differences = [amplitudes[1] - amplitudes[0], amplitudes[2] - amplitudes[1]],
      refinementRatio = differences[0] / differences[1];
    cases.push({
      name: "first-order temporal self-convergence",
      continuumErrors: cases.map((c) => c.relativeError as number),
      differences,
      refinementRatio,
      pass:
        differences[0] > 0 && differences[1] > 0 && refinementRatio > 1.5 && refinementRatio < 2.5,
    });
    configure();
    world.crust.data[slots[Math.floor(slots.length / 2)] * 4] = -1;
    world.crust.attributes[0].needsUpdate = true;
    const initialCrustWords = new Uint32Array(world.crust.data.slice().buffer),
      initialSourceWords = new Uint32Array(world.plates.data.slice().buffer);
    step();
    const rejected = await observe(),
      rejectedCrust = new Uint32Array(
        await renderer.getArrayBufferAsync(world.crust.attributes[0]),
      ),
      rejectedSource = new Uint32Array(await renderer.getArrayBufferAsync(world.plates.attribute));
    cases.push({
      name: "invalid density column rejects pressure before pose/material publication",
      result: rejected,
      pass:
        rejected.forcePhase === 6 &&
        rejected.forceError === 4 &&
        rejected.time === 0 &&
        initialCrustWords.every((v, k) => v === rejectedCrust[k]) &&
        initialSourceWords.every((v, k) => v === rejectedSource[k]),
    });
    configure();
    requested.value = 1;
    step();
    const recovered = await observe();
    cases.push({
      name: "explicit reset after an invalid density column recovers",
      result: recovered,
      pass:
        recovered.forcePhase === 5 &&
        recovered.forceError === 0 &&
        recovered.time === 1 &&
        recovered.minimum > 0,
    });
    return {
      level,
      cases,
      lambda,
      membrane,
      pressureScale,
      batches,
      timings,
      bytes:
        forces.bytes +
        edges.bytes +
        pressureAttribute.array.byteLength +
        material.bytes +
        bound.bytes +
        gate.bytes,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    gate.dispose();
    forces.dispose();
    edges.dispose();
    material.dispose();
    bound.dispose();
    for (const p of [prepare, publish, choose, move, apply, finish]) p.dispose();
  }
}
