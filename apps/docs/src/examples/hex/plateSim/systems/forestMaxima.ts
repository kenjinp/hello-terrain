import {
  Fn,
  atomicAdd,
  atomicMax,
  atomicStore,
  float,
  floor,
  floatBitsToUint,
  instanceIndex,
  max,
  select,
  storage,
  uint,
  uintBitsToFloat,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";

/**
 * Label an acyclic forest by outlet, then reduce four nonnegative maxima per
 * tree. Outlets use a parent outside [0,count). Parent jumps are performed once
 * per initialization; maxima can then be evaluated repeatedly on that forest.
 * Positive float32 bit patterns have unsigned integer order, so atomic maxima
 * are deterministic and require neither float atomics nor a CPU reduction.
 */
export function createForestMaxima(
  count: number,
  parent: (slot: Node) => Node,
  values: (slot: Node) => Node,
  sumSquares?: (slot: Node) => Node,
) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffff)
    throw new Error("Forest maxima require 1..2^24-1 slots");
  const labels = [0, 1].map(() => {
    const attribute = new StorageBufferAttribute(new Uint32Array(count), 1);
    return { attribute, node: storage(attribute, "uint", count) };
  });
  const attribute = new StorageBufferAttribute(new Uint32Array(count * 4), 1);
  const maxima = storage(attribute, "uint", count * 4).toAtomic();
  const completedMaxima = storage(attribute, "uint", count * 4).toReadOnly();
  // A deterministic unsigned 64-bit fixed-point sum, normalized by each
  // tree's maximum component. Two words and carry avoid float atomic ordering.
  // Each supplied vec2 has components bounded by the first maximum component.
  // The scale leaves one overflow bit for the two squared components per node.
  const sumAttribute = sumSquares
    ? new StorageBufferAttribute(new Uint32Array(count * 2), 1)
    : undefined;
  const sums = sumAttribute ? storage(sumAttribute, "uint", count * 2).toAtomic() : undefined;
  const completedSums = sumAttribute
    ? storage(sumAttribute, "uint", count * 2).toReadOnly()
    : undefined;
  const fractionBits = Math.min(46, 62 - Math.ceil(Math.log2(count)));
  const scale = 2 ** fractionBits;
  const rounds = Math.ceil(Math.log2(count));
  const roots = labels[rounds % 2].node;
  const initialize = Fn(() => {
    const slot = uint(instanceIndex),
      receiver = parent(slot).toVar();
    labels[0].node.element(slot).assign(select(receiver.lessThan(uint(count)), receiver, slot));
  })()
    .compute(count)
    .setName("plateSimForestMaximaInitialize");
  const jump = [0, 1].map((from) =>
    Fn(() => {
      const slot = uint(instanceIndex);
      labels[1 - from].node
        .element(slot)
        .assign(labels[from].node.element(labels[from].node.element(slot)));
    })()
      .compute(count)
      .setName(`plateSimForestMaximaJump${from}`),
  );
  const clear = Fn(() => {
    const at = uint(instanceIndex).mul(4);
    for (let component = 0; component < 4; component++)
      atomicStore(maxima.element(at.add(component)), uint(0));
    if (sums) {
      const sumAt = uint(instanceIndex).mul(2);
      atomicStore(sums.element(sumAt), uint(0));
      atomicStore(sums.element(sumAt.add(1)), uint(0));
    }
  })()
    .compute(count)
    .setName("plateSimForestMaximaClear");
  const reduce = Fn(() => {
    const slot = uint(instanceIndex),
      at = roots.element(slot).mul(4);
    const value = max(values(slot), vec4(0)).toVar();
    for (let component = 0; component < 4; component++)
      atomicMax(maxima.element(at.add(component)), floatBitsToUint(value.element(uint(component))));
  })()
    .compute(count)
    .setName("plateSimForestMaximaReduce");
  const reduceSquares =
    sums && sumSquares
      ? Fn(() => {
          const slot = uint(instanceIndex),
            root = roots.element(slot).toVar();
          const maximum = uintBitsToFloat(completedMaxima.element(root.mul(4))).toVar();
          const normalized = sumSquares(slot).div(max(maximum, 1e-30)).toVar();
          const scaled = normalized.dot(normalized).mul(scale).toVar();
          const high = floor(scaled.div(4294967296)).toVar();
          const low = uint(scaled.sub(high.mul(4294967296))).toVar();
          const oldLow = atomicAdd(sums.element(root.mul(2)), low).toVar();
          const carry = select(oldLow.greaterThan(uint(0xffffffff).sub(low)), uint(1), uint(0));
          atomicAdd(sums.element(root.mul(2).add(1)), uint(high).add(carry));
        })()
          .compute(count)
          .setName("plateSimForestMaximaSquaredNorm")
      : undefined;
  const initializationPasses = [
    initialize,
    ...Array.from({ length: rounds }, (_, i) => jump[i % 2]),
  ];
  const passes = reduceSquares ? [clear, reduce, reduceSquares] : [clear, reduce];
  return {
    initializationPasses,
    passes,
    maximumPasses: [clear, reduce],
    maximum: (slot: Node, component: number) =>
      uintBitsToFloat(completedMaxima.element(roots.element(slot).mul(4).add(component))),
    bytes: count * (sums ? 32 : 24),
    attribute,
    rootAttribute: labels[rounds % 2].attribute,
    root: (slot: Node) => roots.element(slot),
    value: (slot: Node) => {
      const at = roots.element(slot).mul(4);
      const component = (index: number) => uintBitsToFloat(completedMaxima.element(at.add(index)));
      let first: Node = component(0);
      if (completedSums) {
        const sumAt = roots.element(slot).mul(2);
        const total = float(completedSums.element(sumAt.add(1)))
          .mul(4294967296)
          .add(float(completedSums.element(sumAt)))
          .div(scale);
        first = total.mul(first).mul(first);
      }
      return vec4(first, component(1), component(2), component(3));
    },
    initialize(renderer: WebGPURenderer) {
      renderer.compute(initializationPasses as never);
    },
    run(renderer: WebGPURenderer) {
      renderer.compute(passes as never);
    },
    dispose() {
      for (const pass of [initialize, ...jump, clear, reduce, reduceSquares]) pass?.dispose();
    },
  };
}
