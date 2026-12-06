import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicStore,
  instanceIndex,
  storage,
  uint,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";

/** A receiver outside the cell array represents an outlet or an inactive slot. */
export const DRAINAGE_OUTLET = 0xffffffff;

/**
 * Accumulate contributing cell counts on a single-receiver drainage forest.
 *
 * Inputs are immutable uint fields: receiver slot and cell weight (one for a
 * real cell, zero for grid padding). The caller must provide an acyclic forest;
 * receivers at outlets lie outside [0, count). Multiplying the result by the
 * physical cell area gives catchment area in km². No elevation or rock changes.
 *
 * If P sends each cell's contribution to its receiver, round k applies
 * (I + P^(2^k)) while doubling the receiver jump. The product after ceil(log2 N)
 * rounds is I + P + ... + P^(2^rounds - 1), which sums every upstream cell once.
 * Integer accumulation is exact for at most 2^32 - 1 contributing cells.
 *
 * The copy and scatter dispatches are separate global synchronization points.
 * They cannot be fused: a receiver's copy would race an upstream atomic add.
 */
export function createDrainageArea(
  receiver: (slot: Node) => Node,
  weight: (slot: Node) => Node,
  count: number,
) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 0x7fffffff)
    throw new Error("Drainage area requires 1..2^31-1 slots");
  const attributes = [0, 1].map(() => new StorageBufferAttribute(new Uint32Array(count * 2), 1));
  const fields = attributes.map((attribute) => storage(attribute, "uint", count * 2).toAtomic());
  const rounds = Math.ceil(Math.log2(count));
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    atomicStore(fields[0].element(slot), receiver(slot));
    atomicStore(fields[0].element(slot.add(count)), weight(slot));
  })()
    .compute(count)
    .setName("plateSimDrainageAreaInitialize");
  const copies = [0, 1].map((from) =>
    Fn(() => {
      const slot = uint(instanceIndex);
      const parent = atomicLoad(fields[from].element(slot)).toVar();
      const jump = uint(DRAINAGE_OUTLET).toVar();
      If(parent.lessThan(uint(count)), () => {
        jump.assign(atomicLoad(fields[from].element(parent)));
      });
      atomicStore(fields[1 - from].element(slot), jump);
      atomicStore(
        fields[1 - from].element(slot.add(count)),
        atomicLoad(fields[from].element(slot.add(count))),
      );
    })()
      .compute(count)
      .setName(`plateSimDrainageAreaCopy${from}`),
  );
  const scatters = [0, 1].map((from) =>
    Fn(() => {
      const slot = uint(instanceIndex);
      const parent = atomicLoad(fields[from].element(slot)).toVar();
      If(parent.lessThan(uint(count)), () => {
        atomicAdd(
          fields[1 - from].element(parent.add(count)),
          atomicLoad(fields[from].element(slot.add(count))),
        );
      });
    })()
      .compute(count)
      .setName(`plateSimDrainageAreaScatter${from}`),
  );
  const output = rounds % 2;
  return {
    /** Two uint fields (receiver jump, contributing cells), ping-ponged. */
    bytes: count * 4 * 2 * 2,
    rounds,
    attribute: attributes[output],
    area: (slot: Node) => atomicLoad(fields[output].element(slot.add(count))),
    run(renderer: WebGPURenderer) {
      renderer.compute(initialize as never);
      for (let round = 0; round < rounds; round++) {
        renderer.compute(copies[round % 2] as never);
        renderer.compute(scatters[round % 2] as never);
      }
    },
    dispose() {
      for (const pass of [initialize, ...copies, ...scatters]) pass.dispose();
    },
  };
}
