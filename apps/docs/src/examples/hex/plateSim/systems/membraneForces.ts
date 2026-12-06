import { Fn, If, Loop, float, instanceIndex, max, sqrt, storage, uint, vec2 } from "three/tsl";
import {
  StorageBufferAttribute,
  type ComputeNode,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { createComputeDispatchGate } from "./computeDispatchGate";
import { createComputeGate } from "./computeGate";
import { createMembraneBalance } from "./membraneBalance";
import { createMembraneBoundary, type MembraneBoundaryInputs } from "./membraneBoundary";
import { createMembranePressure, type MembranePressureInputs } from "./membranePressure";
import { createMembraneProjection, type MembraneProjectionInputs } from "./membraneProjection";

export type MembraneForcesInputs = {
  plateCount: number;
  request: Node;
  /** Unsigned GPU request identifier; a changed identifier cannot interrupt an
   * active assembly/solve. Repeating a completed or failed identifier is idle. */
  sequence: Node;
  /** Complete source producers (for example compact edge lists). The caller
   * owns/disposes these passes, dedicating them to this transaction until it is
   * disposed. They run once before the child initializers. */
  sources?: { passes: ComputeNode[]; failed: Node };
  projection: Omit<MembraneProjectionInputs, "plateCount">;
  contact: Omit<MembraneBoundaryInputs, "plateCount" | "maximumPressure" | "edge"> & {
    edge: (index: Node) => Omit<ReturnType<MembraneBoundaryInputs["edge"]>, "pressure">;
  };
  pressure: Omit<MembranePressureInputs, "plateCount">;
  /** Prescribed mantle velocity coefficients in the same eight global modes
   * and angular/time units as the output. Basal forcing is the projected B*m. */
  mantle?: (plate: Node, mode: Node) => Node;
  /** Additional physical modal load SUM, as a float pair, in the same units
   * as pressure.load. No load or material law is invented by this controller. */
  load?: (plate: Node, mode: Node) => Node;
};

/** Cell resistance + contact resistance + complete pressure virtual work ->
 * coupled equilibrium -> complete-only physical amplitudes. All evolving
 * control stays on GPU; the host submits a fixed ordered batch without reads.
 *
 * Source fields (including ownership/material parameters) must remain immutable
 * from request acceptance until complete/failed. Contacts must refer to occupied
 * plates. Pressure includes internal faces; contact pressure is disabled here
 * to avoid counting applied traction twice. Outputs retain their last complete
 * values through partial work, failure and reset. A reset abandons the request;
 * the next accepted request reinitializes every child, including edge sources.
 *
 * Coordinates use x = a*x', with a=1/sqrt(occupied cells). Keep the chosen
 * float a consistently in every paired product: cell blocks N*a^2*Amean,
 * contact blocks a_i*a_j*K, and RHS a*f. Assuming N*a^2=1 instead loses small
 * common motions when contact resistance dominates. One invocation writes each
 * matrix pair and its mirror, preserving exact symmetry for the solver. */
export function createMembraneForces(inputs: MembraneForcesInputs) {
  const { plateCount } = inputs;
  if (!Number.isInteger(plateCount) || plateCount < 2 || plateCount > 48)
    throw new Error("Membrane force transaction requires 2 through 48 plate slots");
  const size = plateCount * 8;
  const projection = createMembraneProjection({ ...inputs.projection, plateCount });
  const contact = createMembraneBoundary({
    ...inputs.contact,
    plateCount,
    maximumPressure: 0,
    edge: (index) => ({ ...inputs.contact.edge(index), pressure: float(0) }),
  });
  const pressure = createMembranePressure({ ...inputs.pressure, plateCount });
  const matrixAttribute = new StorageBufferAttribute(new Float32Array(size * size * 2), 2),
    matrix = storage(matrixAttribute, "vec2", size * size);
  const driveAttribute = new StorageBufferAttribute(new Float32Array(size * 2), 2),
    drive = storage(driveAttribute, "vec2", size);
  const attribute = new StorageBufferAttribute(new Float32Array(size * 2), 2),
    output = storage(attribute, "vec2", size);
  // phase 0 idle/1 initialize/2 assemble/3 materialize/4 solve/5 complete/6 fail,
  // accepted sequence, has sequence, publications, error, three latched runs.
  const controlAttribute = new StorageBufferAttribute(new Uint32Array(8), 1),
    control = storage(controlAttribute, "uint", 8),
    phase = control.element(0),
    sequence = control.element(1),
    hasSequence = control.element(2),
    publications = control.element(3),
    error = control.element(4);
  const scale = (plate: Node) => float(1).div(sqrt(max(float(projection.count(plate)), float(1))));
  const entry = (row: Node, col: Node) => matrix.element(row.mul(size).add(col));
  const solve = createMembraneBalance({
    plateCount,
    matrix: entry,
    drive: (row) => drive.element(row),
  });
  const resetPass = Fn(() => {
    control.element(uint(instanceIndex)).assign(0);
  })()
    .compute(8)
    .setName("plateSimMembraneForcesReset");
  const start = Fn(() => {
    If(
      inputs.request
        .and(hasSequence.equal(0).or(sequence.notEqual(uint(inputs.sequence))))
        .and(phase.equal(0).or(phase.greaterThanEqual(5))),
      () => {
        phase.assign(1);
        sequence.assign(uint(inputs.sequence));
        hasSequence.assign(1);
        error.assign(0);
      },
    );
  })()
    .compute(1)
    .setName("plateSimMembraneForcesStart");
  const sourceReady = Fn(() => {
    If(phase.equal(1), () => {
      phase.assign(2);
      if (inputs.sources)
        If(inputs.sources.failed, () => {
          phase.assign(6);
          error.assign(1);
        });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneForcesSourceReady");
  const selectWork = Fn(() => {
    for (const [index, child] of [projection, contact, pressure].entries())
      control
        .element(index + 5)
        .assign(uint(phase.equal(2).and(child.complete.not()).and(child.failed.not())));
  })()
    .compute(1)
    .setName("plateSimMembraneForcesSelectWork");
  const assembled = Fn(() => {
    If(phase.equal(2), () => {
      If(projection.failed, () => error.assign(2))
        .ElseIf(contact.failed, () => error.assign(3))
        .ElseIf(pressure.failed, () => error.assign(4));
      If(error.notEqual(0), () => phase.assign(6)).ElseIf(
        projection.complete.and(contact.complete).and(pressure.complete),
        () => phase.assign(3),
      );
    });
  })()
    .compute(1)
    .setName("plateSimMembraneForcesAssembled");
  const materializeMatrix = Fn(() => {
    const row = uint(instanceIndex).div(size),
      col = uint(instanceIndex).mod(size);
    If(row.greaterThanEqual(col), () => {
      const p = row.div(8),
        q = col.div(8),
        i = row.mod(8),
        j = col.mod(8);
      const a = scale(p).toVar(),
        b = scale(q).toVar(),
        sum = vec2(0).toVar();
      const present = projection.count(p).greaterThan(0).and(projection.count(q).greaterThan(0));
      If(present, () => {
        If(p.equal(q), () => {
          sum.assign(multiplyFloatPair(projection.resistance(p, i, j), float(projection.count(p))));
          Loop(plateCount, ({ i: otherIndex }) => {
            const other = uint(otherIndex);
            If(other.notEqual(p).and(projection.count(other).greaterThan(0)), () => {
              sum.assign(addFloatPair(sum, contact.contact(p, other, i, j)));
            });
          });
        }).Else(() => sum.assign(contact.contact(p, q, i, j).negate()));
        sum.assign(multiplyFloatPair(multiplyFloatPair(sum, a), b));
      }).ElseIf(row.equal(col), () => sum.assign(vec2(1, 0)));
      entry(row, col).assign(sum);
      If(row.notEqual(col), () => entry(col, row).assign(sum));
    });
  })()
    .compute(size * size)
    .setName("plateSimMembraneForcesMatrix");
  const materializeDrive = Fn(() => {
    const row = uint(instanceIndex),
      p = row.div(8),
      mode = row.mod(8),
      sum = vec2(0).toVar();
    If(projection.count(p).greaterThan(0), () => {
      if (inputs.mantle) {
        for (let k = 0; k < 8; k++)
          sum.assign(
            addFloatPair(
              sum,
              multiplyFloatPair(projection.basal(p, mode, uint(k)), inputs.mantle(p, uint(k))),
            ),
          );
        sum.assign(multiplyFloatPair(sum, float(projection.count(p))));
      }
      sum.assign(addFloatPair(sum, pressure.load(p, mode)));
      if (inputs.load) sum.assign(addFloatPair(sum, inputs.load(p, mode)));
      sum.assign(multiplyFloatPair(sum, scale(p)));
    });
    drive.element(row).assign(sum);
  })()
    .compute(size)
    .setName("plateSimMembraneForcesDrive");
  const prepared = Fn(() => {
    If(phase.equal(3), () => phase.assign(4));
  })()
    .compute(1)
    .setName("plateSimMembraneForcesPrepared");
  const publish = Fn(() => {
    If(phase.equal(4).and(solve.complete), () => {
      const row = uint(instanceIndex);
      output.element(row).assign(multiplyFloatPair(solve.amplitude(row), scale(row.div(8))));
    });
  })()
    .compute(size)
    .setName("plateSimMembraneForcesPublish");
  const finish = Fn(() => {
    If(phase.equal(4), () => {
      If(solve.failed, () => {
        phase.assign(6);
        error.assign(5);
      }).ElseIf(solve.complete, () => {
        phase.assign(5);
        publications.addAssign(1);
      });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneForcesFinish");
  const dispatchGate = createComputeDispatchGate(),
    gate = createComputeGate();
  // Only the sample reductions and pressure count contain workgroup barriers.
  // Preserve their dispatch/indexing with indirect gating. The other owned
  // kernels can share one body flag per group, avoiding a separate indirect
  // dispatch update for every small scalar/row kernel. Source producers remain
  // opaque and always use barrier-safe dispatch gating.
  const assembly = (child: typeof projection | typeof contact | typeof pressure, index: number) => {
    const active = control.element(index + 5).equal(1),
      name = `plateSimMembraneForcesAssemblyGate${index}_`;
    return child === contact
      ? gate.group(active, child.stepPasses, name)
      : [
          ...dispatchGate.group(active, child.stepPasses.slice(0, 1), name + "Sample"),
          ...gate.group(active, child.stepPasses.slice(1), name + "Publish"),
        ];
  };
  const passes = [
    start,
    ...dispatchGate.group(
      phase.equal(1),
      inputs.sources?.passes ?? [],
      "plateSimMembraneForcesSourceGate",
    ),
    ...gate.group(
      phase.equal(1),
      [...projection.initializationPasses, ...contact.initializationPasses],
      "plateSimMembraneForcesInitializeGate",
    ),
    ...dispatchGate.group(
      phase.equal(1),
      pressure.initializationPasses,
      "plateSimMembraneForcesPressureInitializeGate",
    ),
    sourceReady,
    selectWork,
    ...[projection, contact, pressure].flatMap(assembly),
    assembled,
    ...gate.group(
      phase.equal(3),
      [materializeMatrix, materializeDrive, ...solve.initializationPasses],
      "plateSimMembraneForcesPrepareGate",
    ),
    prepared,
    ...gate.group(phase.equal(4), solve.stepPasses, "plateSimMembraneForcesSolveGate"),
    publish,
    finish,
  ];
  return {
    passes,
    resetPass,
    attribute,
    controlAttribute,
    matrixAttribute,
    driveAttribute,
    projection,
    contact,
    pressure,
    solve,
    complete: phase
      .equal(5)
      .and(sequence.equal(uint(inputs.sequence)))
      .and(hasSequence.equal(1)),
    failed: phase
      .equal(6)
      .and(sequence.equal(uint(inputs.sequence)))
      .and(hasSequence.equal(1)),
    busy: phase.greaterThan(0).and(phase.lessThan(5)),
    amplitude: (plate: Node, mode: Node) => output.element(plate.mul(8).add(mode)),
    bytes:
      matrixAttribute.array.byteLength +
      driveAttribute.array.byteLength +
      attribute.array.byteLength +
      controlAttribute.array.byteLength +
      projection.bytes +
      contact.bytes +
      pressure.bytes +
      solve.bytes +
      gate.bytes +
      dispatchGate.bytes,
    reset(renderer: WebGPURenderer) {
      renderer.compute(resetPass as never);
    },
    tick(renderer: WebGPURenderer, batches = 1) {
      for (let k = 0; k < batches; k++) renderer.compute(passes as never);
    },
    dispose() {
      gate.dispose();
      dispatchGate.dispose();
      projection.dispose();
      contact.dispose();
      pressure.dispose();
      solve.dispose();
      for (const pass of [
        resetPass,
        start,
        sourceReady,
        selectWork,
        assembled,
        materializeMatrix,
        materializeDrive,
        prepared,
        publish,
        finish,
      ])
        pass.dispose();
    },
  };
}
