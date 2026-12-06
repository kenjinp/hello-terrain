import {
  Fn,
  If,
  Loop,
  float,
  instanceIndex,
  max,
  sqrt,
  storage,
  uint,
  vec2,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import {
  addFloatPair,
  divideFloatPairs,
  multiplyFloatPair,
  multiplyFloatPairs,
} from "../behaviours/pairedFloat";

export type MembraneBalanceInputs = {
  plateCount: number;
  /** Symmetric positive-definite Galerkin resistance, as normalized float pairs.
   * Rows/columns are flattened plate*8+mode: three rotations, five deformations.
   * All inputs stay immutable through the solve. No artificial drag is added. */
  matrix: (row: Node, column: Node) => Node;
  drive: (row: Node) => Node;
};

/** Coupled eight-mode force equilibrium A*x=b. Block-Jacobi PCG uses each
 * plate's exact 8x8 diagonal block (paired LDL^T), so a small cap's soft modes
 * are preconditioned without discarding their rotation/deformation coupling.
 * Matrix entries, iterates, products and reductions retain float pairs.
 * The recursive solve targets 1e-10. Completion independently requires both
 * original-equation residual and block-preconditioned correction <=1e-6.
 * This correction is not a universal forward-error bound; fixtures also
 * check amplitudes against known solutions, including ill-conditioned caps.
 * Nonpositive pivots/curvature, nonfinite data or 4096 unsuccessful iterations
 * fail; no clamping, partial publication or CPU-selected iteration is used. */
export function createMembraneBalance(inputs: MembraneBalanceInputs) {
  // Three's runtime supports named loop counters; its current declarations
  // still expose only `i`. Nested counters must have distinct shader names.
  const namedLoop = Loop as unknown as (
    range: {
      start: number | Node;
      end: number | Node;
      type?: "uint";
      condition?: string;
      name: string;
    },
    body: (indices: Record<string, Node>) => void,
  ) => Node;
  const { plateCount } = inputs;
  if (!Number.isInteger(plateCount) || plateCount < 1 || plateCount > 48)
    throw new Error("Membrane balance requires between 1 and 48 plates");
  const size = plateCount * 8,
    tolerance = 1e-6,
    // Solve the recursive equation more tightly than the independent original
    // residual gate: a large inter-plate resistance can mask small common
    // motion in a load-relative check. Paired arithmetic supports this margin.
    iterationTolerance = 1e-10,
    maximumIterations = 4096;
  // Per scalar: x, r, z, p, A*p. Per plate: lower L with D on the diagonal,
  // plus a validity word stored as a pair. Each plate factor is one invocation.
  const attribute = new StorageBufferAttribute(new Float32Array(size * 10), 2);
  const field = storage(attribute, "vec2", size * 5);
  const at = (row: Node, slot: number) => field.element(row.mul(5).add(slot));
  const factorAttribute = new StorageBufferAttribute(new Float32Array(plateCount * 130), 2);
  const factors = storage(factorAttribute, "vec2", plateCount * 65);
  const factor = (plate: Node, row: Node, col: Node) =>
    factors.element(plate.mul(65).add(row.mul(8)).add(col));
  const valid = (plate: Node) => factors.element(plate.mul(65).add(64)).x;
  // phase, iterations, alpha pair; previous r*z pair, rhs norm² pair;
  // beta pair, error, original relative residual. Phase: 1 solving, 2 verifying,
  // 3 complete, 4 failed. Negative beta requests preconditioned restart.
  // The final row records the block-preconditioned relative correction.
  const controlAttribute = new StorageBufferAttribute(new Float32Array(16), 4);
  const control = storage(controlAttribute, "vec4", 4);
  const state = () => control.element(0),
    stats = () => control.element(1),
    result = () => control.element(2),
    verification = () => control.element(3),
    phase = () => state().x;
  const finite = (pair: Node) => pair.abs().lessThan(vec2(1e30)).all();
  const positive = (pair: Node) =>
    pair.x.greaterThan(0).or(pair.x.equal(0).and(pair.y.greaterThan(0)));
  const value = (pair: Node) => pair.x.add(pair.y);
  const apply = (row: Node, slot: number) => {
    const sum = vec2(0).toVar();
    Loop(size, ({ i }) => {
      const col = uint(i);
      sum.assign(addFloatPair(sum, multiplyFloatPairs(inputs.matrix(row, col), at(col, slot))));
    });
    return sum;
  };
  const initialize = Fn(() => {
    const row = uint(instanceIndex);
    at(row, 0).assign(vec2(0));
    at(row, 1).assign(inputs.drive(row));
    for (const slot of [2, 3, 4]) at(row, slot).assign(vec2(0));
  })()
    .compute(size)
    .setName("plateSimMembraneInitialize");
  const factorize = Fn(() => {
    const plate = uint(instanceIndex),
      base = plate.mul(8);
    valid(plate).assign(1);
    Loop(8, ({ i }) => {
      const row = uint(i),
        global = base.add(row);
      If(finite(inputs.drive(global)).not(), () => valid(plate).assign(0));
      namedLoop({ start: 0, end: size, name: "j" }, ({ j }) => {
        const col = uint(j),
          entry = inputs.matrix(global, col).toVar();
        If(
          finite(entry)
            .not()
            .or(entry.equal(inputs.matrix(col, global)).all().not()),
          () => {
            valid(plate).assign(0);
          },
        );
      });
      namedLoop({ start: uint(0), end: row, type: "uint", condition: "<=", name: "j" }, ({ j }) => {
        const col = uint(j),
          sum = inputs.matrix(global, base.add(col)).toVar();
        namedLoop({ start: uint(0), end: col, type: "uint", name: "k" }, ({ k }) => {
          const previous = uint(k);
          sum.assign(
            addFloatPair(
              sum,
              multiplyFloatPairs(
                multiplyFloatPairs(factor(plate, row, previous), factor(plate, col, previous)),
                factor(plate, previous, previous),
              ).negate(),
            ),
          );
        });
        If(row.equal(col), () => {
          factor(plate, row, col).assign(sum);
          If(positive(sum).not().or(finite(sum).not()), () => valid(plate).assign(0));
        }).Else(() => {
          const pivot = factor(plate, col, col).toVar();
          factor(plate, row, col).assign(vec2(0));
          If(positive(pivot).and(finite(pivot)), () => {
            const entry = divideFloatPairs(sum, pivot).toVar();
            factor(plate, row, col).assign(entry);
            If(finite(entry).not(), () => valid(plate).assign(0));
          });
        });
      });
    });
  })()
    .compute(plateCount)
    .setName("plateSimMembraneFactor");
  const precondition = (restart: boolean, initial = false, checking = false) =>
    Fn(() => {
      const plate = uint(instanceIndex),
        base = plate.mul(8);
      const run = initial
        ? valid(plate).equal(1)
        : checking
          ? phase().equal(2)
          : phase()
              .equal(1)
              .and(restart ? result().x.lessThan(0) : float(1).equal(1));
      If(run, () => {
        // Forward L*y=r, followed by D*z=y and backward L^T*z=z. The same
        // invocation owns these eight rows, so no workgroup barrier is needed.
        Loop(8, ({ i }) => {
          const row = uint(i),
            sum = at(base.add(row), 1).toVar();
          namedLoop({ start: uint(0), end: row, type: "uint", name: "k" }, ({ k }) => {
            sum.assign(
              addFloatPair(
                sum,
                multiplyFloatPairs(factor(plate, row, uint(k)), at(base.add(uint(k)), 2)).negate(),
              ),
            );
          });
          at(base.add(row), 2).assign(sum);
        });
        Loop(8, ({ i }) => {
          const row = uint(i);
          at(base.add(row), 2).assign(
            divideFloatPairs(at(base.add(row), 2), factor(plate, row, row)),
          );
        });
        Loop(8, ({ i }) => {
          const row = uint(7).sub(uint(i)),
            sum = at(base.add(row), 2).toVar();
          namedLoop({ start: row.add(1), end: uint(8), type: "uint", name: "k" }, ({ k }) => {
            sum.assign(
              addFloatPair(
                sum,
                multiplyFloatPairs(factor(plate, uint(k), row), at(base.add(uint(k)), 2)).negate(),
              ),
            );
          });
          at(base.add(row), 2).assign(sum);
          if (restart || initial) at(base.add(row), 3).assign(sum);
        });
      });
    })()
      .compute(plateCount)
      .setName(
        initial
          ? "plateSimMembraneInitialDirection"
          : restart
            ? "plateSimMembraneRestart"
            : checking
              ? "plateSimMembraneCheckCorrection"
              : "plateSimMembranePrecondition",
      );
  const initializeControl = Fn(() => {
    const norm = vec2(0).toVar(),
      nonzero = float(0).toVar(),
      ok = float(1).toVar();
    Loop(size, ({ i }) => {
      const b = inputs.drive(uint(i)).toVar();
      norm.assign(addFloatPair(norm, multiplyFloatPairs(b, b)));
      If(value(b).notEqual(0), () => nonzero.assign(1));
    });
    Loop(plateCount, ({ i }) => {
      If(valid(uint(i)).equal(0), () => ok.assign(0));
    });
    state().assign(vec4(1, 0, 0, 0));
    stats().assign(vec4(0, 0, norm));
    result().assign(vec4(0));
    verification().assign(vec4(0));
    If(
      ok
        .equal(0)
        .or(finite(norm).not())
        .or(value(norm).equal(0).and(nonzero.equal(1))),
      () => {
        phase().assign(4);
        result().z.assign(1);
      },
    ).ElseIf(value(norm).equal(0), () => phase().assign(3));
  })()
    .compute(1)
    .setName("plateSimMembraneInitializeControl");
  const matrixDirection = Fn(() => {
    If(phase().equal(1), () => {
      const row = uint(instanceIndex);
      at(row, 4).assign(apply(row, 3));
    });
  })()
    .compute(size)
    .setName("plateSimMembraneMatrixDirection");
  const chooseStep = Fn(() => {
    If(phase().equal(1), () => {
      const norm = vec2(0).toVar(),
        rz = vec2(0).toVar(),
        curvature = vec2(0).toVar();
      const inverseLoadNorm = float(1)
        .div(sqrt(value(stats().zw)))
        .toVar();
      Loop(size, ({ i }) => {
        const row = uint(i),
          r = at(row, 1).toVar();
        const normalized = multiplyFloatPair(r, inverseLoadNorm).toVar();
        norm.assign(addFloatPair(norm, multiplyFloatPairs(normalized, normalized)));
        rz.assign(addFloatPair(rz, multiplyFloatPairs(r, at(row, 2))));
        curvature.assign(addFloatPair(curvature, multiplyFloatPairs(at(row, 3), at(row, 4))));
      });
      If(
        value(norm)
          .lessThanEqual(iterationTolerance * iterationTolerance)
          .and(result().x.greaterThanEqual(0)),
        () => {
          phase().assign(2);
        },
      )
        .ElseIf(
          positive(curvature).and(positive(rz)).and(finite(curvature)).and(finite(rz)),
          () => {
            state().zw.assign(divideFloatPairs(rz, curvature));
            stats().xy.assign(rz);
          },
        )
        .Else(() => {
          phase().assign(4);
          result().z.assign(2);
        });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneChooseStep");
  const update = Fn(() => {
    If(phase().equal(1), () => {
      const row = uint(instanceIndex);
      at(row, 0).assign(addFloatPair(at(row, 0), multiplyFloatPairs(at(row, 3), state().zw)));
      at(row, 1).assign(
        addFloatPair(at(row, 1), multiplyFloatPairs(at(row, 4), state().zw).negate()),
      );
    });
  })()
    .compute(size)
    .setName("plateSimMembraneUpdate");
  const chooseDirection = Fn(() => {
    If(phase().equal(1), () => {
      const rz = vec2(0).toVar();
      Loop(size, ({ i }) => {
        const row = uint(i);
        rz.assign(addFloatPair(rz, multiplyFloatPairs(at(row, 1), at(row, 2))));
      });
      result().xy.assign(divideFloatPairs(rz, stats().xy));
      state().y.addAssign(1);
      If(state().y.greaterThanEqual(maximumIterations), () => phase().assign(2));
    });
  })()
    .compute(1)
    .setName("plateSimMembraneChooseDirection");
  const direction = Fn(() => {
    If(phase().equal(1), () => {
      const row = uint(instanceIndex);
      at(row, 3).assign(addFloatPair(at(row, 2), multiplyFloatPairs(at(row, 3), result().xy)));
    });
  })()
    .compute(size)
    .setName("plateSimMembraneDirection");
  const originalResidual = Fn(() => {
    If(phase().equal(2), () => {
      const row = uint(instanceIndex);
      at(row, 1).assign(addFloatPair(inputs.drive(row), apply(row, 0).negate()));
    });
  })()
    .compute(size)
    .setName("plateSimMembraneOriginalResidual");
  const verify = Fn(() => {
    If(phase().equal(2), () => {
      const norm = vec2(0).toVar(),
        correction = vec2(0).toVar(),
        estimate = vec2(0).toVar();
      const inverseLoadNorm = float(1)
        .div(sqrt(value(stats().zw)))
        .toVar();
      const estimateScale = float(0).toVar();
      Loop(size, ({ i }) => {
        estimateScale.assign(max(estimateScale, value(at(uint(i), 0)).abs()));
      });
      Loop(size, ({ i }) => {
        // Scale before squaring: equation units must not turn a small nonzero
        // residual into zero through float underflow.
        const row = uint(i),
          r = multiplyFloatPair(at(row, 1), inverseLoadNorm).toVar();
        norm.assign(addFloatPair(norm, multiplyFloatPairs(r, r)));
        If(estimateScale.greaterThan(0), () => {
          const z = multiplyFloatPair(at(row, 2), float(1).div(estimateScale)).toVar();
          const x = multiplyFloatPair(at(row, 0), float(1).div(estimateScale)).toVar();
          correction.assign(addFloatPair(correction, multiplyFloatPairs(z, z)));
          estimate.assign(addFloatPair(estimate, multiplyFloatPairs(x, x)));
        });
      });
      const relative = value(norm).toVar();
      const correctionRelative = value(correction).div(value(estimate)).toVar();
      result().w.assign(sqrt(relative));
      verification().x.assign(sqrt(correctionRelative));
      If(
        relative
          .lessThanEqual(tolerance * tolerance)
          .and(finite(norm))
          .and(correctionRelative.lessThanEqual(tolerance * tolerance)),
        () => {
          phase().assign(3);
        },
      )
        .ElseIf(state().y.lessThan(maximumIterations).and(finite(norm)), () => {
          phase().assign(1);
          result().xy.assign(vec2(-1, 0));
        })
        .Else(() => {
          phase().assign(4);
          result().z.assign(3);
        });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneVerify");
  const initializationPasses = [
    initialize,
    factorize,
    precondition(false, true),
    initializeControl,
  ];
  const stepPasses = [
    matrixDirection,
    chooseStep,
    update,
    precondition(false),
    chooseDirection,
    direction,
    originalResidual,
    precondition(false, false, true),
    verify,
    precondition(true),
  ];
  return {
    initializationPasses,
    stepPasses,
    attribute,
    factorAttribute,
    controlAttribute,
    complete: phase().equal(3),
    failed: phase().equal(4),
    amplitude: (row: Node) => at(row, 0),
    bytes:
      attribute.array.byteLength +
      factorAttribute.array.byteLength +
      controlAttribute.array.byteLength,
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
