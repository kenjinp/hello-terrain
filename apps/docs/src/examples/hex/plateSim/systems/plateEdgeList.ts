import { hexCellCount } from "@hello-terrain/hex";
import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicMax,
  atomicStore,
  instanceIndex,
  int,
  ivec2,
  select,
  storage,
  uint,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { createPlateGeometry } from "../geometry";

/** Compact selected, distinct spherical grid edges on the GPU. Each encoded
 * edge is slot*6+direction and is owned by its lower slot ID. Folded duplicates
 * and the repeated directions at square cells are excluded. Selection is a
 * caller-owned physical predicate; this builder introduces none.
 *
 * The list is transaction scratch, not persistent published physical state.
 * Run all three passes with immutable inputs, and consume only when complete.
 * Order is unspecified; reducers must be independent of atomic append order.
 * Capacity overflow fails without writing outside storage. */
export function createPlateEdgeList(
  level: number,
  include: (slot: Node, otherSlot: Node) => Node,
  capacity?: number,
) {
  if (!Number.isInteger(level) || level < 0 || level > 9)
    throw new Error("Plate edge list supports grid levels 0 through 9");
  const n = 2 ** level,
    width = 2 * n + 1,
    slotCount = width * width;
  const maximumEdges = 3 * hexCellCount(level) - 6;
  const limit = capacity ?? maximumEdges;
  if (!Number.isInteger(limit) || limit < 1 || limit > maximumEdges)
    throw new Error("Invalid plate edge list capacity");
  const geometry = createPlateGeometry(level);
  // count, overflow, complete, then edge IDs. Atomics share a single binding.
  const attribute = new StorageBufferAttribute(new Uint32Array(limit + 3), 1);
  const output = storage(attribute, "uint", limit + 3).toAtomic(),
    read = storage(attribute, "uint", limit + 3).toReadOnly();
  const reset = Fn(() => {
    atomicStore(output.element(uint(instanceIndex)), uint(0));
  })()
    .compute(3)
    .setName("plateSimEdgeListReset");
  const sample = Fn(() => {
    const slot = uint(instanceIndex),
      cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
    If(geometry.canonical(cell).equal(cell).all(), () => {
      Loop(6, ({ i }) => {
        const neighbour = geometry.neighbor(cell, int(i)).toVar();
        const other = uint(neighbour.y.add(n))
          .mul(width)
          .add(uint(neighbour.x.add(n)))
          .toVar();
        If(neighbour.z.equal(1).and(slot.lessThan(other)), () => {
          If(include(slot, other), () => {
            const position = atomicAdd(output.element(0), uint(1)).toVar();
            If(position.lessThan(limit), () => {
              atomicStore(output.element(position.add(3)), slot.mul(6).add(uint(i)));
            }).Else(() => {
              atomicMax(output.element(1), uint(1));
            });
          });
        });
      });
    });
  })()
    .compute(slotCount)
    .setName("plateSimEdgeListSample");
  const finish = Fn(() => {
    atomicStore(output.element(2), uint(1));
  })()
    .compute(1)
    .setName("plateSimEdgeListFinish");
  const complete = read.element(2).equal(1).and(read.element(1).equal(0));
  return {
    passes: [reset, sample, finish],
    attribute,
    capacity: limit,
    bytes: attribute.array.byteLength,
    complete,
    failed: read.element(1).notEqual(0),
    count: select(complete, read.element(0), uint(0)),
    encoded: (index: Node) => read.element(index.add(3)),
    dispose() {
      reset.dispose();
      sample.dispose();
      finish.dispose();
    },
  };
}
