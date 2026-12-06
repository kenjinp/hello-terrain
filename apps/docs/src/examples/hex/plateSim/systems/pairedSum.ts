import {
  Fn,
  If,
  localId,
  storage,
  uint,
  vec2,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { addFloatPair } from "../behaviours/pairedFloat";

/** Deterministic hierarchical sum of normalized float pairs. Every stage has
 * independent workgroups and a fixed binary tree; there are no float atomics
 * or CPU-selected levels. Invalid/overflowing arithmetic propagates to the
 * result and finite becomes false. Inputs stay frozen through all passes.
 * Keep these barrier kernels out of ordinary conditional compute wrappers;
 * an owner can use computeDispatchGate to skip an entire reduction on GPU. */
export function createPairedSum(count: number, value: (slot: Node) => Node, name: string) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 65535 * 256)
    throw new Error("Invalid paired sum size");
  const levels: { count: number; groups: number; offset: number }[] = [];
  let remaining = count,
    total = 0;
  do {
    const groups = Math.ceil(remaining / 256);
    levels.push({ count: remaining, groups, offset: total });
    total += groups;
    remaining = groups;
  } while (remaining > 1);
  const attribute = new StorageBufferAttribute(new Float32Array(total * 2), 2),
    field = storage(attribute, "vec2", total);
  const passes = levels.map((level, index) =>
    Fn(() => {
      const lane = uint(localId.x),
        group = uint(workgroupId.x),
        local = vec2(0).toVar(),
        shared = workgroupArray("vec2", 64);
      for (let item = 0; item < 4; item++) {
        const at = group
          .mul(256)
          .add(lane)
          .add(item * 64);
        If(at.lessThan(level.count), () => {
          const term = index === 0 ? value(at) : field.element(at.add(levels[index - 1].offset));
          local.assign(addFloatPair(local, term));
        });
      }
      shared.element(lane).assign(local);
      workgroupBarrier();
      for (let stride = 32; stride >= 1; stride /= 2) {
        If(lane.lessThan(stride), () => {
          shared
            .element(lane)
            .assign(addFloatPair(shared.element(lane), shared.element(lane.add(stride))));
        });
        workgroupBarrier();
      }
      If(lane.equal(0), () => {
        field.element(group.add(level.offset)).assign(shared.element(uint(0)));
      });
    })()
      .compute(level.groups * 64, [64])
      .setName(name + index),
  );
  const read = storage(attribute, "vec2", total).toReadOnly(),
    sum = read.element(total - 1);
  return {
    passes,
    attribute,
    bytes: attribute.array.byteLength,
    sum,
    finite: sum.abs().lessThan(3.4028234e38).all(),
    dispose() {
      for (const pass of passes) pass.dispose();
    },
  };
}
