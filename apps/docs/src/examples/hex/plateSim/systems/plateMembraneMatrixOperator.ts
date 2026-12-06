import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  instanceIndex,
  select,
  storage,
  uint,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPairs } from "../behaviours/pairedFloat";
import type { createPlateMembraneMatrix } from "./plateMembraneMatrix";

/** Paired sparse matrix action. Geometry/material assembly is a separate GPU
 * transaction and must finish before use. Read each undirected block directly
 * at its lower endpoint and transposed at the upper endpoint. */
export function createPlateMembraneMatrixOperator(options: {
  matrix: ReturnType<typeof createPlateMembraneMatrix>;
  velocity: (slot: Node) => Node;
}) {
  const { matrix, velocity } = options,
    attribute = new StorageBufferAttribute(new Float32Array(matrix.slots * 4), 4),
    output = storage(attribute, "vec4", matrix.slots),
    read = storage(attribute, "vec4", matrix.slots).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly(),
    finite = (v: Node) => v.abs().lessThan(3.4028234e38).all(),
    product = (a: Node, b: Node, c: Node, d: Node) =>
      addFloatPair(multiplyFloatPairs(a, b), multiplyFloatPairs(c, d));
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimCachedMembraneReset");
  const apply = Fn(() => {
    const slot = uint(instanceIndex);
    output.element(slot).assign(vec4(0));
    const neighbors = Array.from({ length: 6 }, (_, k) => matrix.neighbor(slot, k).toVar()),
      present = neighbors
        .slice(1)
        .reduce(
          (valid, neighbor) => valid.or(neighbor.x.lessThan(matrix.slots)),
          neighbors[0].x.lessThan(matrix.slots),
        );
    If(matrix.complete.and(present), () => {
      const central = velocity(slot).toVar(),
        valid = finite(central).toVar(),
        xx = matrix.diagonal(slot, 0),
        xy = matrix.diagonal(slot, 1),
        yy = matrix.diagonal(slot, 2),
        x = product(xx, central.xy, xy, central.zw).toVar(),
        y = product(xy, central.xy, yy, central.zw).toVar();
      for (let k = 0; k < 6; k++) {
        const neighbor = neighbors[k];
        If(neighbor.x.lessThan(matrix.slots), () => {
          const v = velocity(neighbor.x).toVar(),
            b00 = matrix.block(neighbor.y, 0),
            b01 = matrix.block(neighbor.y, 1),
            b10 = matrix.block(neighbor.y, 2),
            b11 = matrix.block(neighbor.y, 3),
            forward = slot.lessThan(neighbor.x);
          x.assign(addFloatPair(x, product(b00, v.xy, select(forward, b01, b10), v.zw)));
          y.assign(addFloatPair(y, product(select(forward, b10, b01), v.xy, b11, v.zw)));
          valid.andAssign(finite(v));
        });
      }
      valid.andAssign(finite(x).and(finite(y)));
      If(valid, () => {
        output.element(slot).assign(vec4(x, y));
      }).Else(() => {
        atomicMax(control.element(1), uint(1));
      });
    });
  })()
    .compute(matrix.slots)
    .setName("plateSimCachedMembraneApply");
  const finish = Fn(() => {
    If(matrix.complete, () => {
      atomicStore(control.element(0), uint(1));
    }).Else(() => {
      atomicMax(control.element(1), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimCachedMembraneFinish");
  return {
    attribute,
    controlAttribute,
    passes: [reset, apply, finish],
    action: (slot: Node) => read.element(slot),
    complete: state.element(0).equal(1).and(state.element(1).equal(0)),
    failed: state.element(1).notEqual(0),
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    dispose() {
      for (const pass of [reset, apply, finish]) pass.dispose();
    },
  };
}
