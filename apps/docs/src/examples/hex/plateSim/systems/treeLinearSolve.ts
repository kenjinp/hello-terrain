import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicLoad,
  atomicStore,
  bool,
  float,
  instanceIndex,
  max,
  min,
  select,
  storage,
  uint,
  vec4,
} from "three/tsl";
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";

export type TreeLinearInputs = {
  count: number;
  /** A nonnegative diagonal anchor; each connected component needs one > 0. */
  anchor: (slot: Node) => Node;
  rhs: (slot: Node) => Node;
  /** Symmetric nonnegative edge weights on an acyclic graph, maximum degree 8. */
  neighbours: (slot: Node, visit: (neighbour: Node, weight: Node) => void) => void;
};

/**
 * Solve a grounded tree Laplacian: a_i x_i + sum_j w_ij (x_i-x_j) = b_i.
 *
 * Parallel Schur elimination removes an independent set of degree 0/1/2 nodes.
 * Degree 2 removal joins its neighbours, so the graph stays a forest and never
 * increases degree. Positive anchors are stored separately from incident weights
 * to avoid subtracting nearly equal diagonal terms in a stiff diffusion solve.
 * Eliminating j adds w_ij*a_j/d_j to anchor i, w_ij*b_j/d_j to rhs i, and joins
 * its two neighbours with w_ij*w_jk/d_j, where d_j=a_j+sum_k w_jk.
 *
 * Fixed integer hash priorities select a reproducible independent set; they
 * affect elimination order only, not the equation or any physical parameter.
 * Every nonempty tree has eligible vertices. Priorities choose at least one,
 * so N rounds suffice, with typical logarithmic contraction. Completion is GPU
 * state, never inferred from a fixed iteration budget. The host can batch rounds
 * across frames. Back substitution remains gated until all nodes are eliminated.
 *
 * No evolving values are read back. The input graph must be symmetric/acyclic;
 * caller fixtures validate that contract. A singular isolated equation records
 * an error and blocks back substitution. Not yet used by live river transport.
 */
