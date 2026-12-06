import {
  Fn,
  If,
  abs,
  atomicAdd,
  atomicMax,
  atomicStore,
  float,
  instanceIndex,
  max,
  min,
  select,
  storage,
  uint,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import {
  addFloatPair as addPair,
  multiplyFloatPair as multiplyPair,
} from "../behaviours/pairedFloat";
import { localSedimentCapacity, sedimentLoadingBranch } from "../behaviours/sedimentCapacity";
import { createForestMaxima } from "./forestMaxima";
import { createTreeFlowResponses } from "./treeFlowResponses";

export type ImplicitSedimentInputs = {
  count: number;
  bareHeightKm: (slot: Node) => Node;
  bulkSedimentKm: (slot: Node) => Node;
  /** Time-integrated carrying coefficient; capacity = k * height difference. */
  coefficient: (slot: Node) => Node;
  /** Unsigned receiver; values >= count denote an outlet. The graph is acyclic. */
  parent: (slot: Node) => Node;
  children: (slot: Node, visit: (child: Node) => void) => void;
};

/**
 * GPU nonlinear river transport solve. Inputs stay immutable.
 * Produces height/flow requests only; no live material state is changed here.
 *
 * At every node, available = initial sediment + incoming child flows,
 * S = available - q, h = Airy(bare,S), q = min(available,max(k*(h-h_parent),0)).
 * Outlets have q=0. Eliminating each cell's own loading from its capacity
 * equation gives a bounded local derivative before Newton. Rational subtree
 * messages and an affine downstream solve evaluate its correction. A GPU
 * residual line search chooses updates; only the original capacity and loading
 * equations can set completion. Host batches never read a residual to choose physics.
 *
 * Short inner batches retain partial GPU state. Per-basin completion is checked
 * before using any response; a scheduling budget never publishes a partial
 * solve. Matching positive material/marker application is in sedimentTransfer.
 * Marine redistribution and live evolving-column integration remain pending.
 */
export function createImplicitSediment(inputs: ImplicitSedimentInputs) {
  const { count } = inputs;
  const allocate = (records: number) => {
    const attribute = new StorageBufferAttribute(new Float32Array(records * 4), 4);
    return { attribute, node: storage(attribute, "vec4", records) };
  };
  const current = allocate(count),
    candidate = allocate(count),
    trialState = allocate(count),
    coefficients = allocate(count * 2),
    diagnostics = allocate(count);
  const affine = [allocate(count), allocate(count)];
  // (reserved,reserved,phase,iterations), (line step,old merit,commit,backtracks),
  // (latest merit,original residual,local residual,error).
  // Phases0solve,1line,3done,4error,5inner,6new inner,7inner ready.
  const control = allocate(count * 3);
  const reduction = createForestMaxima(
    count,
    inputs.parent,
    (slot) => {
      const value = diagnostics.node.element(slot);
      return vec4(max(abs(value.x), abs(value.y)), 0, value.zw);
    },
    (slot) => diagnostics.node.element(slot).xy,
  );
  const root = () => reduction.root(uint(instanceIndex));
  const isRoot = () => root().equal(uint(instanceIndex));
  const c = (row: number) => control.node.element(root().mul(3).add(row));
  const statusAttribute = new StorageBufferAttribute(new Uint32Array(4), 1);
  const status = storage(statusAttribute, "uint", 4).toAtomic();
  const completedStatus = storage(statusAttribute, "uint", 4).toReadOnly();
  const phase = () => c(0).z;
  const pendingInner = () => phase().equal(5).or(phase().equal(6));
  const tolerance = 2e-6;
  const positiveParent = (slot: Node) =>
    inputs.parent(slot).lessThan(uint(count)).and(inputs.coefficient(slot).greaterThan(0));
  // Keep sub-ulp Newton corrections. Steep channels amplify a rounded height
  // difference by k; storing only absolute float32 heights stalls the residual.
  const equations = (slot: Node, field: (index: Node) => Node) => {
    const value = field(slot).toVar();
    const supply = vec2(inputs.bulkSedimentKm(slot), 0).toVar();
    inputs.children(slot, (child) => supply.assign(addPair(supply, field(child).yw)));
    const available = supply.x.add(supply.y).toVar();
    const bulkPair = addPair(supply, value.yw.negate()).toVar();
    const bulk = bulkPair.x.add(bulkPair.y).toVar();
    const loading = sedimentLoadingBranch(inputs.bareHeightKm(slot), bulk);
    const gradient = float(0).toVar(),
      parentHeight = vec2(0).toVar();
    const hasParent = positiveParent(slot).toVar();
    If(hasParent, () => {
      const difference = addPair(value.xz, field(inputs.parent(slot)).xz.negate()).toVar();
      gradient.assign(inputs.coefficient(slot).mul(difference.x.add(difference.y)));
      parentHeight.assign(field(inputs.parent(slot)).xz);
    });
    const local = localSedimentCapacity(
      inputs.bareHeightKm(slot),
      supply,
      parentHeight,
      inputs.coefficient(slot),
    );
    const exact = select(hasParent, min(available, max(gradient, 0)), float(0)).toVar();
    const heightResidual = (intercept: Node, response: Node) => {
      const difference = addPair(value.xz, vec2(intercept.negate(), 0));
      const error = addPair(difference, multiplyPair(bulkPair, response).negate()).toVar();
      return error.x.add(error.y);
    };
    const heightError = heightResidual(loading.intercept, loading.response).toVar();
    const signedFlowError = value.y.sub(gradient).add(value.w).toVar();
    const localHeightError = heightResidual(local.intercept, local.response).toVar();
    const supplyError = addPair(value.yw, supply.negate()).toVar();
    // Evaluate the interior residual through the original equations. This
    // preserves small corrections instead of rounding q to a large local target.
    const flowError = select(
      hasParent,
      select(
        local.supplyLimited,
        supplyError.x.add(supplyError.y),
        select(
          local.interior,
          signedFlowError.mul(local.inverse).add(localHeightError.mul(local.parentWeight)),
          value.y.add(value.w),
        ),
      ),
      value.y.add(value.w),
    ).toVar();
    const heightScale = max(1, abs(loading.height)).toVar(),
      flowScale = max(1, abs(available)).toVar();
    const negative = max(bulk.negate(), value.y.negate(), 0).div(flowScale).toVar();
    const exactError = max(
      abs(heightError).div(heightScale),
      abs(value.y.sub(exact).add(value.w)).div(flowScale),
      negative,
    ).toVar();
    const localError = max(
      abs(heightError).div(heightScale),
      abs(flowError).div(flowScale),
    ).toVar();
    const massCorrection = heightError.negate().div(loading.response).toVar();
    const supplyDerivative = select(hasParent, local.supplyDerivative, float(0)).toVar();
    return {
      loading,
      massCorrection,
      complement: select(hasParent, local.complement, float(1)),
      derivatives: vec3(
        supplyDerivative,
        select(hasParent, local.parentDerivative, float(0)),
        // The response solver uses available = massCorrection + sum(child dq).
        // Linearized capacity depends only on sum(child dq), so remove the
        // artificial source's contribution from its affine intercept.
        flowError.negate().sub(supplyDerivative.mul(massCorrection)),
      ),
      statistics: vec4(max(abs(heightError), abs(flowError)), 0, exactError, localError),
    };
  };
  const reset = Fn(() => {
    If(isRoot(), () => {
      c(0).assign(vec4(0, 0, 0, 0));
      c(1).assign(vec4(1, 0, 0, 0));
      c(2).assign(vec4(0));
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveReset");
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    current.node
      .element(slot)
      .assign(
        vec4(
          sedimentLoadingBranch(inputs.bareHeightKm(slot), inputs.bulkSedimentKm(slot)).height,
          0,
          0,
          0,
        ),
      );
    candidate.node.element(slot).assign(vec4(0));
    diagnostics.node.element(slot).assign(vec4(0));
  })()
    .compute(count)
    .setName("plateSimSedimentSolveInitialize");
  const linearize = Fn(() => {
    If(phase().equal(0), () => {
      const slot = uint(instanceIndex),
        value = equations(slot, (at) => current.node.element(at));
      coefficients.node
        .element(slot.mul(2))
        .assign(vec4(value.derivatives, value.loading.response));
      coefficients.node
        .element(slot.mul(2).add(1))
        .assign(vec4(value.massCorrection, value.complement, 0, 0));
      diagnostics.node.element(slot).assign(value.statistics);
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveLinearize");
  const prepare = Fn(() => {
    If(isRoot(), () => {
      c(1).z.assign(0);
      If(phase().equal(0), () => {
        const stats = reduction.value(uint(instanceIndex)).toVar();
        c(2).xyz.assign(vec3(stats.x, stats.z, stats.w));
        If(stats.z.lessThanEqual(tolerance), () => {
          phase().assign(3);
        }).Else(() => {
          c(1).x.assign(1);
          c(1).y.assign(stats.x);
          c(0).w.addAssign(1);
          phase().assign(6);
        });
      });
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolvePrepare");
  const responses = createTreeFlowResponses({
    count,
    children: inputs.children,
    active: pendingInner,
    restart: () => phase().equal(6),
    roundsPerBatch: 4,
    matrix: (slot, known) => {
      const coefficient = coefficients.node.element(slot.mul(2)).toVar();
      const second = coefficients.node.element(slot.mul(2).add(1)).toVar();
      const supplyCorrection = second.x;
      const inverse = float(1).div(coefficient.w).toVar();
      const t = coefficient.y;
      const a = coefficient.x.mul(inverse).toVar();
      const b = coefficient.z;
      const total = supplyCorrection.add(known.x).toVar();
      return [
        vec3(a, b, a.mul(total).add(b.mul(known.y)).add(coefficient.z.mul(inverse))),
        vec3(0, t, t.mul(known.y.add(inverse))),
        vec3(0, second.y, second.y.mul(known.y).add(inverse)),
      ];
    },
  });
  const innerFlags = Fn(() => {
    const slot = uint(instanceIndex);
    const incomplete = pendingInner().and(responses.resolved(slot).not());
    diagnostics.node.element(slot).assign(vec4(0, 0, select(incomplete, float(1), float(0)), 0));
  })()
    .compute(count)
    .setName("plateSimSedimentSolveInnerFlags");
  const chooseInner = Fn(() => {
    If(isRoot().and(pendingInner()), () => {
      If(responses.failed, () => {
        phase().assign(4);
        c(2).w.assign(1);
      })
        .ElseIf(reduction.maximum(uint(instanceIndex), 2).equal(0), () => {
          phase().assign(7);
        })
        .Else(() => {
          phase().assign(5);
        });
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveChooseInner");
  const heightCoefficients = Fn(() => {
    If(phase().equal(7), () => {
      const slot = uint(instanceIndex),
        coefficient = coefficients.node.element(slot.mul(2)).toVar();
      const second = coefficients.node.element(slot.mul(2).add(1)).toVar();
      const supplyCorrection = second.x;
      const known = vec2(0).toVar();
      inputs.children(slot, (child) => known.addAssign(responses.response(child)));
      const inverse = float(1).div(coefficient.w).toVar(),
        t = coefficient.y;
      const denominator = second.y.mul(known.y).add(inverse).toVar();
      const intercept = second.y
        .mul(supplyCorrection.add(known.x))
        .sub(coefficient.z)
        .div(denominator)
        .toVar();
      affine[0].node
        .element(slot)
        .assign(
          vec4(
            intercept,
            t.div(denominator),
            select(positiveParent(slot), float(inputs.parent(slot)), float(-1)),
            0,
          ),
        );
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveHeightCoefficients");
  const compose = [0, 1].map((source) =>
    Fn(() => {
      If(phase().equal(7), () => {
        const slot = uint(instanceIndex),
          value = affine[source].node.element(slot).toVar();
        If(value.z.greaterThanEqual(0), () => {
          const parent = affine[source].node.element(uint(value.z)).toVar();
          const next = vec4(
            value.x.add(value.y.mul(parent.x)),
            value.y.mul(parent.y),
            parent.z,
            0,
          ).toVar();
          value.assign(next);
        });
        affine[1 - source].node.element(slot).assign(value);
      });
    })()
      .compute(count)
      .setName(`plateSimSedimentSolveHeightCompose${source}`),
  );
  const rounds = Math.ceil(Math.log2(count)),
    finalHeight = affine[rounds % 2].node;
  const makeCandidate = Fn(() => {
    If(phase().equal(7), () => {
      const slot = uint(instanceIndex),
        response = responses.response(slot).toVar(),
        flow = float(0).toVar();
      If(positiveParent(slot), () =>
        flow.assign(response.x.sub(response.y.mul(finalHeight.element(inputs.parent(slot)).x))),
      );
      candidate.node.element(slot).xy.assign(vec2(finalHeight.element(slot).x, flow));
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveCandidate");
  const startLine = Fn(() => {
    If(isRoot().and(phase().equal(7)), () => {
      phase().assign(1);
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveStartLine");
  const trial = Fn(() => {
    If(phase().equal(1), () => {
      const slot = uint(instanceIndex),
        old = current.node.element(slot).toVar();
      const change = candidate.node.element(slot).xy.mul(c(1).x).toVar();
      const height = addPair(old.xz, vec2(change.x, 0)).toVar();
      const flow = addPair(old.yw, vec2(change.y, 0)).toVar();
      trialState.node.element(slot).assign(vec4(height.x, flow.x, height.y, flow.y));
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveTrial");
  const trialResidual = Fn(() => {
    If(phase().equal(1), () => {
      const slot = uint(instanceIndex);
      diagnostics.node
        .element(slot)
        .assign(equations(slot, (at) => trialState.node.element(at)).statistics);
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveTrialResidual");
  const accept = Fn(() => {
    If(isRoot(), () => {
      If(phase().equal(1), () => {
        const stats = reduction.value(uint(instanceIndex)).toVar();
        c(2).xyz.assign(vec3(stats.x, stats.z, stats.w));
        If(
          stats.x
            .lessThanEqual(c(1).y.mul(float(1).sub(c(1).x.mul(0.0001))))
            .or(stats.z.lessThanEqual(tolerance)),
          () => {
            c(1).z.assign(1);
            phase().assign(0);
          },
        ).Else(() => {
          c(1).x.mulAssign(0.5);
          c(1).w.addAssign(1);
          If(c(1).x.lessThan(1 / 1048576), () => {
            phase().assign(4);
            c(2).w.assign(2);
          });
        });
      });
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveAccept");
  const commit = Fn(() => {
    If(c(1).z.greaterThan(0), () => {
      const slot = uint(instanceIndex);
      current.node.element(slot).assign(trialState.node.element(slot));
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveCommitTrial");
  const clearStatus = Fn(() => {
    for (let i = 0; i < 4; i++) atomicStore(status.element(i), uint(0));
  })()
    .compute(1)
    .setName("plateSimSedimentSolveClearStatus");
  const collectStatus = Fn(() => {
    If(isRoot(), () => {
      If(phase().notEqual(3), () => atomicAdd(status.element(0), uint(1)));
      If(phase().equal(4), () => atomicAdd(status.element(1), uint(1)));
      // The destination was cleared to zero. Most spherical roots are dry
      // padding/ocean outlets with no Newton work; zero cannot change a max.
      // Avoid sending all those roots to the same two atomic addresses.
      If(c(0).w.greaterThan(0), () => atomicMax(status.element(2), uint(c(0).w)));
      If(c(1).w.greaterThan(0), () => atomicMax(status.element(3), uint(c(1).w)));
    });
  })()
    .compute(count)
    .setName("plateSimSedimentSolveCollectStatus");
  const initializationPasses = [
    ...reduction.initializationPasses,
    reset,
    initialize,
    clearStatus,
    collectStatus,
  ];
  const stepPasses = [
    linearize,
    ...reduction.passes,
    prepare,
    ...responses.solvePasses,
    innerFlags,
    ...reduction.maximumPasses,
    chooseInner,
    heightCoefficients,
    ...Array.from({ length: rounds }, (_, i) => compose[i % 2]),
    makeCandidate,
    startLine,
    trial,
    trialResidual,
    ...reduction.passes,
    accept,
    commit,
    clearStatus,
    collectStatus,
  ];
  return {
    initializationPasses,
    stepPasses,
    bytes: count * 176 + 16 + responses.bytes + reduction.bytes,
    attribute: current.attribute,
    controlAttribute: control.attribute,
    statusAttribute,
    field: (slot: Node) => current.node.element(slot).xy.add(current.node.element(slot).zw),
    complete: completedStatus.element(0).equal(0).and(completedStatus.element(1).equal(0)),
    failed: completedStatus.element(1).greaterThan(0),
    initialize(renderer: WebGPURenderer) {
      renderer.compute(initializationPasses as never);
    },
    step(renderer: WebGPURenderer) {
      renderer.compute(stepPasses as never);
    },
    dispose() {
      responses.dispose();
      reduction.dispose();
      for (const pass of [
        reset,
        clearStatus,
        collectStatus,
        initialize,
        linearize,
        prepare,
        innerFlags,
        chooseInner,
        heightCoefficients,
        ...compose,
        makeCandidate,
        startLine,
        trial,
        trialResidual,
        accept,
        commit,
      ])
        pass.dispose();
    },
  };
}
