import { Fn, select, storage, uint } from "three/tsl";
import { IndirectStorageBufferAttribute, type ComputeNode, type Node } from "three/webgpu";

/** GPU dispatch gating for owned kernels, including workgroup barriers and
 * multidimensional dispatches. Unlike computeGate, this does not wrap a shader
 * body in a potentially nonuniform branch or change its invocation indexing.
 * Each target gets 12 bytes and one preceding scalar gate. An inactive gate
 * dispatches zero workgroups. The host always submits the same ordered list.
 *
 * Existing indirect dimensions are copied immediately before their target,
 * after any earlier producer in the group. Kernels can appear in several
 * groups owned by this gate. Do not give the same kernel to another gate.
 * Source dispatch dimensions must already be valid for the target device. */
export function createComputeDispatchGate() {
  type RuntimeDispatch = {
    count: number | null;
    dispatchSize: number | number[] | IndirectStorageBufferAttribute | null;
    workgroupSize: number[];
  };
  const records = new Map<
      ComputeNode,
      { output: Node; dimensions: Node[]; original: RuntimeDispatch["dispatchSize"] }
    >(),
    gates: ComputeNode[] = [];
  const record = (pass: ComputeNode) => {
    const existing = records.get(pass);
    if (existing) return existing;
    const runtime = pass as unknown as RuntimeDispatch;
    const original = runtime.dispatchSize,
      source = original || runtime.count;
    let dimensions: Node[];
    if (source instanceof IndirectStorageBufferAttribute) {
      const input = storage(source, "uint", 3).toReadOnly();
      dimensions = [0, 1, 2].map((k) => input.element(k));
    } else {
      let shape: number[];
      if (typeof source === "number") {
        if (!Number.isSafeInteger(source) || source < 0)
          throw new Error("Compute dispatch gate requires a fixed nonnegative invocation count");
        const size = runtime.workgroupSize.reduce((product, n) => product * n, 1),
          count = Math.ceil(source / size);
        // Use WebGPU's guaranteed minimum dimension limit; instanceIndex uses
        // the actual dispatch dimensions when flattening a two-dimensional grid.
        shape = count > 65535 ? [65535, Math.ceil(count / 65535), 1] : [count, 1, 1];
      } else if (Array.isArray(source)) shape = [source[0], source[1] || 1, source[2] || 1];
      else throw new Error("Compute dispatch gate needs known invocation or workgroup dimensions");
      if (shape.some((n) => !Number.isInteger(n) || n < 0 || n > 65535))
        throw new Error("Compute dispatch gate dimensions exceed the supported range");
      dimensions = shape.map((n) => uint(n));
    }
    const attribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1),
      output = storage(attribute, "uint", 3);
    runtime.dispatchSize = attribute;
    const value = { output: output as Node, dimensions, original };
    records.set(pass, value);
    return value;
  };
  return {
    group(condition: Node, passes: ComputeNode[], name: string) {
      return passes.flatMap((pass, index) => {
        const { output, dimensions } = record(pass);
        const gate = Fn(() => {
          output.element(uint(0)).assign(select(condition, dimensions[0], uint(0)));
          output.element(uint(1)).assign(dimensions[1]);
          output.element(uint(2)).assign(dimensions[2]);
        })()
          .compute(1)
          .setName(`${name}${index}`);
        gates.push(gate);
        return [gate, pass];
      });
    },
    get bytes() {
      return records.size * 12;
    },
    dispose() {
      for (const gate of gates) gate.dispose();
      for (const [pass, value] of records)
        (pass as unknown as RuntimeDispatch).dispatchSize = value.original;
      gates.length = 0;
      records.clear();
    },
  };
}