export function createTreeLinearSolve(inputs: TreeLinearInputs) {
  const { count } = inputs;
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffff)
    throw new Error("Tree solve requires 1..2^24-1 slots");
  const degreeLimit = 8;
  const rows = [0, 1].map(() => new StorageBufferAttribute(new Float32Array(count * 4), 4));
  const links = [0, 1].map(
    () => new StorageBufferAttribute(new Uint32Array(count * degreeLimit), 1),
  );
  const weights = [0, 1].map(
    () => new StorageBufferAttribute(new Float32Array(count * degreeLimit), 1),
  );
  const rowRead = rows.map((a) => storage(a, "vec4", count).toReadOnly());
  const rowWrite = rows.map((a) => storage(a, "vec4", count));
  const linkRead = links.map((a) => storage(a, "uint", count * degreeLimit).toReadOnly());
  const linkWrite = links.map((a) => storage(a, "uint", count * degreeLimit));
  const weightRead = weights.map((a) => storage(a, "float", count * degreeLimit).toReadOnly());
  const weightWrite = weights.map((a) => storage(a, "float", count * degreeLimit));
  // Two vec4 records: (rhs/d, w0/d, w1/d, round), (id0,id1,solution,reserved).
  const attribute = new StorageBufferAttribute(new Float32Array(count * 8), 4);
  const result = storage(attribute, "vec4", count * 2);
  // active count, elimination round, substitution round, errors.
  const controlAttribute = new StorageBufferAttribute(new Uint32Array(4), 1);
  const control = storage(controlAttribute, "uint", 4).toAtomic();
  const indirectAttribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
  const indirect = storage(indirectAttribute, "uint", 3);
  let from = 0;
  const index = (slot: Node, edge: Node) => slot.mul(degreeLimit).add(edge);
  const each = (end: Node, visit: (edge: Node) => void) =>
    Loop({ start: uint(0), end: uint(end), type: "uint", condition: "<" }, ({ i }) => visit(i));
  const priority = (slot: Node, round: Node) => {
    const h = slot.add(round.mul(uint(0x9e3779b9))).toVar();
    h.assign(h.bitXor(h.shiftRight(uint(16))).mul(uint(0x7feb352d)));
    h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x846ca68b)));
    return h.bitXor(h.shiftRight(uint(16)));
  };
  const selected = (source: number, slot: Node, round: Node) => {
    const row = rowRead[source].element(slot).toVar();
    const take = row.w.greaterThan(0).and(row.z.lessThanEqual(2)).toVar();
    const rank = priority(slot, round).toVar();
    If(take, () => {
      each(row.z, (edge) => {
        const near = linkRead[source].element(index(slot, edge)).toVar();
        const other = rowRead[source].element(near).toVar();
        If(other.w.greaterThan(0).and(other.z.lessThanEqual(2)), () => {
          const otherRank = priority(near, round).toVar();
          If(
            otherRank.greaterThan(rank).or(otherRank.equal(rank).and(near.greaterThan(slot))),
            () => take.assign(bool(false)),
          );
        });
      });
    });
    return take;
  };
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(count));
    for (let i = 1; i < 4; i++) atomicStore(control.element(i), uint(0));
  })()
    .compute(1)
    .setName("plateSimTreeSolveReset");
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    const degree = uint(0).toVar();
    inputs.neighbours(slot, (neighbour, weight) => {
      If(weight.greaterThan(0), () => {
        If(degree.lessThan(uint(degreeLimit)), () => {
          linkWrite[0].element(index(slot, degree)).assign(neighbour);
          weightWrite[0].element(index(slot, degree)).assign(weight);
          degree.addAssign(uint(1));
        }).Else(() => atomicAdd(control.element(3), uint(1)));
      });
    });
    rowWrite[0].element(slot).assign(vec4(inputs.anchor(slot), inputs.rhs(slot), float(degree), 1));
    result.element(slot.mul(2)).assign(vec4(0));
    result.element(slot.mul(2).add(1)).assign(vec4(-1, -1, 0, 0));
  })()
    .compute(count, [64])
    .setName("plateSimTreeSolveInitialize");
  const prepare = Fn(() => {
    const active = atomicLoad(control.element(0))
      .greaterThan(0)
      .and(atomicLoad(control.element(3)).equal(0));
    indirect.element(0).assign(select(active, uint(Math.ceil(count / 64)), uint(0)));
    If(active, () => {
      atomicStore(control.element(0), uint(0));
      atomicAdd(control.element(1), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimTreeSolvePrepare");
  const contract = [0, 1].map((source) =>
    Fn(() => {
      const slot = uint(instanceIndex);
      const row = rowRead[source].element(slot).toVar();
      const round = atomicLoad(control.element(1)).toVar();
      rowWrite[1 - source].element(slot).assign(vec4(0));
      If(row.w.greaterThan(0), () => {
        const take = selected(source, slot, round).toVar();
        If(take, () => {
          const diagonal = row.x.toVar();
          each(row.z, (edge) => diagonal.addAssign(weightRead[source].element(index(slot, edge))));
          If(diagonal.greaterThan(0), () => {
            const equation = vec4(row.y.div(diagonal), 0, 0, float(round)).toVar();
            const neighbours = vec4(-1, -1, 0, 0).toVar();
            If(row.z.greaterThan(0), () => {
              equation.y.assign(weightRead[source].element(index(slot, uint(0))).div(diagonal));
              neighbours.x.assign(float(linkRead[source].element(index(slot, uint(0)))));
            });
            If(row.z.greaterThan(1), () => {
              equation.z.assign(weightRead[source].element(index(slot, uint(1))).div(diagonal));
              neighbours.y.assign(float(linkRead[source].element(index(slot, uint(1)))));
            });
            result.element(slot.mul(2)).assign(equation);
            result.element(slot.mul(2).add(1)).assign(neighbours);
          }).Else(() => atomicAdd(control.element(3), uint(1)));
        }).Else(() => {
          const anchor = row.x.toVar(),
            rhs = row.y.toVar(),
            degree = uint(0).toVar();
          each(row.z, (edge) => {
            const near = linkRead[source].element(index(slot, edge)).toVar();
            const weight = weightRead[source].element(index(slot, edge)).toVar();
            const keep = bool(true).toVar();
            If(selected(source, near, round), () => {
              const other = rowRead[source].element(near).toVar();
              const diagonal = other.x.toVar();
              const next = uint(count).toVar(),
                nextWeight = float(0).toVar();
              each(other.z, (otherEdge) => {
                const at = index(near, otherEdge);
                const neighbour = linkRead[source].element(at).toVar();
                const neighbourWeight = weightRead[source].element(at).toVar();
                diagonal.addAssign(neighbourWeight);
                If(neighbour.notEqual(slot), () => {
                  next.assign(neighbour);
                  nextWeight.assign(neighbourWeight);
                });
              });
              const factor = weight.div(diagonal).toVar();
              anchor.addAssign(factor.mul(other.x));
              rhs.addAssign(factor.mul(other.y));
              near.assign(next);
              // Both endpoints use the same operation order so a generated
              // edge is bitwise symmetric even in float32 arithmetic.
              weight.assign(min(weight, nextWeight).div(diagonal).mul(max(weight, nextWeight)));
              keep.assign(next.lessThan(uint(count)));
            });
            If(keep, () => {
              linkWrite[1 - source].element(index(slot, degree)).assign(near);
              weightWrite[1 - source].element(index(slot, degree)).assign(weight);
              degree.addAssign(uint(1));
            });
          });
          rowWrite[1 - source].element(slot).assign(vec4(anchor, rhs, float(degree), 1));
          atomicAdd(control.element(0), uint(1));
        });
      });
    })()
      .compute(count, [64])
      .setName(`plateSimTreeSolveContract${source}`),
  );
  const beginBackSubstitution = Fn(() => {
    If(
      atomicLoad(control.element(0))
        .equal(0)
        .and(atomicLoad(control.element(3)).equal(0)),
      () => {
        atomicStore(control.element(2), atomicLoad(control.element(1)));
      },
    );
  })()
    .compute(1)
    .setName("plateSimTreeSolveBeginBack");
  const prepareBack = Fn(() => {
    const active = atomicLoad(control.element(2)).greaterThan(0);
    indirect.element(0).assign(select(active, uint(Math.ceil(count / 64)), uint(0)));
  })()
    .compute(1)
    .setName("plateSimTreeSolvePrepareBack");
  const substitute = Fn(() => {
    const slot = uint(instanceIndex),
      at = slot.mul(2);
    const equation = result.element(at).toVar();
    If(uint(equation.w).equal(atomicLoad(control.element(2))), () => {
      const neighbours = result.element(at.add(1)).toVar();
      const value = equation.x.toVar();
      If(neighbours.x.greaterThanEqual(0), () =>
        value.addAssign(equation.y.mul(result.element(uint(neighbours.x).mul(2).add(1)).z)),
      );
      If(neighbours.y.greaterThanEqual(0), () =>
        value.addAssign(equation.z.mul(result.element(uint(neighbours.y).mul(2).add(1)).z)),
      );
      result.element(at.add(1)).z.assign(value);
    });
  })()
    .compute(count, [64])
    .setName("plateSimTreeSolveSubstitute");
  const finishBack = Fn(() => {
    If(atomicLoad(control.element(2)).greaterThan(0), () =>
      atomicAdd(control.element(2), uint(0xffffffff)),
    );
  })()
    .compute(1)
    .setName("plateSimTreeSolveFinishBack");
  return {
    bytes: count * 192 + 28,
    attribute,
    controlAttribute,
    value: (slot: Node) => result.element(slot.mul(2).add(1)).z,
    initialize(renderer: WebGPURenderer) {
      from = 0;
      renderer.compute(reset as never);
      renderer.compute(initialize as never);
    },
    eliminate(renderer: WebGPURenderer) {
      renderer.compute(prepare as never);
      renderer.compute(contract[from] as never, indirectAttribute);
      from = 1 - from;
    },
    beginBackSubstitution(renderer: WebGPURenderer) {
      renderer.compute(beginBackSubstitution as never);
    },
    substitute(renderer: WebGPURenderer) {
      renderer.compute(prepareBack as never);
      renderer.compute(substitute as never, indirectAttribute);
      renderer.compute(finishBack as never);
    },
    dispose() {
      for (const pass of [
        reset,
        initialize,
        prepare,
        ...contract,
        beginBackSubstitution,
        prepareBack,
        substitute,
        finishBack,
      ])
        pass.dispose();
    },
  };
}
