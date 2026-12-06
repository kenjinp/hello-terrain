import {
  Fn,
  If,
  atomicLoad,
  atomicMax,
  atomicStore,
  float,
  instanceIndex,
  mat4,
  select,
  storage,
  uint,
  uvec2,
  vec2,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { triangleMembraneStiffness } from "../behaviours/triangleMembraneStiffness";
import { createPlateEdgeList } from "./plateEdgeList";
import { plateTangentFrame } from "./plateMembranePairedOperator";
import type { createPlateTriangleMesh } from "./plateTriangleMesh";

/** Experimental frozen sparse stiffness. Store each undirected 2x2 block once,
 * plus three entries of each symmetric nodal block. The reverse edge consumes
 * its transpose, so atomically chosen edge order cannot change reciprocity.
 * Geometry setup is independent of material coefficients; assemble again after
 * any viscosity/drag change. No evolving state is published here.
 * At L9 the paired matrix fits in a single guaranteed128MiB storage binding.
 */
export function createPlateMembraneMatrix(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  etaH: (a: Node, b: Node, c: Node) => Node;
  basal: (slot: Node) => Node;
  batchSize?: number;
}) {
  const batchSize = options.batchSize ?? 16384;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 65536)
    throw new Error("Matrix assembly batch size must be1..65536");
  const { mesh } = options,
    edges = createPlateEdgeList(mesh.level, () => uint(1).equal(1)),
    diagonalPairs = 3 * mesh.slots,
    pairCount = diagonalPairs + 4 * edges.capacity,
    attribute = new StorageBufferAttribute(new Float32Array(pairCount * 2), 2),
    matrix = storage(attribute, "vec2", pairCount),
    read = storage(attribute, "vec2", pairCount).toReadOnly(),
    mapAttribute = new StorageBufferAttribute(new Uint32Array(mesh.slots * 12), 2),
    map = storage(mapAttribute, "uvec2", mesh.slots * 6),
    mapRead = storage(mapAttribute, "uvec2", mesh.slots * 6).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(5), 1),
    control = storage(controlAttribute, "uint", 5).toAtomic(),
    state = storage(controlAttribute, "uint", 5).toReadOnly();
  const canonical = (slot: Node, a: Node, b: Node) => {
    const first = slot.toVar(),
      second = a.toVar(),
      third = b.toVar();
    If(a.lessThan(slot).and(a.lessThan(b)), () => {
      first.assign(a);
      second.assign(b);
      third.assign(slot);
    });
    If(b.lessThan(slot).and(b.lessThan(a)), () => {
      first.assign(b);
      second.assign(slot);
      third.assign(a);
    });
    return {
      first,
      second,
      third,
      corner: (id: Node) =>
        select(id.equal(first), uint(0), select(id.equal(second), uint(1), uint(2))),
    };
  };
  const element = Fn(([p0, p1, p2, row, column, rt, ru, ct, cu, weight]: Node[]) => {
    const result = triangleMembraneStiffness([p0, p1, p2], row, column, [rt, ru], [ct, cu], weight);
    return mat4(
      vec4(result.block[0], result.block[1]),
      vec4(result.block[2], result.block[3]),
      vec4(result.area, result.valid, 0, 0),
      vec4(0),
    );
  }).setLayout({
    name: "plateSimPairedElementStiffness",
    type: "mat4",
    inputs: [
      ...["p0", "p1", "p2"].map((name) => ({ name, type: "vec3" })),
      { name: "row", type: "uint" },
      { name: "column", type: "uint" },
      ...["rt", "ru", "ct", "cu"].map((name) => ({ name, type: "vec3" })),
      { name: "weight", type: "float" },
    ],
  });
  const topologyReset = Fn(() => {
    for (let i = 0; i < 5; i++) atomicStore(control.element(i), uint(0));
  })()
    .compute(1)
    .setName("plateSimMatrixTopologyReset");
  const mapReset = Fn(() => {
    for (let k = 0; k < 6; k++)
      map.element(uint(instanceIndex).mul(6).add(k)).assign(uvec2(0xffffffff));
  })()
    .compute(mesh.slots)
    .setName("plateSimMatrixMapReset");
  const mapEdges = Fn(() => {
    const index = uint(instanceIndex);
    If(mesh.complete.and(edges.complete).and(index.lessThan(edges.count)), () => {
      const encoded = edges.encoded(index).toVar(),
        slot = encoded.div(6).toVar(),
        side = encoded.mod(6).toVar(),
        neighbor = uint(0xffffffff).toVar();
      for (let k = 0; k < 6; k++)
        If(side.equal(k), () => {
          neighbor.assign(uint(mesh.triangle(slot, k).x));
        });
      const found = uint(0).toVar();
      If(neighbor.lessThan(mesh.slots), () => {
        map.element(encoded).assign(uvec2(neighbor, index));
        for (let k = 0; k < 6; k++) {
          const pair = mesh.triangle(neighbor, k);
          If(pair.x.equal(float(slot)), () => {
            map.element(neighbor.mul(6).add(k)).assign(uvec2(slot, index));
            found.addAssign(1);
          });
        }
      });
      If(found.notEqual(1), () => {
        atomicMax(control.element(2), uint(1));
      });
    });
  })()
    .compute(edges.capacity)
    .setName("plateSimMatrixMapEdges");
  const topologyFinish = Fn(() => {
    If(mesh.complete.and(edges.complete).and(edges.count.equal(edges.capacity)), () => {
      atomicStore(control.element(3), uint(1));
    }).Else(() => {
      atomicMax(control.element(2), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimMatrixTopologyFinish");
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
    atomicStore(control.element(4), uint(0));
  })()
    .compute(1)
    .setName("plateSimMatrixReset");
  const topologyReady = atomicLoad(control.element(3))
    .equal(1)
    .and(atomicLoad(control.element(2)).equal(0))
    .and(mesh.complete)
    .and(edges.complete);
  const diagonal = Fn(() => {
    const slot = uint(instanceIndex)
      .add(atomicLoad(control.element(4)))
      .toVar();
    If(
      slot
        .lessThan(mesh.slots)
        .and(atomicLoad(control.element(0)).equal(0))
        .and(atomicLoad(control.element(1)).equal(0)),
      () => {
        const sum = [vec2(0).toVar(), vec2(0).toVar(), vec2(0).toVar()],
          mass = float(0).toVar();
        for (let i = 0; i < 3; i++) matrix.element(slot.mul(3).add(i)).assign(vec2(0));
        If(topologyReady.and(mesh.active(slot)), () => {
          const frame = plateTangentFrame(mesh.position(slot));
          for (let k = 0; k < 6; k++) {
            const pair = mesh.triangle(slot, k).toVar();
            If(pair.x.greaterThanEqual(0), () => {
              const face = canonical(slot, uint(pair.x), uint(pair.y)),
                corner = face.corner(slot),
                result = element(
                  mesh.position(face.first),
                  mesh.position(face.second),
                  mesh.position(face.third),
                  corner,
                  corner,
                  frame.t,
                  frame.u,
                  frame.t,
                  frame.u,
                  options.etaH(face.first, face.second, face.third),
                ).toVar(),
                one = result.element(uint(0)).toVar(),
                two = result.element(uint(1)).toVar(),
                info = result.element(uint(2)).toVar();
              If(info.y.equal(1), () => {
                const values = [one.xy, one.zw, two.zw];
                for (let i = 0; i < 3; i++) sum[i].assign(addFloatPair(sum[i], values[i]));
                mass.addAssign(info.x.div(3));
              }).Else(() => {
                atomicMax(control.element(1), uint(1));
              });
            });
          }
          const drag = options.basal(slot).toVar(),
            weight = drag.mul(mass).toVar(),
            valid = drag.greaterThanEqual(0).and(drag.lessThan(3.4028234e38)).toVar(),
            axes = ["x", "y", "z"] as const,
            a = [frame.t, frame.t, frame.u],
            b = [frame.t, frame.u, frame.u];
          for (let i = 0; i < 3; i++) {
            const gram = vec2(0).toVar();
            for (const axis of axes)
              gram.assign(addFloatPair(gram, multiplyFloatPair(vec2(a[i][axis], 0), b[i][axis])));
            sum[i].assign(addFloatPair(sum[i], multiplyFloatPair(gram, weight)));
            valid.andAssign(sum[i].abs().lessThan(3.4028234e38).all());
          }
          If(valid, () => {
            for (let i = 0; i < 3; i++) matrix.element(slot.mul(3).add(i)).assign(sum[i]);
          }).Else(() => {
            atomicMax(control.element(1), uint(1));
          });
        });
      },
    );
  })()
    .compute(batchSize)
    .setName("plateSimMatrixDiagonal");
  const offDiagonal = Fn(() => {
    const index = uint(instanceIndex)
        .add(atomicLoad(control.element(4)))
        .toVar(),
      offset = index.mul(4).add(diagonalPairs);
    If(
      index
        .lessThan(edges.capacity)
        .and(atomicLoad(control.element(0)).equal(0))
        .and(atomicLoad(control.element(1)).equal(0)),
      () => {
        for (let i = 0; i < 4; i++) matrix.element(offset.add(i)).assign(vec2(0));
        If(topologyReady.and(index.lessThan(edges.count)), () => {
          const encoded = edges.encoded(index).toVar(),
            slot = encoded.div(6).toVar(),
            neighbor = mapRead.element(encoded).x.toVar(),
            row = plateTangentFrame(mesh.position(slot)),
            column = plateTangentFrame(mesh.position(neighbor)),
            sum = Array.from({ length: 4 }, () => vec2(0).toVar()),
            found = uint(0).toVar();
          for (let k = 0; k < 6; k++) {
            const pair = mesh.triangle(slot, k).toVar();
            If(
              pair.x
                .greaterThanEqual(0)
                .and(pair.x.equal(float(neighbor)).or(pair.y.equal(float(neighbor)))),
              () => {
                const face = canonical(slot, uint(pair.x), uint(pair.y)),
                  result = element(
                    mesh.position(face.first),
                    mesh.position(face.second),
                    mesh.position(face.third),
                    face.corner(slot),
                    face.corner(neighbor),
                    row.t,
                    row.u,
                    column.t,
                    column.u,
                    options.etaH(face.first, face.second, face.third),
                  ).toVar(),
                  one = result.element(uint(0)).toVar(),
                  two = result.element(uint(1)).toVar();
                If(result.element(uint(2)).y.equal(1), () => {
                  const values = [one.xy, one.zw, two.xy, two.zw];
                  for (let i = 0; i < 4; i++) sum[i].assign(addFloatPair(sum[i], values[i]));
                  found.addAssign(1);
                });
              },
            );
          }
          const valid = found.equal(2).toVar();
          for (const pair of sum) valid.andAssign(pair.abs().lessThan(3.4028234e38).all());
          If(valid, () => {
            for (let i = 0; i < 4; i++) matrix.element(offset.add(i)).assign(sum[i]);
          }).Else(() => {
            atomicMax(control.element(1), uint(1));
          });
        });
      },
    );
  })()
    .compute(batchSize)
    .setName("plateSimMatrixOffDiagonal");
  const finish = Fn(() => {
    If(topologyReady.not(), () => {
      atomicMax(control.element(1), uint(1));
    });
    If(
      atomicLoad(control.element(0))
        .equal(0)
        .and(atomicLoad(control.element(1)).equal(0)),
      () => {
        const next = atomicLoad(control.element(4)).add(batchSize).toVar();
        atomicStore(control.element(4), next);
        If(next.greaterThanEqual(edges.capacity), () => {
          atomicStore(control.element(0), uint(1));
        });
      },
    );
  })()
    .compute(1)
    .setName("plateSimMatrixAdvance");
  const batch = [diagonal, offDiagonal, finish],
    assemblyBatches = Math.ceil(edges.capacity / batchSize);
  return {
    attribute,
    mapAttribute,
    controlAttribute,
    edges,
    slots: mesh.slots,
    geometryComplete: state.element(3).equal(1).and(state.element(2).equal(0)),
    geometryPasses: [topologyReset, mapReset, ...edges.passes, mapEdges, topologyFinish],
    begin: [reset],
    batch,
    batchSize,
    assemblyBatches,
    passes: [reset, ...Array.from({ length: assemblyBatches }, () => batch).flat()],
    complete: state
      .element(3)
      .equal(1)
      .and(state.element(2).equal(0))
      .and(state.element(0).equal(1))
      .and(state.element(1).equal(0)),
    failed: state.element(1).notEqual(0).or(state.element(2).notEqual(0)),
    diagonal: (slot: Node, k: number) => read.element(slot.mul(3).add(k)),
    neighbor: (slot: Node, side: number) => mapRead.element(slot.mul(6).add(side)),
    block: (index: Node, k: number) => read.element(index.mul(4).add(diagonalPairs + k)),
    bytes:
      attribute.array.byteLength +
      mapAttribute.array.byteLength +
      controlAttribute.array.byteLength +
      edges.bytes,
    dispose() {
      edges.dispose();
      for (const pass of [
        topologyReset,
        mapReset,
        mapEdges,
        topologyFinish,
        reset,
        diagonal,
        offDiagonal,
        finish,
      ])
        pass.dispose();
    },
  };
}
