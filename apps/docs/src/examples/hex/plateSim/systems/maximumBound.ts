import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  float,
  floatBitsToUint,
  localId,
  max,
  select,
  storage,
  uint,
  uintBitsToFloat,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import { IndirectStorageBufferAttribute, StorageBufferAttribute, type Node } from "three/webgpu";

/** Nonnegative finite maximum, with invalid-input flag. Workgroup trees reduce
 * global atomic contention; positive float bit order preserves the exact max.
 * Inactive calls dispatch no reduction work and retain the previous result. */
export function createMaximumBound(
  count: number,
  enabled: Node,
  value: (slot: Node) => Node,
  name: string,
) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Invalid maximum reduction size");
  const attribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    output = storage(attribute, "uint", 2).toAtomic(),
    read = storage(attribute, "uint", 2);
  const reset = Fn(() => {
    atomicStore(output.element(0), uint(0));
    atomicStore(output.element(1), uint(0));
  })()
    .compute(1)
    .setName(name + "Reset");
  const sample = Fn(() => {
    const lane = uint(localId.x),
      group = uint(workgroupId.x),
      local = float(0).toVar(),
      shared = workgroupArray("float", 64);
    for (let item = 0; item < 4; item++) {
      const slot = group
        .mul(256)
        .add(lane)
        .add(item * 64);
      If(slot.lessThan(count), () => {
        const v = value(slot).toVar();
        If(v.greaterThanEqual(0).and(v.lessThan(3.4028234e38)), () => {
          local.assign(max(local, v));
        }).Else(() => {
          atomicMax(output.element(1), uint(1));
        });
      });
    }
    shared.element(lane).assign(local);
    workgroupBarrier();
    for (let stride = 32; stride >= 1; stride /= 2) {
      If(lane.lessThan(stride), () =>
        shared.element(lane).assign(max(shared.element(lane), shared.element(lane.add(stride)))),
      );
      workgroupBarrier();
    }
    If(lane.equal(0), () => {
      const value = shared.element(uint(0)).toVar();
      // A negative zero must not win the unsigned global maximum over a
      // positive value contributed by a different workgroup.
      atomicMax(output.element(0), floatBitsToUint(select(value.equal(0), float(0), value)));
    });
  })()
    .compute(Math.ceil(count / 256) * 64, [64])
    .setName(name + "Sample");
  const dispatch = [reset, sample].map((pass) => {
    const a = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
    (pass as typeof pass & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize = a;
    return storage(a, "uint", 3);
  });
  const gate = Fn(() => {
    dispatch[0].element(0).assign(select(enabled, uint(1), uint(0)));
    dispatch[1].element(0).assign(select(enabled, uint(Math.ceil(count / 256)), uint(0)));
  })()
    .compute(1)
    .setName(name + "Gate");
  return {
    attribute,
    passes: [gate, reset, sample],
    maximum: uintBitsToFloat(read.element(0)),
    failed: read.element(1).notEqual(0),
    bytes: 32,
    dispose() {
      for (const pass of [gate, reset, sample]) pass.dispose();
    },
  };
}
