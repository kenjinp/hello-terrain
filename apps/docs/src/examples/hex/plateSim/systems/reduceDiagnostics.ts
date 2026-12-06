import {
  Fn,
  If,
  localId,
  max,
  storage,
  uint,
  vec4,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import {
  StorageBufferAttribute,
  type ComputeNode,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";

/**
 * Deterministic GPU reduction: sum x/y, maximum z/w. Intended for nonlinear
 * residual norms, inventory balances and violation bounds. The caller supplies
 * nonnegative z/w values; absent entries use vec4(0). Pairwise workgroup sums
 * avoid unordered float atomics. No diagnostic is copied to the host by run().
 */
export function createDiagnosticReduction(count: number, values: (slot: Node) => Node) {
  if (!Number.isSafeInteger(count) || count < 1)
    throw new Error("Diagnostic reduction requires at least one value");
  const passes: { kernel: ComputeNode; groups: number }[] = [];
  const attributes: StorageBufferAttribute[] = [];
  let size = count,
    input = values,
    bytes = 0;
  do {
    const inputSize = size,
      read = input;
    const groups = Math.ceil(size / 256);
    const attribute = new StorageBufferAttribute(new Float32Array(groups * 4), 4);
    attributes.push(attribute);
    bytes += groups * 16;
    const output = storage(attribute, "vec4", groups);
    const combine = (a: Node, b: Node) => vec4(a.xy.add(b.xy), max(a.zw, b.zw));
    const kernel = Fn(() => {
      const lane = uint(localId.x),
        group = uint(workgroupId.x);
      const shared = workgroupArray("vec4", 64);
      const value = vec4(0).toVar();
      // Interleaved loads are contiguous within each wave. Every invocation,
      // including padding, participates in each workgroup barrier.
      for (let item = 0; item < 4; item++) {
        const slot = group
          .mul(256)
          .add(lane)
          .add(item * 64);
        If(slot.lessThan(uint(inputSize)), () => value.assign(combine(value, read(slot))));
      }
      shared.element(lane).assign(value);
      workgroupBarrier();
      for (let stride = 32; stride >= 1; stride /= 2) {
        If(lane.lessThan(uint(stride)), () =>
          shared
            .element(lane)
            .assign(combine(shared.element(lane), shared.element(lane.add(stride)))),
        );
        workgroupBarrier();
      }
      If(lane.equal(uint(0)), () => output.element(group).assign(shared.element(uint(0))));
    })()
      .computeKernel([64, 1, 1])
      .setName(`plateSimDiagnosticReduce${passes.length}`);
    passes.push({ kernel, groups });
    input = (slot) => output.element(slot);
    size = groups;
  } while (size > 1);
  return {
    bytes,
    attribute: attributes[attributes.length - 1],
    value: input(uint(0)),
    run(renderer: WebGPURenderer) {
      for (const { kernel, groups } of passes) renderer.compute(kernel as never, [groups, 1, 1]);
    },
    dispose() {
      for (const { kernel } of passes) kernel.dispose();
    },
  };
}
