import { Fn, If, float, instanceIndex, max, min, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";

export type RiverIncisionInputs = {
  count: number;
  heightKm: (slot: Node) => Node;
  /** Receiver slot; any value >= count is an outlet. Must form an acyclic forest. */
  receiver: (slot: Node) => Node;
  /** Dimensionless K sqrt(A) * channelFraction * dt / channelLength. */
  weight: (slot: Node) => Node;
};

/**
 * Implicit stream-power incision on an acyclic drainage forest, entirely on GPU.
 *
 * For positive elevations U=max(h,0), each node obeys
 * U_new = min(U_old, (U_old + w * U_receiver_new) / (1+w)).
 * The cap prevents a depression from being raised by an incision operation.
 * Each downstream dependency is a capped affine function min(c, a+b*x).
 * Composition stays in that family:
 *   a' = a + b*a_parent, b' = b*b_parent, c' = min(c, a+b*c_parent).
 * Binary receiver jumps evaluate the whole implicit solve in ceil(log2 N)
 * passes, including chains, branches and depressions. No per-cell CPU loop,
 * readback, repeated relaxation, or iteration tolerance determines the result.
 *
 * This system requests surface lowering in km. It does not silently interpret
 * height as material volume: the material exchange system must convert lowering
 * through the actual column/loading law and conserve removed solid and markers.
 * It is not yet wired into live river evolution.
 */
export function createRiverIncision(inputs: RiverIncisionInputs) {
  const { count } = inputs;
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffff)
    throw new Error("River incision requires 1..2^24-1 slots");
  const attributes = [0, 1].map(() => new StorageBufferAttribute(new Float32Array(count * 4), 4));
  const read = attributes.map((attribute) => storage(attribute, "vec4", count).toReadOnly());
  const write = attributes.map((attribute) => storage(attribute, "vec4", count));
  const rounds = Math.ceil(Math.log2(count));
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    const old = max(inputs.heightKm(slot), 0).toVar();
    const receiver = inputs.receiver(slot).toVar();
    const weight = max(inputs.weight(slot), 0).toVar();
    const value = vec4(old, 0, old, -1).toVar();
    If(receiver.lessThan(uint(count)).and(old.greaterThan(0)).and(weight.greaterThan(0)), () => {
      value.assign(vec4(old.div(weight.add(1)), weight.div(weight.add(1)), old, float(receiver)));
    });
    write[0].element(slot).assign(value);
  })()
    .compute(count)
    .setName("plateSimRiverIncisionInitialize");
  const compose = [0, 1].map((from) =>
    Fn(() => {
      const slot = uint(instanceIndex);
      const value = read[from].element(slot).toVar();
      If(value.w.greaterThanEqual(0), () => {
        const parent = read[from].element(uint(value.w)).toVar();
        const next = vec4(
          value.x.add(value.y.mul(parent.x)),
          value.y.mul(parent.y),
          min(value.z, value.x.add(value.y.mul(parent.z))),
          parent.w,
        ).toVar();
        value.assign(next);
      });
      write[1 - from].element(slot).assign(value);
    })()
      .compute(count)
      .setName(`plateSimRiverIncisionCompose${from}`),
  );
  const output = rounds % 2;
  const passes = [initialize, ...Array.from({ length: rounds }, (_, i) => compose[i % 2])];
  return {
    passes,
    bytes: count * 32,
    rounds,
    attribute: attributes[output],
    loweringKm(slot: Node) {
      const value = read[output].element(slot);
      return max(max(inputs.heightKm(slot), 0).sub(min(value.x, value.z)), 0);
    },
    run(renderer: WebGPURenderer) {
      renderer.compute(passes as never);
    },
    dispose() {
      for (const pass of [initialize, ...compose]) pass.dispose();
    },
  };
}
