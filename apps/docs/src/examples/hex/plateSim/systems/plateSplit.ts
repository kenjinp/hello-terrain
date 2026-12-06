import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicMax,
  atomicStore,
  dot,
  float,
  instanceIndex,
  storage,
  uint,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { createComputeGate } from "./computeGate";

export type PlateSplitInputs = {
  cellCount: number;
  plateCount: number;
  request: Node;
  sequence: Node;
  /** GPU-selected parent; an index >= plateCount means no eligible fracture. */
  parent: Node;
  /** Plane in the same coordinates as cell.position. No random shape is added. */
  normal: Node;
  offset: Node;
  active: (plate: Node) => Node;
  cell: (slot: Node) => { plate: Node; position: Node };
  /** Must copy the parent's pose/motion; the split supplies no velocity impulse.
   * Must not change the parent or cell positions between counting and transfer. */
  initializeDaughter: (parent: Node, daughter: Node) => void;
  /** Ownership/identity metadata only; rock columns and material coordinates
   * must remain unchanged. The same callback runs in the live adapter/tests. */
  transfer: (slot: Node, parent: Node, daughter: Node) => void;
};

/** GPU topology transaction. A separate constitutive system selects the plane;
 * this builder validates it, allocates the first inactive slot, counts both
 * halves, then initializes/reassigns. No geometry or completion readback drives
 * execution. Empty cuts and slot exhaustion complete without any mutation;
 * invalid geometry fails without publishing a partial split. */
export function createPlateSplit(inputs: PlateSplitInputs) {
  const { cellCount, plateCount } = inputs;
  if (
    !Number.isSafeInteger(cellCount) ||
    cellCount < 1 ||
    !Number.isInteger(plateCount) ||
    plateCount < 2 ||
    plateCount > 48
  )
    throw new Error("Invalid split dimensions");
  // (phase,sequence,parent,daughter), (normal,offset), (splits,reason,left,right).
  // phase:0idle,1classify,2rewrite,3complete,4failure.
  // reason:0normal/no candidate,1capacity,2empty cut,3invalid geometry.
  const controlAttribute = new StorageBufferAttribute(
    new Float32Array([0, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0]),
    4,
  );
  const control = storage(controlAttribute, "vec4", 3),
    state = control.element(0),
    plane = control.element(1),
    report = control.element(2);
  const countAttribute = new StorageBufferAttribute(new Uint32Array(3), 1);
  const counts = storage(countAttribute, "uint", 3).toAtomic(),
    read = storage(countAttribute, "uint", 3);
  const reset = Fn(() => {
    state.assign(vec4(0, -1, -1, -1));
    plane.assign(vec4(0));
    report.assign(vec4(0));
    for (let k = 0; k < 3; k++) atomicStore(counts.element(k), uint(0));
  })()
    .compute(1)
    .setName("plateSimSplitReset");
  const start = Fn(() => {
    If(
      inputs.request
        .and(inputs.sequence.notEqual(state.y))
        .and(state.x.notEqual(1))
        .and(state.x.notEqual(2)),
      () => {
        state.assign(vec4(3, inputs.sequence, -1, -1));
        report.yzw.assign(vec3(0));
        const parent = uint(inputs.parent).toVar();
        If(parent.lessThan(plateCount), () => {
          If(inputs.active(parent), () => {
            const normal = inputs.normal.toVar(),
              norm = normal.length().toVar();
            const valid = normal
              .equal(normal)
              .all()
              .and(norm.greaterThan(1e-6))
              .and(norm.lessThan(1e6))
              .and(inputs.offset.equal(inputs.offset))
              .and(inputs.offset.abs().lessThan(1e6));
            If(valid, () => {
              const daughter = uint(plateCount).toVar();
              Loop(plateCount, ({ i }) => {
                const p = uint(i);
                If(daughter.equal(plateCount).and(inputs.active(p).not()), () =>
                  daughter.assign(p),
                );
              });
              If(daughter.lessThan(plateCount), () => {
                state.assign(vec4(1, inputs.sequence, float(parent), float(daughter)));
                plane.assign(vec4(normal.div(norm), inputs.offset.div(norm)));
                for (let k = 0; k < 3; k++) atomicStore(counts.element(k), uint(0));
              }).Else(() => report.y.assign(1));
            }).Else(() => {
              state.x.assign(4);
              report.y.assign(3);
            });
          });
        });
      },
    );
  })()
    .compute(1)
    .setName("plateSimSplitStart");
  const classify = Fn(() => {
    const slot = uint(instanceIndex),
      cell = inputs.cell(slot);
    If(uint(cell.plate).equal(uint(state.z)), () => {
      const position = cell.position.toVar();
      const valid = position
        .equal(position)
        .all()
        .and(position.abs().lessThan(vec3(1e6)).all());
      If(valid, () => {
        const side = uint(dot(position, plane.xyz).greaterThan(plane.w));
        atomicAdd(counts.element(side), uint(1));
      }).Else(() => {
        atomicMax(counts.element(2), uint(1));
      });
    });
  })()
    .compute(cellCount)
    .setName("plateSimSplitClassify");
  const prepare = Fn(() => {
    If(state.x.equal(1), () => {
      report.zw.assign(vec3(float(read.element(0)), float(read.element(1)), 0).xy);
      If(read.element(2).notEqual(0), () => {
        state.x.assign(4);
        report.y.assign(3);
      })
        .ElseIf(read.element(0).equal(0).or(read.element(1).equal(0)), () => {
          state.x.assign(3);
          report.y.assign(2);
        })
        .Else(() => {
          inputs.initializeDaughter(uint(state.z), uint(state.w));
          state.x.assign(2);
        });
    });
  })()
    .compute(1)
    .setName("plateSimSplitPrepare");
  const transfer = Fn(() => {
    const slot = uint(instanceIndex),
      cell = inputs.cell(slot);
    If(
      uint(cell.plate).equal(uint(state.z)).and(dot(cell.position, plane.xyz).greaterThan(plane.w)),
      () => {
        inputs.transfer(slot, uint(state.z), uint(state.w));
      },
    );
  })()
    .compute(cellCount)
    .setName("plateSimSplitTransfer");
  const finish = Fn(() => {
    If(state.x.equal(2), () => {
      state.x.assign(3);
      report.x.addAssign(1);
    });
  })()
    .compute(1)
    .setName("plateSimSplitFinish");
  const gate = createComputeGate();
  const passes = [
    start,
    ...gate.group(state.x.equal(1), [classify], "plateSimSplitClassifyGate"),
    prepare,
    ...gate.group(state.x.equal(2), [transfer], "plateSimSplitTransferGate"),
    finish,
  ];
  return {
    passes,
    controlAttribute,
    countAttribute,
    bytes: controlAttribute.array.byteLength + countAttribute.array.byteLength + gate.bytes,
    complete: state.x.equal(3).and(state.y.equal(inputs.sequence)),
    failed: state.x.equal(4).and(state.y.equal(inputs.sequence)),
    reset: (renderer: WebGPURenderer) => renderer.compute(reset as never),
    dispose() {
      gate.dispose();
      for (const p of [reset, start, classify, prepare, transfer, finish]) p.dispose();
    },
  };
}
