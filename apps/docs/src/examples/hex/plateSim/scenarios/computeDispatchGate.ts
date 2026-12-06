import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicStore,
  instanceIndex,
  localId,
  storage,
  uint,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type WebGPURenderer,
} from "three/webgpu";
import { createComputeDispatchGate } from "../systems/computeDispatchGate";

/** Barriers, partial direct workgroups, reused kernels and an indirect source
 * produced inside the gated group. These cases specifically cannot be gated
 * by putting the kernel body inside a storage-dependent conditional branch. */
export async function checkComputeDispatchGate(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const count = 16385,
    flags = new Uint32Array([0, 2]),
    flagAttribute = new StorageBufferAttribute(flags, 1),
    input = storage(flagAttribute, "uint", 2).toReadOnly();
  const outputAttribute = new StorageBufferAttribute(new Uint32Array(count + 7), 1),
    output = storage(outputAttribute, "uint", count + 7).toAtomic();
  const sourceAttribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1),
    source = storage(sourceAttribute, "uint", 3);
  const direct = Fn(() => {
    atomicAdd(output.element(uint(instanceIndex)), uint(1));
  })()
    .compute(count)
    .setName("plateSimDispatchGateDirect");
  const barrier = Fn(() => {
    const lane = uint(localId.x),
      sum = workgroupArray("uint", 1);
    (sum as typeof sum & { isAtomic: boolean }).isAtomic = true;
    If(lane.equal(0), () => {
      atomicStore(sum.element(uint(0)), uint(0));
    });
    workgroupBarrier();
    atomicAdd(sum.element(uint(0)), lane.add(1));
    workgroupBarrier();
    If(lane.equal(0), () => {
      const slot = uint(workgroupId.y).mul(3).add(uint(workgroupId.x)).add(count);
      atomicAdd(output.element(slot), atomicLoad(sum.element(uint(0))));
    });
  })()
    .computeKernel([8, 1, 1])
    .setName("plateSimDispatchGateBarrier");
  (barrier as typeof barrier & { dispatchSize: number[] }).dispatchSize = [3, 2, 1];
  const produce = Fn(() => {
    source.element(0).assign(input.element(1));
    source.element(1).assign(1);
    source.element(2).assign(1);
  })()
    .compute(1)
    .setName("plateSimDispatchGateProduce");
  const consume = Fn(() => {
    atomicAdd(output.element(count + 6), uint(1));
  })()
    .computeKernel([64, 1, 1])
    .setName("plateSimDispatchGateConsume");
  (consume as typeof consume & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
    sourceAttribute;
  const gate = createComputeDispatchGate();
  const passes = gate.group(
      input.element(0).greaterThan(0),
      [direct, barrier, produce, consume],
      "plateSimDispatchGateMain",
    ),
    reused = gate.group(
      input.element(0).equal(2),
      [direct, barrier, produce, consume],
      "plateSimDispatchGateReuse",
    );
  const execute = (which = passes) => {
    flagAttribute.needsUpdate = true;
    renderer.compute(which as never);
  };
  const read = async () => new Uint32Array(await renderer.getArrayBufferAsync(outputAttribute));
  const cases: {
    name: string;
    directCount: number;
    lastDirect: number;
    groupSums: number[];
    dynamicCount: number;
    pass: boolean;
  }[] = [];
  const check = async (
    name: string,
    directCount: number,
    groupSum: number,
    dynamicCount: number,
  ) => {
    const data = await read();
    cases.push({
      name,
      directCount: data[0],
      lastDirect: data[count - 1],
      groupSums: Array.from(data.slice(count, count + 6)),
      dynamicCount: data[count + 6],
      pass:
        data.slice(0, count).every((v) => v === directCount) &&
        data.slice(count, count + 6).every((v) => v === groupSum) &&
        data[count + 6] === dynamicCount,
    });
  };
  try {
    execute();
    await check("inactive direct, barrier and indirect kernels do no work", 0, 0, 0);
    flags[0] = 1;
    execute();
    await check("active partial direct workgroup and 2D barrier sum", 1, 36, 128);
    flags[1] = 3;
    execute();
    await check("indirect consumer sees producer in the same group", 2, 72, 320);
    flags[0] = 0;
    execute();
    await check("inactive group does not replay previous nonzero indirect size", 2, 72, 320);
    flags[0] = 1;
    execute(reused);
    await check("same owned kernels can use a second inactive condition", 2, 72, 320);
    flags[0] = 2;
    flags[1] = 1;
    execute(reused);
    await check("second condition retains original direct and indirect dimensions", 3, 108, 384);
    flags[1] = 0;
    execute();
    await check("valid zero indirect length dispatches no consumer work", 4, 144, 384);
    const timings = [];
    flags[1] = 2;
    execute();
    await read();
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 32; k++) renderer.compute(passes as never);
          }),
        );
    const bytes = gate.bytes,
      beforeDisposal = await read();
    gate.dispose();
    renderer.compute([direct, barrier, produce, consume] as never);
    await check(
      "disposing the gate restores each original dispatch",
      beforeDisposal[0] + 1,
      beforeDisposal[count] + 36,
      beforeDisposal[count + 6] + 128,
    );
    return { cases, bytes, timings, pass: cases.every((c) => c.pass) };
  } finally {
    gate.dispose();
    for (const pass of [direct, barrier, produce, consume]) pass.dispose();
  }
}
