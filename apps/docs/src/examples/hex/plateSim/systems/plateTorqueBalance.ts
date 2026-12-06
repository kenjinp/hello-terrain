import {
  Fn,
  If,
  Loop,
  dot,
  float,
  instanceIndex,
  max,
  sqrt,
  storage,
  uint,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";

export type PlateTorqueInputs = {
  count: number;
  /** Positive scalar or symmetric positive-definite angular resistance tensor;
   * torque divided by angular velocity. A tensor retains the plate's shape. */
  drag: (plate: Node) => Node | [Node, Node, Node];
  /** Applied torque, including drag times the prescribed mantle angular flow. */
  drive: (plate: Node) => Node;
  /** Symmetric positive-semidefinite contact tensors, identical from either side. */
  links: (plate: Node, visit: (other: Node, rows: [Node, Node, Node]) => void) => void;
};

/**
 * Overdamped angular torque balance: D_i*w_i + sum K_ij*(w_i-w_j) = drive_i.
 * Positive mantle drag grounds the symmetric dissipative contact system.
 * Diagonal-preconditioned CG solves this equation on GPU; iterations are a
 * numerical solve, not physical damping tied to frame or reorganisation calls.
 * Inputs remain immutable until completion. No partial spin is applied here.
 * Paired angular values preserve small relative motion between locked plates.
 * Only the original-equation residual can declare completion; a failed check
 * restarts the correction solve, retaining the current angular estimate.
 */
export function createPlateTorqueBalance(inputs: PlateTorqueInputs) {
  const { count } = inputs,
    tolerance = 1e-6,
    maximumIterations = 4096;
  if (!Number.isInteger(count) || count < 1) throw new Error("Torque balance requires plates");
  // x high, x low, residual, search direction, matrix direction, diagonal/rhs norm².
  const attribute = new StorageBufferAttribute(new Float32Array(count * 24), 4);
  const field = storage(attribute, "vec4", count * 6);
  const row = (plate: Node, offset: number) => field.element(plate.mul(6).add(offset));
  // phase/iterations/alpha/beta; previous r.M^-1.r / rhs norm² / original residual / error.
  // 1 solving, 2 verifying, 3 complete, 4 failed; beta=-1 requests a direction restart.
  const controlAttribute = new StorageBufferAttribute(new Float32Array(8), 4);
  const control = storage(controlAttribute, "vec4", 2);
  const state = () => control.element(0),
    stats = () => control.element(1),
    phase = () => state().x;
  const apply = (
    plate: Node,
    value: (slot: Node) => { high: Node; low: Node },
    accurate = false,
  ) => {
    const own = value(plate),
      basal = inputs.drag(plate);
    // The original residual must retain cancellations both between plates and
    // between tensor components. A near-null sliding direction can have large
    // Cartesian terms whose sum is a small physical contact torque.
    if (accurate) {
      const axes = ["x", "y", "z"] as const;
      const output = axes.map((axis, row) => {
        if (!Array.isArray(basal))
          return multiplyFloatPair(vec2(own.high[axis], own.low[axis]), basal).toVar();
        const sum = vec2(0).toVar();
        for (const component of axes)
          sum.assign(
            addFloatPair(
              sum,
              multiplyFloatPair(
                vec2(own.high[component], own.low[component]),
                basal[row][component],
              ),
            ),
          );
        return sum;
      });
      inputs.links(plate, (other, rows) => {
        const near = value(other);
        const difference = axes.map((axis) =>
          addFloatPair(
            vec2(own.high[axis], own.low[axis]),
            vec2(near.high[axis], near.low[axis]).negate(),
          ).toVar(),
        );
        for (let axis = 0; axis < 3; axis++)
          for (let k = 0; k < 3; k++) {
            output[axis].assign(
              addFloatPair(output[axis], multiplyFloatPair(difference[k], rows[axis][axes[k]])),
            );
          }
      });
      return vec3(
        output[0].x.add(output[0].y),
        output[1].x.add(output[1].y),
        output[2].x.add(output[2].y),
      );
    }
    const velocity = own.high.add(own.low);
    const output = (
      Array.isArray(basal)
        ? vec3(dot(basal[0], velocity), dot(basal[1], velocity), dot(basal[2], velocity))
        : velocity.mul(basal)
    ).toVar();
    inputs.links(plate, (other, rows) => {
      const near = value(other),
        components = [];
      for (const axis of ["x", "y", "z"] as const) {
        const difference = addFloatPair(
          vec2(own.high[axis], own.low[axis]),
          vec2(near.high[axis], near.low[axis]).negate(),
        ).toVar();
        components.push(difference.x.add(difference.y));
      }
      const difference = vec3(components[0], components[1], components[2]).toVar();
      output.addAssign(
        vec3(dot(rows[0], difference), dot(rows[1], difference), dot(rows[2], difference)),
      );
    });
    return output;
  };
  const initialize = Fn(() => {
    const plate = uint(instanceIndex),
      drive = inputs.drive(plate).toVar();
    const basal = inputs.drag(plate);
    const diagonal = (
      Array.isArray(basal) ? vec3(basal[0].x, basal[1].y, basal[2].z) : vec3(basal)
    ).toVar();
    let grounded: Node;
    if (Array.isArray(basal)) {
      // Scale before Cholesky's scalar pivots to avoid dimensional overflow.
      // No diagonal regularization turns an invalid/singular load into motion.
      const scale = max(diagonal.abs().x, diagonal.abs().y, diagonal.abs().z, 1e-30).toVar();
      const a = basal[0].div(scale).toVar(),
        b = basal[1].div(scale).toVar(),
        c = basal[2].div(scale).toVar();
      const pivot = b.y.sub(a.y.mul(a.y).div(max(a.x, 1e-30))).toVar();
      const cross = c.y.sub(a.y.mul(a.z).div(max(a.x, 1e-30))).toVar();
      const last = c.z
        .sub(a.z.mul(a.z).div(max(a.x, 1e-30)))
        .sub(cross.mul(cross).div(max(pivot, 1e-30)));
      grounded = a.x
        .greaterThan(0)
        .and(pivot.greaterThan(0))
        .and(last.greaterThan(0))
        .and(basal[0].y.equal(basal[1].x))
        .and(basal[0].z.equal(basal[2].x))
        .and(basal[1].z.equal(basal[2].y));
      for (const row of basal)
        grounded = grounded.and(row.equal(row).all()).and(row.abs().lessThan(vec3(1e30)).all());
    } else grounded = basal.greaterThan(0).and(basal.lessThan(1e30));
    inputs.links(plate, (_other, rows) =>
      diagonal.addAssign(vec3(rows[0].x, rows[1].y, rows[2].z)),
    );
    row(plate, 0).assign(vec4(0));
    row(plate, 1).assign(vec4(0));
    row(plate, 2).assign(vec4(drive, 0));
    row(plate, 3).assign(vec4(drive.div(max(diagonal, vec3(1e-30))), 0));
    row(plate, 4).assign(vec4(0));
    If(grounded, () => row(plate, 4).w.assign(1));
    row(plate, 5).assign(vec4(diagonal, dot(drive, drive)));
  })()
    .compute(count)
    .setName("plateSimTorqueInitialize");
  const initializeControl = Fn(() => {
    const norm = float(0).toVar(),
      valid = float(1).toVar();
    Loop(count, ({ i }) => {
      const plate = uint(i),
        diagonal = row(plate, 5);
      norm.addAssign(diagonal.w);
      If(
        row(plate, 4)
          .w.equal(0)
          .or(diagonal.x.greaterThan(0).and(diagonal.x.lessThan(1e30)).not())
          .or(diagonal.y.greaterThan(0).and(diagonal.y.lessThan(1e30)).not())
          .or(diagonal.z.greaterThan(0).and(diagonal.z.lessThan(1e30)).not()),
        () => {
          valid.assign(0);
        },
      );
    });
    state().assign(vec4(1, 0, 0, 0));
    stats().assign(vec4(0, norm, 0, 0));
    If(valid.equal(0).or(norm.greaterThanEqual(1e30)).or(norm.notEqual(norm)), () => {
      phase().assign(4);
      stats().w.assign(1);
    }).ElseIf(norm.equal(0), () => {
      phase().assign(3);
    });
  })()
    .compute(1)
    .setName("plateSimTorqueInitializeControl");
  const matrixDirection = Fn(() => {
    If(phase().equal(1), () => {
      const plate = uint(instanceIndex);
      row(plate, 4).xyz.assign(apply(plate, (slot) => ({ high: row(slot, 3).xyz, low: vec3(0) })));
    });
  })()
    .compute(count)
    .setName("plateSimTorqueMatrixDirection");
  const chooseStep = Fn(() => {
    If(phase().equal(1), () => {
      const norm = float(0).toVar(),
        rz = float(0).toVar(),
        curvature = float(0).toVar();
      Loop(count, ({ i }) => {
        const plate = uint(i),
          r = row(plate, 2).xyz.toVar();
        norm.addAssign(dot(r, r));
        rz.addAssign(dot(r, r.div(row(plate, 5).xyz)));
        curvature.addAssign(dot(row(plate, 3).xyz, row(plate, 4).xyz));
      });
      If(norm.lessThanEqual(stats().y.mul(tolerance * tolerance)), () => {
        phase().assign(2);
      })
        .ElseIf(
          curvature.greaterThan(0).and(curvature.lessThan(1e30)).and(rz.greaterThan(0)),
          () => {
            state().z.assign(rz.div(curvature));
            stats().x.assign(rz);
          },
        )
        .Else(() => {
          phase().assign(4);
          stats().w.assign(2);
        });
    });
  })()
    .compute(1)
    .setName("plateSimTorqueChooseStep");
  const update = Fn(() => {
    If(phase().equal(1), () => {
      const plate = uint(instanceIndex),
        correction = row(plate, 3).xyz.mul(state().z).toVar();
      for (const axis of ["x", "y", "z"] as const) {
        const next = addFloatPair(
          vec2(row(plate, 0)[axis], row(plate, 1)[axis]),
          vec2(correction[axis], 0),
        ).toVar();
        row(plate, 0)[axis].assign(next.x);
        row(plate, 1)[axis].assign(next.y);
      }
      row(plate, 2).xyz.subAssign(row(plate, 4).xyz.mul(state().z));
    });
  })()
    .compute(count)
    .setName("plateSimTorqueUpdate");
  const chooseDirection = Fn(() => {
    If(phase().equal(1), () => {
      const rz = float(0).toVar();
      Loop(count, ({ i }) => {
        const plate = uint(i),
          r = row(plate, 2).xyz.toVar();
        rz.addAssign(dot(r, r.div(row(plate, 5).xyz)));
      });
      state().w.assign(rz.div(stats().x));
      state().y.addAssign(1);
      If(state().y.greaterThanEqual(maximumIterations), () => {
        phase().assign(2);
      });
    });
  })()
    .compute(1)
    .setName("plateSimTorqueChooseDirection");
  const direction = Fn(() => {
    If(phase().equal(1), () => {
      const plate = uint(instanceIndex);
      row(plate, 3).xyz.assign(
        row(plate, 2).xyz.div(row(plate, 5).xyz).add(row(plate, 3).xyz.mul(state().w)),
      );
    });
  })()
    .compute(count)
    .setName("plateSimTorqueDirection");
  const originalResidual = Fn(() => {
    If(phase().equal(2), () => {
      const plate = uint(instanceIndex);
      row(plate, 2).xyz.assign(
        inputs
          .drive(plate)
          .sub(apply(plate, (slot) => ({ high: row(slot, 0).xyz, low: row(slot, 1).xyz }), true)),
      );
    });
  })()
    .compute(count)
    .setName("plateSimTorqueOriginalResidual");
  const verify = Fn(() => {
    If(phase().equal(2), () => {
      const norm = float(0).toVar();
      Loop(count, ({ i }) => {
        const r = row(uint(i), 2).xyz.toVar();
        norm.addAssign(dot(r, r));
      });
      stats().z.assign(sqrt(norm.div(max(stats().y, 1e-30))));
      If(norm.lessThanEqual(stats().y.mul(tolerance * tolerance)), () => {
        phase().assign(3);
      })
        .ElseIf(state().y.lessThan(maximumIterations).and(norm.lessThan(1e30)), () => {
          phase().assign(1);
          state().w.assign(-1);
        })
        .Else(() => {
          phase().assign(4);
          stats().w.assign(3);
        });
    });
  })()
    .compute(1)
    .setName("plateSimTorqueVerify");
  const restart = Fn(() => {
    If(phase().equal(1).and(state().w.lessThan(0)), () => {
      const plate = uint(instanceIndex);
      row(plate, 3).xyz.assign(row(plate, 2).xyz.div(row(plate, 5).xyz));
    });
  })()
    .compute(count)
    .setName("plateSimTorqueRestart");
  const initializationPasses = [initialize, initializeControl];
  const stepPasses = [
    matrixDirection,
    chooseStep,
    update,
    chooseDirection,
    direction,
    originalResidual,
    verify,
    restart,
  ];
  return {
    initializationPasses,
    stepPasses,
    attribute,
    controlAttribute,
    complete: phase().equal(3),
    failed: phase().equal(4),
    angularVelocity: (plate: Node) => row(plate, 0).xyz.add(row(plate, 1).xyz),
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    initialize(renderer: WebGPURenderer) {
      renderer.compute(initializationPasses as never);
    },
    step(renderer: WebGPURenderer, batches = 1) {
      for (let i = 0; i < batches; i++) renderer.compute(stepPasses as never);
    },
    dispose() {
      for (const pass of [...initializationPasses, ...stepPasses]) pass.dispose();
    },
  };
}
