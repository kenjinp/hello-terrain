import { Fn, If, Loop, instanceIndex, select, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type ComputeNode, type Node } from "three/webgpu";

/**
 * Gate ordered groups of owned kernels with one GPU-written flag. The host
 * submits the same command list. A scalar dispatch sets the flag before each
 * group; ordinary reads skip the kernel body when inactive. Sharing the flag
 * allows the same kernel in initialization and iteration without duplicating
 * its shader. Existing internal indirect gates remain intact.
 */
export function createComputeGate() {
  const attribute = new StorageBufferAttribute(new Uint32Array(1), 1);
  const write = storage(attribute, "uint", 1),
    read = storage(attribute, "uint", 1).toReadOnly();
  const wrapped = new Set<ComputeNode>(),
    gates: ComputeNode[] = [];
  return {
    bytes: 4,
    group(condition: Node, passes: ComputeNode[], name: string) {
      for (const pass of passes) {
        if (wrapped.has(pass)) continue;
        const body = pass.computeNode;
        const count = pass.count;
        const workers = 16384;
        // These owned kernels have independent invocations and no workgroup
        // barriers. A bounded launch keeps inactive groups cheap at high levels;
        // active invocations visit every original slot at a coalesced stride.
        const strided = typeof count === "number" && count > workers;
        if (strided) pass.count = workers;
        pass.computeNode = Fn(() => {
          If(read.element(uint(0)).greaterThan(uint(0)), () => {
            if (!strided) return body;
            const lane = uint(instanceIndex).toVar();
            Loop({ start: lane, end: count, type: "uint", update: workers }, ({ i }) => {
              instanceIndex.assign(i);
              return body;
            });
          });
        })();
        wrapped.add(pass);
      }
      const gate = Fn(() => {
        write.element(0).assign(select(condition, uint(1), uint(0)));
      })()
        .compute(1)
        .setName(name);
      gates.push(gate);
      return [gate, ...passes];
    },
    dispose() {
      for (const gate of gates) gate.dispose();
    },
  };
}
