import {
  Fn,
  If,
  abs,
  atomicAdd,
  atomicLoad,
  atomicStore,
  float,
  floatBitsToUint,
  instanceIndex,
  max,
  select,
  storage,
  uint,
  uintBitsToFloat,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";

export type TreeFlowResponseInputs = {
  count: number;
  /** Optional uniform GPU gate for an entire requested inner solve. */
  enabled?: Node;
  /** Whole trees may be inactive; their responses are initialized to zero. */
  active?: (slot: Node) => Node;
  /** Active trees with a false restart keep their partial response in bank zero. */
  restart?: (slot: Node) => Node;
  /** Even work budget; unfinished trees can continue in another GPU batch. */
  roundsPerBatch?: number;
  /** Original children in an acyclic forest. Each child is visited once. */
  children: (slot: Node, visit: (child: Node) => void) => void;
  /**
   * Three ROWS of a homogeneous map (A,B,1) -> (A',B',D'). Dividing
   * A'/D', B'/D' gives this subtree's response to its parent's height.
   * known is the sum of already resolved direct-child response pairs.
   */
  matrix: (slot: Node, known: Node) => readonly [Node, Node, Node];
};

/**
 * Evaluate rational subtree response functions using branch raking and binary
 * dependency jumps. A blocked node waits until at most one direct child remains
 * unresolved, then composes through that child's function. Every original node
 * retains its own final response, so no reverse elimination history is needed.
 * Homogeneous maps are rescaled after composition to prevent coefficient growth.
 *
 * This is a fixed-policy numerical component for the implicit river migration,
 * not a physical transport solve. Its consumer must separately establish the
 * nonlinear policy, convergence, nonnegative columns and material conservation.
 *
 * GPU convergence counts unresolved SOURCE nodes. The final copy therefore
 * leaves both ping-pong buffers complete, including after extra zero-work rounds.
 * A fixed host batch length is not accepted as convergence. No CPU readback is
 * used to decide a node's dependency, response or completion.
 */
export function createTreeFlowResponses(inputs: TreeFlowResponseInputs) {
  const { count } = inputs;
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffff)
    throw new Error("Tree flow responses require 1..2^24-1 slots");
  // Three row vectors: row0.w=dependency, row1.w=status (0blocked,1map,2constant).
  // A resolved node stores its response pair in row0.xy.
  const attributes = [0, 1].map(() => new StorageBufferAttribute(new Float32Array(count * 12), 4));
  const read = attributes.map((a) => storage(a, "vec4", count * 3).toReadOnly());
  const write = attributes.map((a) => storage(a, "vec4", count * 3));
  const controlAttribute = new StorageBufferAttribute(new Uint32Array(3), 1);
  const control = storage(controlAttribute, "uint", 3).toAtomic();
  // Consumers run after the writer dispatch. Ordinary loads avoid sending every
  // terrain invocation through one contended atomic address.
  const completedControl = storage(controlAttribute, "uint", 3).toReadOnly();
  const indirectAttribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
  const indirect = storage(indirectAttribute, "uint", 3);
  let from = 0;
  const reset = Fn(() => {
    atomicStore(
      control.element(0),
      inputs.enabled ? select(inputs.enabled, uint(count), uint(0)) : uint(count),
    );
    atomicStore(control.element(1), uint(0));
    atomicStore(control.element(2), uint(0));
  })()
    .compute(1)
    .setName("plateSimTreeResponsesReset");
  const initialize = Fn(() => {
    const slot = uint(instanceIndex),
      at = slot.mul(3);
    const resetRows = () => {
      for (let row = 0; row < 3; row++) write[0].element(at.add(row)).assign(vec4(0));
    };
    const initializeTree = () => {
      if (inputs.active) {
        If(inputs.active(slot), () => {
          if (inputs.restart) If(inputs.restart(slot), resetRows);
          else resetRows();
        }).Else(() => {
          resetRows();
          write[0].element(at.add(1)).w.assign(2);
        });
      } else resetRows();
    };
    if (inputs.enabled) If(inputs.enabled, initializeTree);
    else initializeTree();
  })()
    .compute(count, [64])
    .setName("plateSimTreeResponsesInitialize");
  const prepare = Fn(() => {
    const active = atomicLoad(control.element(0))
      .greaterThan(0)
      .and(atomicLoad(control.element(2)).equal(0));
    indirect.element(0).assign(select(active, uint(Math.ceil(count / 64)), uint(0)));
    If(active, () => {
      atomicStore(control.element(0), uint(0));
      atomicAdd(control.element(1), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimTreeResponsesPrepare");
  const relax = [0, 1].map((source) =>
    Fn(() => {
      const slot = uint(instanceIndex),
        at = slot.mul(3);
      const r0 = read[source].element(at).toVar(),
        r1 = read[source].element(at.add(1)).toVar(),
        r2 = read[source].element(at.add(2)).toVar();
      const setConstant = (a: Node, b: Node, denominator: Node) => {
        If(abs(denominator).greaterThan(1e-30), () => {
          // Cache both ratios before changing either source row.
          const value = vec2(a, b).div(denominator).toVar();
          r0.assign(vec4(value, 0, -1));
          r1.assign(vec4(0, 0, 0, 2));
          r2.assign(vec4(0));
        }).Else(() => atomicAdd(control.element(2), uint(1)));
      };
      const setMatrix = (rows: readonly [Node, Node, Node], dependency: Node) => {
        const a = rows[0].toVar(),
          b = rows[1].toVar(),
          c = rows[2].toVar();
        const largest = max(
          abs(a.x),
          abs(a.y),
          abs(a.z),
          abs(b.x),
          abs(b.y),
          abs(b.z),
          abs(c.x),
          abs(c.y),
          abs(c.z),
        ).toVar();
        // Removing the mantissa gives an exact power-of-two rescaling. An
        // arbitrary divisor would add rounding at every composition level.
        const scale = uintBitsToFloat(
          max(floatBitsToUint(largest).bitAnd(uint(0x7f800000)), uint(0x00800000)),
        ).toVar();
        If(largest.greaterThan(0), () => {
          r0.assign(vec4(a.div(scale), float(dependency)));
          r1.assign(vec4(b.div(scale), 1));
          r2.assign(vec4(c.div(scale), 0));
        }).Else(() => atomicAdd(control.element(2), uint(1)));
      };
      If(r1.w.lessThan(1.5), () => {
        atomicAdd(control.element(0), uint(1));
        If(r1.w.lessThan(0.5), () => {
          const known = vec2(0).toVar(),
            unresolved = uint(0).toVar(),
            dependency = uint(0).toVar();
          inputs.children(slot, (child) => {
            const childAt = child.mul(3);
            If(read[source].element(childAt.add(1)).w.greaterThan(1.5), () =>
              known.addAssign(read[source].element(childAt).xy),
            ).Else(() => {
              unresolved.addAssign(uint(1));
              dependency.assign(child);
            });
          });
          If(unresolved.lessThanEqual(uint(1)), () => {
            const rows = inputs.matrix(slot, known);
            If(unresolved.equal(uint(0)), () => setConstant(rows[0].z, rows[1].z, rows[2].z)).Else(
              () => setMatrix(rows, dependency),
            );
          });
        }).Else(() => {
          const dependency = uint(r0.w).mul(3);
          const d0 = read[source].element(dependency).toVar(),
            d1 = read[source].element(dependency.add(1)).toVar(),
            d2 = read[source].element(dependency.add(2)).toVar();
          If(d1.w.greaterThan(1.5), () => {
            const value = vec3(d0.xy, 1).toVar();
            const a = r0.xyz.dot(value).toVar(),
              b = r1.xyz.dot(value).toVar(),
              denominator = r2.xyz.dot(value).toVar();
            setConstant(a, b, denominator);
          }).ElseIf(d1.w.greaterThan(0.5), () => {
            const a = d0.xyz.mul(r0.x).add(d1.xyz.mul(r0.y)).add(d2.xyz.mul(r0.z)).toVar();
            const b = d0.xyz.mul(r1.x).add(d1.xyz.mul(r1.y)).add(d2.xyz.mul(r1.z)).toVar();
            const c = d0.xyz.mul(r2.x).add(d1.xyz.mul(r2.y)).add(d2.xyz.mul(r2.z)).toVar();
            setMatrix([a, b, c], uint(d0.w));
          });
        });
      });
      write[1 - source].element(at).assign(r0);
      write[1 - source].element(at.add(1)).assign(r1);
      write[1 - source].element(at.add(2)).assign(r2);
    })()
      .compute(count, [64])
      .setName(`plateSimTreeResponsesRelax${source}`),
  );
  // three's WebGPU backend reads a per-node indirect dispatch override. The
  // installed @types/three omits that runtime property. Keeping it on the node
  // lets one command pass contain the control/indirect-dispatch sequence.
  for (const kernel of relax)
    (kernel as typeof kernel & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
      indirectAttribute;
  const stepPasses = relax.map((kernel) => [prepare, kernel]);
  const batchRounds = inputs.roundsPerBatch ?? 64;
  if (!Number.isSafeInteger(batchRounds) || batchRounds < 2 || batchRounds % 2 !== 0)
    throw new Error("Tree response batches require a positive even round count");
  const solvePasses = [
    reset,
    initialize,
    ...Array.from({ length: batchRounds }, (_, i) => stepPasses[i % 2]).flat(),
  ];
  return {
    solvePasses,
    solve(renderer: WebGPURenderer) {
      from = 0;
      renderer.compute(solvePasses as never);
    },
    bytes: count * 96 + 24,
    attribute: attributes[0],
    controlAttribute,
    response: (slot: Node) => read[0].element(slot.mul(3)).xy,
    resolved: (slot: Node) => read[0].element(slot.mul(3).add(1)).w.greaterThan(1.5),
    failed: completedControl.element(2).greaterThan(0),
    ready: completedControl.element(0).equal(0).and(completedControl.element(2).equal(0)),
    initialize(renderer: WebGPURenderer) {
      from = 0;
      renderer.compute(reset as never);
      renderer.compute(initialize as never);
    },
    step(renderer: WebGPURenderer) {
      renderer.compute(stepPasses[from] as never);
      from = 1 - from;
    },
    dispose() {
      for (const pass of [reset, initialize, prepare, ...relax]) pass.dispose();
    },
  };
}
