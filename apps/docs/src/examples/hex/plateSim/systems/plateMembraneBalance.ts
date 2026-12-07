import {
  Fn,
  If,
  atomicLoad,
  atomicMax,
  atomicStore,
  floatBitsToUint,
  instanceIndex,
  max,
  min,
  select,
  sqrt,
  storage,
  uint,
  uintBitsToFloat,
  vec2,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { addFloatPair, divideFloatPairs, multiplyFloatPairs } from "../behaviours/pairedFloat";
import { createComputeGate } from "./computeGate";
import { createComputeDispatchGate } from "./computeDispatchGate";
import { createPairedSum } from "./pairedSum";
import { createMaximumBound } from "./maximumBound";
import { createPlateMembranePairedOperator } from "./plateMembranePairedOperator";
import { createPlateMembraneMatrix } from "./plateMembraneMatrix";
import { createPlateMembraneMatrixOperator } from "./plateMembraneMatrixOperator";
import { createPlateMembraneMultilevel } from "./plateMembraneMultilevel";
import type { createPlateTriangleMesh } from "./plateTriangleMesh";

/** Experimental GPU conjugate-gradient solve in two tangent coordinates.
 * Coefficients and drive remain immutable until completion or explicit reset.
 * Cached assembly is phase5 and progresses one bounded batch per tick;
 * the same tick may begin CG after the last batch. Phase1 solves, phase2
 * verifies, phase3 is complete and phase4 failed. Initialization never submits
 * the entire cache assembly. Coefficients stay frozen through both phases.
 * All iterates, products, reductions, convergence/failure decisions and work
 * gating are GPU resident. Host iteration budgets only submit a fixed list.
 * The recursive target is1e-10; publication eligibility requires an independent
 * original-equation residual <=1e-6. Failed/incomplete x is scratch only.
 * No artificial drag, iteration-selected readback, or material update occurs.
 * Optional additive multilevel preconditioning changes search directions only;
 * cost and convergence must be measured before live integration.
 * Optional load normalization selects an exact power of two entirely on GPU.
 * It keeps squared residuals away from under/overflow without changing the
 * operator or relative convergence limits. Published velocity restores units;
 * nonfinite rescaled solutions still fail before publication.
 * Optional initial velocity is checked by the original operator in phase6
 * during initialization. Immediate completion requires the same1e-10 solve
 * target (and thus also satisfies1e-6 publication); otherwise CG resumes.
 */
export function createPlateMembraneBalance(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  drive: (slot: Node) => Node;
  etaH: (a: Node, b: Node, c: Node) => Node;
  basal: (slot: Node) => Node;
  multilevel?: boolean;
  cacheMatrix?: boolean;
  normalizeLoad?: boolean;
  /** Optional GPU uint revision for cached viscosity/drag coefficients. The
   * owner must change it whenever either coefficient field changes, and hold
   * it fixed throughout a solve. Matching completed caches skip reassembly.
   * Without a revision every initialization rebuilds, as before. */
  coefficientRevision?: Node;
  /** Optional paired tangent velocity in physical units, e.g. a prior completed
   * publication. It is only a numerical initial guess. The original operator
   * must verify it against the new load before it can complete the solve. */
  initialVelocity?: (slot: Node) => Node;
}) {
  if (options.coefficientRevision !== undefined && !options.cacheMatrix)
    throw new Error("Coefficient revisions require a cached local matrix");
  const { mesh, drive } = options,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 12), 4),
    field = storage(attribute, "vec4", mesh.slots * 3),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(6), 1),
    control = storage(controlAttribute, "uint", 6).toAtomic(),
    statsAttribute = new StorageBufferAttribute(new Float32Array(12), 4),
    stats = storage(statsAttribute, "vec4", 3),
    at = (slot: Node, k: number) => field.element(slot.mul(3).add(k)),
    phase = atomicLoad(control.element(0)),
    iterations = atomicLoad(control.element(1)),
    error = atomicLoad(control.element(2)),
    active = phase.equal(1).or(phase.equal(2)),
    finite = (v: Node) => v.abs().lessThan(3.4028234e38).all(),
    value = (v: Node) => v.x.add(v.y),
    dot = (a: Node, b: Node) =>
      addFloatPair(multiplyFloatPairs(a.xy, b.xy), multiplyFloatPairs(a.zw, b.zw)),
    combine = (a: Node, b: Node, factor: Node) =>
      vec4(
        addFloatPair(a.xy, multiplyFloatPairs(b.xy, factor)),
        addFloatPair(a.zw, multiplyFloatPairs(b.zw, factor)),
      ),
    fail = (code: number) => {
      atomicStore(control.element(0), uint(4));
      atomicMax(control.element(2), uint(code));
    };
  const revisionAttribute =
      options.coefficientRevision !== undefined
        ? new StorageBufferAttribute(new Uint32Array(4), 1)
        : undefined,
    revision = revisionAttribute ? storage(revisionAttribute, "uint", 4) : undefined,
    // ready, completed coefficient revision, reused, current transaction revision
    reused = revision?.element(2).equal(1),
    revisionChanged = revision
      ? uint(options.coefficientRevision!).notEqual(revision.element(3))
      : undefined;
  const operator = createPlateMembranePairedOperator({
    mesh,
    etaH: options.etaH,
    basal: options.basal,
    calculatePower: false,
    velocity: (slot) => select(phase.equal(2).or(phase.equal(6)), at(slot, 0), at(slot, 2)),
  });
  const matrix = options.cacheMatrix
      ? createPlateMembraneMatrix({ mesh, etaH: options.etaH, basal: options.basal })
      : undefined,
    cached = matrix
      ? createPlateMembraneMatrixOperator({ matrix, velocity: (slot) => at(slot, 2) })
      : undefined,
    applied = (slot: Node) =>
      cached
        ? select(phase.equal(2), operator.action(slot), cached.action(slot))
        : operator.action(slot),
    operatorReady = cached
      ? select(phase.equal(2), operator.complete, cached.complete)
      : operator.complete,
    operatorFailed = cached
      ? select(phase.equal(2), operator.failed, cached.failed)
      : operator.failed;
  const preconditioner = options.multilevel
    ? createPlateMembraneMultilevel({
        mesh,
        residual: (slot) => at(slot, 1),
        etaH: options.etaH,
        basal: options.basal,
      })
    : undefined;
  const loadBound = options.normalizeLoad
    ? createMaximumBound(
        mesh.slots,
        phase.equal(1),
        (slot) => {
          const load = at(slot, 1).abs().toVar();
          return max(max(load.x, load.y), max(load.z, load.w));
        },
        "plateSimLocalLoadBound",
      )
    : undefined;
  const residualNorm = createPairedSum(
      mesh.slots,
      (slot) => dot(at(slot, 1), at(slot, 1)),
      "plateSimLocalResidualSum",
    ),
    curvature = createPairedSum(
      mesh.slots,
      (slot) => dot(at(slot, 2), cached ? cached.action(slot) : operator.action(slot)),
      "plateSimLocalCurvatureSum",
    ),
    preconditionedNorm = preconditioner
      ? createPairedSum(
          mesh.slots,
          (slot) => dot(at(slot, 1), preconditioner.solution(slot)),
          "plateSimLocalPreconditionedSum",
        )
      : residualNorm,
    gate = createComputeDispatchGate(),
    bodyGate = createComputeGate();
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(1));
    atomicStore(control.element(1), uint(0));
    atomicStore(control.element(2), uint(0));
    atomicStore(control.element(3), uint(0));
    atomicStore(control.element(4), uint(0));
    atomicStore(control.element(5), uint(0));
    for (let k = 0; k < 3; k++) stats.element(k).assign(vec4(0));
    if (loadBound) stats.element(2).zw.assign(vec2(1));
    if (revision && matrix) {
      const current = uint(options.coefficientRevision!).toVar(),
        reuse = revision
          .element(0)
          .equal(1)
          .and(revision.element(1).equal(current))
          .and(matrix.complete)
          .toVar();
      revision.element(2).assign(uint(reuse));
      revision.element(3).assign(current);
      If(reuse.not(), () => revision.element(0).assign(0));
    }
    If(mesh.complete.not(), () => {
      fail(6);
    });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceReset");
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    for (let k = 0; k < 3; k++) at(slot, k).assign(vec4(0));
    If(phase.equal(1).and(mesh.active(slot)), () => {
      const load = drive(slot).toVar();
      If(finite(load), () => {
        at(slot, 1).assign(load);
        at(slot, 2).assign(load);
        If(load.notEqual(vec4(0)).any(), () => {
          atomicMax(control.element(3), uint(1));
        });
      }).Else(() => {
        atomicMax(control.element(2), uint(1));
      });
      if (options.initialVelocity) {
        const guess = options.initialVelocity(slot).toVar();
        If(finite(guess), () => at(slot, 0).assign(guess)).Else(() => {
          atomicMax(control.element(2), uint(1));
        });
      }
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalBalanceInitialize");
  const chooseScale = Fn(() => {
    if (loadBound)
      If(phase.equal(1), () => {
        If(loadBound.failed, () => {
          fail(1);
        }).ElseIf(loadBound.maximum.greaterThan(0), () => {
          // Removing the significand gives a power of two. Both it and its
          // reciprocal stay normal (exponents -126..126) and exactly binary.
          const bits = min(
              uint(0x7e800000),
              max(uint(0x00800000), floatBitsToUint(loadBound.maximum).bitAnd(uint(0x7f800000))),
            ).toVar(),
            scale = uintBitsToFloat(bits).toVar(),
            inverse = uintBitsToFloat(uint(0x7f000000).sub(bits)).toVar();
          stats.element(2).zw.assign(vec2(scale, inverse));
        });
      });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceChooseScale");
  const scaleLoad = Fn(() => {
    const slot = uint(instanceIndex);
    If(phase.equal(1), () => {
      if (options.initialVelocity) at(slot, 0).mulAssign(stats.element(2).w);
      for (const k of [1, 2]) at(slot, k).mulAssign(stats.element(2).w);
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalBalanceScaleLoad");
  const initializeNorm = Fn(() => {
    If(phase.equal(1), () => {
      If(error.notEqual(0).or(residualNorm.finite.not()), () => {
        fail(1);
      }).Else(() => {
        stats.element(1).assign(vec4(preconditionedNorm.sum, residualNorm.sum));
        If(value(residualNorm.sum).equal(0), () => {
          If(atomicLoad(control.element(3)).equal(0), () => {
            atomicStore(control.element(0), uint(3));
          }).Else(() => {
            fail(5);
          });
        }).ElseIf(
          preconditionedNorm.finite.not().or(value(preconditionedNorm.sum).lessThanEqual(0)),
          () => {
            fail(3);
          },
        );
      });
    });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceInitializeNorm");
  const beginGuess = Fn(() => {
    If(phase.equal(1), () => {
      atomicStore(control.element(4), uint(0));
      If(error.notEqual(0).or(residualNorm.finite.not()), () => {
        fail(1);
      }).Else(() => {
        // Relative residual always uses the full new load, never the smaller
        // initial-guess residual. This retains the original publication limit.
        stats.element(1).zw.assign(residualNorm.sum);
        If(value(residualNorm.sum).equal(0), () => {
          If(atomicLoad(control.element(3)).equal(0), () => {
            atomicStore(control.element(0), uint(3));
          }).Else(() => fail(5));
        }).Else(() => {
          atomicStore(control.element(0), uint(6));
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceBeginGuess");
  const residualOfGuess = Fn(() => {
    const slot = uint(instanceIndex);
    If(phase.equal(6), () => {
      const load = at(slot, 1),
        applied = operator.action(slot);
      at(slot, 1).assign(
        vec4(
          addFloatPair(load.xy, applied.xy.negate()),
          addFloatPair(load.zw, applied.zw.negate()),
        ),
      );
      if (loadBound)
        If(finite(at(slot, 0).mul(stats.element(2).z)).not(), () => {
          atomicMax(control.element(2), uint(1));
        });
      If(at(slot, 1).notEqual(vec4(0)).any(), () => atomicMax(control.element(4), uint(1)));
    }).ElseIf(phase.equal(3), () => {
      // A globally zero load has the known zero solution even if the supplied
      // guess was nonzero. Never publish that guess through the zero-load path.
      at(slot, 0).assign(vec4(0));
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalBalanceGuessResidual");
  const checkGuess = Fn(() => {
    If(phase.equal(6), () => {
      if (revisionChanged)
        If(revisionChanged, () => {
          revision!.element(0).assign(0);
          fail(7);
        });
      If(phase.equal(6), () => {
        If(operator.failed.or(operator.complete.not()), () => fail(2))
          .ElseIf(
            error
              .notEqual(0)
              .or(residualNorm.finite.not())
              .or(
                value(residualNorm.sum)
                  .equal(0)
                  .and(atomicLoad(control.element(4)).notEqual(0)),
              ),
            () => fail(5),
          )
          .Else(() => {
            const relative = sqrt(
              value(divideFloatPairs(residualNorm.sum, stats.element(1).zw)),
            ).toVar();
            If(finite(relative).not(), () => fail(5)).Else(() => {
              stats.element(2).x.assign(relative);
              If(relative.lessThanEqual(1e-10), () => {
                atomicStore(control.element(0), uint(3));
              })
                .ElseIf(
                  preconditionedNorm.finite
                    .not()
                    .or(value(preconditionedNorm.sum).lessThanEqual(0)),
                  () => fail(3),
                )
                .Else(() => {
                  stats.element(1).xy.assign(preconditionedNorm.sum);
                  atomicStore(control.element(0), uint(1));
                });
            });
          });
      });
    });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceCheckGuess");
  const alpha = Fn(() => {
    atomicStore(control.element(4), uint(0));
    if (revisionChanged)
      If(active.and(revisionChanged), () => {
        revision!.element(0).assign(0);
        fail(7);
      });
    If(active, () => {
      If(operatorFailed.or(operatorReady.not()).or(error.notEqual(0)), () => {
        fail(2);
      }).Else(() => {
        If(phase.equal(1), () => {
          If(
            curvature.finite
              .and(value(curvature.sum).greaterThan(0))
              .and(value(stats.element(1).xy).greaterThan(0)),
            () => {
              const coefficient = divideFloatPairs(stats.element(1).xy, curvature.sum).toVar();
              If(finite(coefficient), () => {
                stats.element(0).xy.assign(coefficient);
              }).Else(() => {
                fail(3);
              });
            },
          ).Else(() => {
            fail(3);
          });
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceAlpha");
  const update = Fn(() => {
    const slot = uint(instanceIndex);
    If(phase.equal(1), () => {
      const coefficient = stats.element(0).xy;
      at(slot, 0).assign(combine(at(slot, 0), at(slot, 2), coefficient));
      at(slot, 1).assign(combine(at(slot, 1), applied(slot), coefficient.negate()));
      If(
        finite(at(slot, 0))
          .and(finite(at(slot, 1)))
          .not(),
        () => {
          atomicMax(control.element(2), uint(1));
        },
      );
    });
    If(phase.equal(2).and(mesh.active(slot)), () => {
      const load = loadBound ? drive(slot).mul(stats.element(2).w) : drive(slot),
        applied = operator.action(slot);
      at(slot, 1).assign(
        vec4(
          addFloatPair(load.xy, applied.xy.negate()),
          addFloatPair(load.zw, applied.zw.negate()),
        ),
      );
      if (loadBound)
        If(finite(at(slot, 0).mul(stats.element(2).z)).not(), () => {
          atomicMax(control.element(2), uint(1));
        });
    });
    If(active.and(at(slot, 1).notEqual(vec4(0)).any()), () => {
      atomicMax(control.element(4), uint(1));
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalBalanceUpdate");
  const advance = Fn(() => {
    If(active, () => {
      If(
        error
          .notEqual(0)
          .or(residualNorm.finite.not())
          .or(preconditionedNorm.finite.not())
          .or(
            value(residualNorm.sum)
              .equal(0)
              .and(atomicLoad(control.element(4)).notEqual(0)),
          ),
        () => {
          fail(5);
        },
      ).Else(() => {
        const relative = sqrt(
          value(divideFloatPairs(residualNorm.sum, stats.element(1).zw)),
        ).toVar();
        If(finite(relative).not(), () => {
          fail(5);
        }).Else(() => {
          If(phase.equal(2), () => {
            stats.element(2).x.assign(relative);
            If(relative.lessThanEqual(1e-6), () => {
              atomicStore(control.element(0), uint(3));
            }).Else(() => {
              If(iterations.greaterThanEqual(4096), () => {
                fail(4);
              }).Else(() => {
                stats.element(1).xy.assign(preconditionedNorm.sum);
                stats.element(0).zw.assign(vec2(0));
                atomicStore(control.element(0), uint(1));
              });
            });
          }).Else(() => {
            atomicStore(control.element(1), iterations.add(1));
            stats.element(2).y.assign(relative);
            If(relative.lessThanEqual(1e-10), () => {
              atomicStore(control.element(0), uint(2));
            }).Else(() => {
              If(iterations.greaterThanEqual(4096), () => {
                fail(4);
              }).Else(() => {
                const coefficient = divideFloatPairs(
                  preconditionedNorm.sum,
                  stats.element(1).xy,
                ).toVar();
                If(finite(coefficient), () => {
                  stats.element(0).zw.assign(coefficient);
                  stats.element(1).xy.assign(preconditionedNorm.sum);
                }).Else(() => {
                  fail(5);
                });
              });
            });
          });
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimLocalBalanceAdvance");
  const direction = Fn(() => {
    const slot = uint(instanceIndex);
    If(phase.equal(1), () => {
      at(slot, 2).assign(
        combine(
          preconditioner ? preconditioner.solution(slot) : at(slot, 1),
          at(slot, 2),
          stats.element(0).zw,
        ),
      );
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalBalanceDirection");
  const prepare = Fn(() => {
    if (matrix)
      If(reused ? phase.equal(1).and(reused.not()) : phase.equal(1), () => {
        atomicStore(control.element(0), uint(5));
      });
  })()
    .compute(1)
    .setName("plateSimLocalCachePrepare");
  const prepared = Fn(() => {
    if (matrix)
      If(phase.equal(5), () => {
        atomicStore(control.element(5), atomicLoad(control.element(5)).add(1));
        if (revisionChanged)
          If(revisionChanged, () => {
            revision!.element(0).assign(0);
            fail(7);
          });
        If(phase.equal(5).and(matrix.failed), () => {
          fail(2);
        }).ElseIf(phase.equal(5).and(matrix.complete), () => {
          if (revision) {
            revision.element(0).assign(1);
            revision.element(1).assign(revision.element(3));
          }
          atomicStore(control.element(0), uint(1));
        });
      });
  })()
    .compute(1)
    .setName("plateSimLocalCachePrepared");
  const preconditionPasses = (condition: Node, name: string) =>
    preconditioner
      ? [
          ...bodyGate.group(condition, preconditioner.passes, name + "Body"),
          ...gate.group(condition, preconditionedNorm.passes, name + "Reduction"),
        ]
      : [];
  const initialization = [
      reset,
      initialize,
      ...(loadBound ? [...loadBound.passes, chooseScale, scaleLoad] : []),
      ...(matrix
        ? [
            ...bodyGate.group(
              matrix.geometryComplete.not(),
              matrix.geometryPasses,
              "plateSimLocalCacheTopologyGate",
            ),
            ...(reused
              ? bodyGate.group(reused.not(), matrix.begin, "plateSimLocalCacheBeginGate")
              : matrix.begin),
          ]
        : []),
      ...(preconditioner
        ? reused
          ? bodyGate.group(reused.not(), preconditioner.setup, "plateSimLocalCacheDiagonalGate")
          : preconditioner.setup
        : []),
      ...(options.initialVelocity
        ? [
            ...gate.group(phase.equal(1), residualNorm.passes, "plateSimLocalFullLoadNormGate"),
            beginGuess,
            ...bodyGate.group(phase.equal(6), operator.passes, "plateSimLocalGuessOperatorGate"),
            residualOfGuess,
            ...gate.group(phase.equal(6), residualNorm.passes, "plateSimLocalGuessNormGate"),
            ...preconditionPasses(phase.equal(6), "plateSimLocalGuessPreconditionGate"),
            checkGuess,
          ]
        : [
            ...preconditionPasses(phase.equal(1), "plateSimLocalInitialPreconditionGate"),
            ...gate.group(phase.equal(1), residualNorm.passes, "plateSimLocalInitialNormGate"),
            initializeNorm,
          ]),
      ...bodyGate.group(phase.equal(1), [direction], "plateSimLocalInitialDirectionGate"),
      ...(matrix ? [prepare] : []),
    ],
    iteration = [
      ...(matrix
        ? [
            ...bodyGate.group(phase.equal(5), matrix.batch, "plateSimLocalCacheAssemblyGate"),
            prepared,
          ]
        : []),
      ...bodyGate.group(
        cached ? phase.equal(2) : active,
        operator.passes,
        "plateSimLocalMatrixGate",
      ),
      ...(cached
        ? bodyGate.group(phase.equal(1), cached.passes, "plateSimLocalCachedMatrixGate")
        : []),
      ...gate.group(phase.equal(1), curvature.passes, "plateSimLocalCurvatureGate"),
      alpha,
      ...bodyGate.group(active, [update], "plateSimLocalUpdateGate"),
      ...gate.group(active, residualNorm.passes, "plateSimLocalNormGate"),
      ...preconditionPasses(active, "plateSimLocalPreconditionGate"),
      advance,
      ...bodyGate.group(phase.equal(1), [direction], "plateSimLocalDirectionGate"),
    ];
  return {
    attribute,
    controlAttribute,
    statsAttribute,
    revisionAttribute,
    operator,
    initialization,
    iteration,
    preparationBatches: matrix?.assemblyBatches ?? 0,
    bytes:
      attribute.array.byteLength +
      controlAttribute.array.byteLength +
      statsAttribute.array.byteLength +
      (revisionAttribute?.array.byteLength ?? 0) +
      operator.bytes +
      (matrix && cached ? matrix.bytes + cached.bytes : 0) +
      residualNorm.bytes +
      curvature.bytes +
      (preconditioner ? preconditioner.bytes + preconditionedNorm.bytes : 0) +
      (loadBound?.bytes ?? 0) +
      gate.bytes +
      bodyGate.bytes,
    complete: phase.equal(3),
    failed: phase.equal(4),
    solution: (slot: Node) => (loadBound ? at(slot, 0).mul(stats.element(2).z) : at(slot, 0)),
    initialize(renderer: WebGPURenderer) {
      renderer.compute(initialization as never);
    },
    tick(renderer: WebGPURenderer, budget = 1) {
      if (!Number.isInteger(budget) || budget < 1 || budget > 4097)
        throw new Error("Invalid local balance iteration budget");
      for (let k = 0; k < budget; k++) renderer.compute(iteration as never);
    },
    dispose() {
      gate.dispose();
      loadBound?.dispose();
      chooseScale.dispose();
      scaleLoad.dispose();
      bodyGate.dispose();
      prepare.dispose();
      prepared.dispose();
      operator.dispose();
      cached?.dispose();
      matrix?.dispose();
      if (preconditioner) {
        preconditioner.dispose();
        preconditionedNorm.dispose();
      }
      curvature.dispose();
      residualNorm.dispose();
      for (const pass of [
        reset,
        initialize,
        initializeNorm,
        beginGuess,
        residualOfGuess,
        checkGuess,
        alpha,
        update,
        advance,
        direction,
      ])
        pass.dispose();
    },
  };
}
