import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicStore,
  clamp,
  float,
  floatBitsToUint,
  uintBitsToFloat,
  instanceIndex,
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

export type TreeCarryInputs = {
  count: number;
  /** Optional GPU stage gate; inactive iterations preserve convergence state. */
  enabled?: Node;
  /** Four nonnegative conserved amounts initially present at this node. */
  load: (slot: Node) => Node;
  /** Fraction carried downstream, bounded to [0,1]. Outlets must supply zero. */
  fraction: (slot: Node) => Node;
  children: (slot: Node, visit: (child: Node) => void) => void;
};

/**
 * Conservative mixing on an acyclic forest. All four amounts share one carried
 * fraction: flow_i = f_i * (load_i + sum(child flows)), with the complement
 * retained locally. This includes bulk sediment and passive solid markers.
 * Nonnegative multiplication/addition avoids subtracting a slightly overdrawn
 * Newton request from available stock. No global inventory repair is applied.
 *
 * Raking resolved branches and composing affine dependencies evaluates long
 * paths in parallel. Inputs stay immutable throughout the solve. `retained`
 * may be consumed only after `ready`; a fixed batch length is not convergence.
 * Float32 recurrence/inventory error must be measured by the material consumer.
 */
export function createTreeCarry(inputs: TreeCarryInputs) {
  const { count } = inputs;
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffff)
    throw new Error("Tree carry requires 1..2^24-1 slots");
  const attributes = [0, 1].map(() => new StorageBufferAttribute(new Float32Array(count * 8), 4));
  const read = attributes.map((a) => storage(a, "vec4", count * 2).toReadOnly());
  const write = attributes.map((a) => storage(a, "vec4", count * 2));
  const controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1);
  const control = storage(controlAttribute, "uint", 2).toAtomic();
  // Consumers run after the writer dispatch. Ordinary loads avoid sending every
  // terrain invocation through one contended atomic address.
  const completedControl = storage(controlAttribute, "uint", 2).toReadOnly();
  const indirectAttribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
  const indirect = storage(indirectAttribute, "uint", 3);
  const fraction = (slot: Node) => clamp(inputs.fraction(slot), 0, 1);
  // Multiplying many near-one fractions amplifies a one-word product's
  // rounding. Split the significands so the affine coefficient retains its
  // product error; no fused-multiply-add accuracy assumption is needed.
  const productPair = (a: Node, aLow: Node, b: Node, bLow: Node) => {
    const highA = uintBitsToFloat(floatBitsToUint(a).bitAnd(uint(0xfffff000))).toVar();
    const highB = uintBitsToFloat(floatBitsToUint(b).bitAnd(uint(0xfffff000))).toVar();
    const lowA = a.sub(highA).toVar(),
      lowB = b.sub(highB).toVar();
    const product = a.mul(b).toVar();
    const error = highA
      .mul(highB)
      .sub(product)
      .add(highA.mul(lowB))
      .add(lowA.mul(highB))
      .add(lowA.mul(lowB))
      .add(a.mul(bLow))
      .add(aLow.mul(b))
      .add(aLow.mul(bLow))
      .toVar();
    const high = product.add(error).toVar();
    return { high, low: error.sub(high.sub(product)) };
  };
  let from = 0;
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(count));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimTreeCarryReset");
  const initialize = Fn(() => {
    const slot = uint(instanceIndex),
      at = slot.mul(2);
    write[0].element(at).assign(vec4(0));
    // row1: affine coefficient, dependency, status (0blocked,1function,2constant).
    write[0]
      .element(at.add(1))
      .assign(vec4(0, -1, select(fraction(slot).equal(0), float(2), float(0)), 0));
  })()
    .compute(count, [64])
    .setName("plateSimTreeCarryInitialize");
  const prepare = Fn(() => {
    const pending = atomicLoad(control.element(0)).greaterThan(0);
    const active = inputs.enabled ? pending.and(inputs.enabled) : pending;
    indirect.element(0).assign(select(active, uint(Math.ceil(count / 64)), uint(0)));
    If(active, () => {
      atomicStore(control.element(0), uint(0));
      atomicAdd(control.element(1), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimTreeCarryPrepare");
  const relax = [0, 1].map((source) =>
    Fn(() => {
      const slot = uint(instanceIndex),
        at = slot.mul(2);
      const amount = read[source].element(at).toVar(),
        relation = read[source].element(at.add(1)).toVar();
      If(relation.z.lessThan(1.5), () => {
        atomicAdd(control.element(0), uint(1));
        If(relation.z.lessThan(0.5), () => {
          const known = inputs.load(slot).toVar(),
            unresolved = uint(0).toVar(),
            dependency = uint(0).toVar();
          inputs.children(slot, (child) => {
            const childAt = child.mul(2);
            If(read[source].element(childAt.add(1)).z.greaterThan(1.5), () =>
              known.addAssign(read[source].element(childAt)),
            ).Else(() => {
              unresolved.addAssign(uint(1));
              dependency.assign(child);
            });
          });
          If(unresolved.lessThanEqual(uint(1)), () => {
            const f = fraction(slot).toVar();
            amount.assign(known.mul(f));
            relation.assign(
              vec4(f, float(dependency), select(unresolved.equal(uint(0)), float(2), float(1)), 0),
            );
          });
        }).Else(() => {
          const childAt = uint(relation.y).mul(2);
          const childRelation = read[source].element(childAt.add(1)).toVar();
          If(childRelation.z.greaterThan(0.5), () => {
            const product = productPair(relation.x, relation.w, childRelation.x, childRelation.w);
            const childAmount = read[source].element(childAt).toVar();
            amount.addAssign(childAmount.mul(relation.x).add(childAmount.mul(relation.w)));
            relation.assign(vec4(product.high, childRelation.y, childRelation.z, product.low));
          });
        });
      });
      write[1 - source].element(at).assign(amount);
      write[1 - source].element(at.add(1)).assign(relation);
    })()
      .compute(count, [64])
      .setName(`plateSimTreeCarryRelax${source}`),
  );
  const flow = (slot: Node) => read[0].element(slot.mul(2));
  // three's WebGPU backend reads a per-node indirect dispatch override. The
  // installed @types/three omits that runtime property. Keeping it on the node
  // lets one command pass contain the control/indirect-dispatch sequence.
  for (const kernel of relax)
    (kernel as typeof kernel & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
      indirectAttribute;
  const stepPasses = relax.map((kernel) => [prepare, kernel]);
  const solvePasses = [
    reset,
    initialize,
    ...Array.from({ length: 64 }, (_, i) => stepPasses[i % 2]).flat(),
  ];
  return {
    initializationPasses: [reset, initialize],
    iterationPasses: stepPasses.flat(),
    iterations: completedControl.element(1),
    solvePasses,
    solve(renderer: WebGPURenderer) {
      from = 0;
      renderer.compute(solvePasses as never);
    },
    bytes: count * 64 + 20,
    attribute: attributes[0],
    controlAttribute,
    ready: completedControl.element(0).equal(0),
    flow,
    retained(slot: Node) {
      const available = inputs.load(slot).toVar();
      inputs.children(slot, (child) => available.addAssign(flow(child)));
      return available.mul(float(1).sub(fraction(slot)));
    },
    initialize(renderer: WebGPURenderer) {
      from = 0;
      renderer.compute([reset, initialize] as never);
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
