import {
  Fn,
  If,
  Loop,
  float,
  instanceIndex,
  length,
  max,
  select,
  storage,
  uint,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import {
  CONTINENT_DRAG,
  BASAL_ANGULAR_DRAG_FACTOR,
  GRIP_GAIN,
  PLATE_SIM_MAX_RATE,
  PULL_GAIN,
  RESIST_GAIN,
} from "../constants";
import { createComputeGate } from "./computeGate";
import { createPlateTorqueBalance } from "./plateTorqueBalance";

export type PlateReactionsInputs = {
  count: number;
  request: Node;
  sequence: Node;
  cellAreaKm2: number;
  cellWidthKm: number;
  slabPull: Node;
  collisionGrip: Node;
  active: (plate: Node) => Node;
  flow: (plate: Node) => Node;
  /** Optional shape-integrated basal resistance and applied mantle torque, in
   * the same normalized torque units as the scalar legacy convention. */
  basal?: {
    resistance: (plate: Node) => [Node, Node, Node];
    drive: (plate: Node) => Node;
  };
  /** Physical-time mean (front length / cell width, cells, continental cells, weighted trench). */
  statistics: (plate: Node) => Node;
  pull: (plate: Node) => Node;
  resistance: (plate: Node) => Node;
  /** Mean contact tensor in km, symmetric for either order; never called on diagonal. */
  contact: (plate: Node, other: Node) => [Node, Node, Node];
  /** Called only after a completed original-equation check, never with a partial solve. */
  write: (plate: Node, spin: Node, load: Node, active: Node) => void;
};

/**
 * GPU force transaction: freeze observations -> solve -> publish all spin/load.
 * The host submits a fixed sequence; GPU sequence and phase prevent duplicate
 * application and prevent a new request interrupting an unfinished solve.
 * A physical clock must wait for complete before starting its next motion step.
 *
 * Couette drag/contact and lithostatic pressure use the units documented in
 * GPU_SYSTEMS.md. Reduced slab pull and the load-to-shortening relation remain
 * constitutive approximations, separate from the algebraic convergence check.
 */
export function createPlateReactions(inputs: PlateReactionsInputs) {
  const { count } = inputs;
  // drive/drag, mantle+pull/contact length in 1000km, present flag.
  const rowsPerPlate = inputs.basal ? 6 : 3;
  const attribute = new StorageBufferAttribute(new Float32Array(count * rowsPerPlate * 4), 4);
  const data = storage(attribute, "vec4", count * rowsPerPlate);
  const row = (plate: Node, offset: number) => data.element(plate.mul(rowsPerPlate).add(offset));
  const initial = new Float32Array([0, -1, 0, 0, 0, 0, 0, 0]);
  const controlAttribute = new StorageBufferAttribute(initial, 4);
  const control = storage(controlAttribute, "vec4", 2),
    state = control.element(0);
  // phase 0 idle / 1 prepare / 2 solve / 3 complete / 4 failed; sequence, error, publications.
  const reset = Fn(() => {
    state.assign(vec4(0, -1, 0, 0));
    control.element(1).assign(vec4(0));
  })()
    .compute(1)
    .setName("plateSimReactionsReset");
  const start = Fn(() => {
    If(
      inputs.request
        .and(inputs.sequence.notEqual(state.y))
        .and(state.x.notEqual(1))
        .and(state.x.notEqual(2)),
      () => {
        state.xyz.assign(vec3(1, inputs.sequence, 0));
        control.element(1).y.assign(inputs.collisionGrip);
      },
    );
  })()
    .compute(1)
    .setName("plateSimReactionsStart");
  const prepare = Fn(() => {
    If(state.x.equal(1), () => {
      const plate = uint(instanceIndex),
        stats = inputs.statistics(plate).toVar();
      const present = inputs.active(plate).and(stats.y.greaterThan(0)).toVar();
      const drag = stats.y
        .add(stats.z.mul(CONTINENT_DRAG - 1))
        .mul((inputs.cellAreaKm2 * BASAL_ANGULAR_DRAG_FACTOR) / 1e6)
        .toVar();
      const mantleAndPull = (
        inputs.basal ? inputs.basal.drive(plate) : inputs.flow(plate).mul(drag)
      )
        .add(
          inputs
            .pull(plate)
            .mul(inputs.slabPull)
            .mul(PULL_GAIN * PLATE_SIM_MAX_RATE),
        )
        .toVar();
      const drive = mantleAndPull
        .add(
          inputs
            .resistance(plate)
            .mul(inputs.collisionGrip)
            .mul(RESIST_GAIN * PLATE_SIM_MAX_RATE),
        )
        .toVar();
      row(plate, 0).assign(vec4(select(present, drive, vec3(0)), select(present, drag, float(1))));
      row(plate, 1).assign(vec4(mantleAndPull, stats.x.mul(inputs.cellWidthKm / 1000)));
      row(plate, 2).assign(vec4(float(present), 0, 0, 0));
      if (inputs.basal) {
        const basal = inputs.basal.resistance(plate);
        for (let k = 0; k < 3; k++)
          row(plate, 3 + k).assign(
            vec4(
              select(present, basal[k], vec3(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0)),
              0,
            ),
          );
      }
    });
  })()
    .compute(count)
    .setName("plateSimReactionsPrepare");
  const solve = createPlateTorqueBalance({
    count,
    drag: (plate) =>
      inputs.basal ? [row(plate, 3).xyz, row(plate, 4).xyz, row(plate, 5).xyz] : row(plate, 0).w,
    drive: (plate) => row(plate, 0).xyz,
    links: (plate, visit) => {
      Loop(count, ({ i }) => {
        const other = uint(i);
        If(
          other
            .notEqual(plate)
            .and(row(plate, 2).x.greaterThan(0))
            .and(row(other, 2).x.greaterThan(0)),
          () => {
            const rows = inputs.contact(plate, other);
            const scale = control.element(1).y.mul(GRIP_GAIN / 1000);
            visit(other, [rows[0].mul(scale), rows[1].mul(scale), rows[2].mul(scale)]);
          },
        );
      });
    },
  });
  const prepared = Fn(() => {
    If(state.x.equal(1), () => {
      state.x.assign(2);
    });
  })()
    .compute(1)
    .setName("plateSimReactionsPrepared");
  const publish = Fn(() => {
    If(state.x.equal(2).and(solve.complete), () => {
      const plate = uint(instanceIndex),
        spin = solve.angularVelocity(plate).toVar();
      const front = row(plate, 1).w.toVar(),
        load = vec3(0).toVar();
      If(front.greaterThan(0), () => {
        const resistance = inputs.basal
          ? vec3(
              row(plate, 3).xyz.dot(spin),
              row(plate, 4).xyz.dot(spin),
              row(plate, 5).xyz.dot(spin),
            )
          : spin.mul(row(plate, 0).w);
        load.assign(row(plate, 1).xyz.sub(resistance).div(front.mul(PLATE_SIM_MAX_RATE)));
      });
      const present = row(plate, 2).x.greaterThan(0);
      inputs.write(plate, spin, select(present, load, vec3(0)), present);
    });
  })()
    .compute(count)
    .setName("plateSimReactionsPublish");
  const finish = Fn(() => {
    If(state.x.equal(2).and(solve.complete), () => {
      const speed = float(0).toVar();
      Loop(count, ({ i }) => {
        speed.assign(max(speed, length(solve.angularVelocity(uint(i)))));
      });
      control.element(1).x.assign(speed);
      state.x.assign(3);
      state.w.addAssign(1);
    }).ElseIf(state.x.equal(2).and(solve.failed), () => {
      state.x.assign(4);
      state.z.assign(1);
    });
  })()
    .compute(1)
    .setName("plateSimReactionsFinish");
  const gate = createComputeGate();
  const passes = [
    start,
    prepare,
    ...gate.group(state.x.equal(1), solve.initializationPasses, "plateSimReactionsInitializeGate"),
    prepared,
    ...gate.group(state.x.equal(2), solve.stepPasses, "plateSimReactionsIterationGate"),
    publish,
    finish,
  ];
  return {
    passes,
    controlAttribute,
    complete: state.x.equal(3).and(state.y.equal(inputs.sequence)),
    failed: state.x.equal(4).and(state.y.equal(inputs.sequence)),
    maximumSpeed: control.element(1).x,
    bytes:
      attribute.array.byteLength + controlAttribute.array.byteLength + solve.bytes + gate.bytes,
    reset: (renderer: WebGPURenderer) => renderer.compute(reset as never),
    tick(renderer: WebGPURenderer, batches = 1) {
      for (let i = 0; i < batches; i++) renderer.compute(passes as never);
    },
    dispose() {
      solve.dispose();
      gate.dispose();
      for (const pass of [reset, start, prepare, prepared, publish, finish]) pass.dispose();
    },
  };
}
