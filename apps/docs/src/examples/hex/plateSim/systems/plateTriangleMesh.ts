import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  cross,
  dot,
  float,
  instanceIndex,
  int,
  ivec2,
  normalize,
  storage,
  uint,
  vec2,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { createPlateGeometry } from "../geometry";

/** Immutable spatial mesh for local membrane assembly. Each canonical cell
 * stores its unit position and up to six positively oriented incident
 * triangles (this slot, neighbor slot, next neighbor slot). The geometry is
 * independent of material coordinates, ownership and plate motion.
 *
 * Four vec4 rows per grid slot: position/valid, then six pairs of slot IDs.
 * IDs are exactly representable as float32 at supported levels. Missing pairs
 * are (-1,-1), including duplicate folded-grid slots and square-cell directions.
 * All three passes must finish successfully before any consumer uses the mesh.
 * No physical field, fracture criterion or boundary condition is introduced. */
export function createPlateTriangleMesh(level: number) {
  if (!Number.isInteger(level) || level < 0 || level > 9)
    throw new Error("Plate triangle mesh supports levels 0 through 9");
  const n = 2 ** level,
    width = 2 * n + 1,
    slots = width * width,
    geometry = createPlateGeometry(level),
    attribute = new StorageBufferAttribute(new Float32Array(slots * 16), 4),
    mesh = storage(attribute, "vec4", slots * 4),
    read = storage(attribute, "vec4", slots * 4).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly();
  const slotOf = (cell: Node) =>
    uint(cell.y.add(n))
      .mul(width)
      .add(uint(cell.x.add(n)));
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimTriangleMeshReset");
  const sample = Fn(() => {
    const slot = uint(instanceIndex),
      at = slot.mul(4),
      cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
    mesh.element(at).assign(vec4(0));
    for (let row = 1; row < 4; row++) mesh.element(at.add(row)).assign(vec4(-1));
    If(geometry.canonical(cell).equal(cell).all(), () => {
      const center = geometry.center(cell).toVar();
      mesh.element(at).assign(vec4(center, 1));
      const neighbors = Array.from({ length: 6 }, (_, k) => {
        const neighbor = geometry.neighbor(cell, int(k)).toVar(),
          position = geometry.center(neighbor.xy).toVar(),
          edge = position.sub(center).toVar();
        return {
          neighbor,
          position,
          edge,
          direction: normalize(edge).toVar(),
          slot: slotOf(neighbor.xy).toVar(),
        };
      });
      for (let k = 0; k < 6; k++) {
        const first = neighbors[k];
        If(first.neighbor.z.equal(1), () => {
          const next = float(-1).toVar(),
            best = float(-2).toVar();
          for (let j = 0; j < 6; j++)
            if (j !== k) {
              const second = neighbors[j],
                score = dot(first.direction, second.direction).toVar(),
                orientation = dot(cross(first.edge, second.edge), center).toVar();
              If(
                second.neighbor.z
                  .equal(1)
                  .and(orientation.greaterThan(0))
                  .and(score.greaterThan(best)),
                () => {
                  next.assign(float(second.slot));
                  best.assign(score);
                },
              );
            }
          If(next.greaterThanEqual(0).and(first.slot.notEqual(slot)), () => {
            const row = mesh.element(at.add(1 + Math.floor(k / 2))),
              pair = vec2(float(first.slot), next);
            if (k % 2) row.zw.assign(pair);
            else row.xy.assign(pair);
          }).Else(() => {
            atomicMax(control.element(1), uint(1));
          });
        });
      }
    });
  })()
    .compute(slots)
    .setName("plateSimTriangleMeshSample");
  const finish = Fn(() => {
    atomicStore(control.element(0), uint(1));
  })()
    .compute(1)
    .setName("plateSimTriangleMeshFinish");
  return {
    passes: [reset, sample, finish],
    attribute,
    controlAttribute,
    level,
    slots,
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    complete: state.element(0).equal(1).and(state.element(1).equal(0)),
    failed: state.element(1).notEqual(0),
    position: (slot: Node) => read.element(uint(slot).mul(4)).xyz,
    active: (slot: Node) => read.element(uint(slot).mul(4)).w.equal(1),
    triangle: (slot: Node, side: number) => {
      if (!Number.isInteger(side) || side < 0 || side > 5)
        throw new Error("Triangle side must be 0 through 5");
      const row = read.element(
        uint(slot)
          .mul(4)
          .add(1 + Math.floor(side / 2)),
      );
      return side % 2 ? row.zw : row.xy;
    },
    dispose() {
      for (const pass of [reset, sample, finish]) pass.dispose();
    },
  };
}
