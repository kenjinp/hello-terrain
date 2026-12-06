import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  float,
  instanceIndex,
  min,
  max,
  select,
  storage,
  uint,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { addFloatPair } from "../behaviours/pairedFloat";
import { membraneFaceFlux } from "../behaviours/membraneMotion";
import { triangleMembraneLoads } from "../behaviours/triangleMembraneLoads";
import { triangleVertex } from "../behaviours/triangleVertex";
import type { createPlateTriangleMesh } from "./plateTriangleMesh";

/** Compatible local unit-column face flux, optionally on a prescribed global
 * rigid background. Keep the background and local velocity separate: a zero
 * local field uses the existing telescoping rigid stream-function flux.
 * The local contribution is the same P1 weak form as plateMembranePressure.
 * This is not yet a material update, plate-contact model or positive interval.
 * Positive flux is outward. Both endpoints evaluate one canonical edge and
 * negate both words on reversal, so transfers can use exactly matching values.
 */
export function createPlateMembraneFlux(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  velocity: (slot: Node) => Node;
  rotation?: Node;
}) {
  const { mesh } = options,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 14), 2),
    output = storage(attribute, "vec2", mesh.slots * 7),
    read = storage(attribute, "vec2", mesh.slots * 7).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly(),
    tangent = (v: Node, p: Node) => v.sub(p.mul(v.dot(p).div(p.dot(p))));
  const edge = Fn(([low, high]: Node[]) => {
    const left = uint(0xffffffff).toVar(),
      right = uint(0xffffffff).toVar(),
      result = vec2(0).toVar(),
      local = vec2(0).toVar(),
      valid = uint(0).toVar();
    for (let k = 0; k < 6; k++) {
      const pair = mesh.triangle(low, k).toVar();
      If(pair.x.equal(float(high)), () => {
        left.assign(uint(pair.y));
      });
      If(pair.y.equal(float(high)), () => {
        right.assign(uint(pair.x));
      });
    }
    If(left.lessThan(mesh.slots).and(right.lessThan(mesh.slots)), () => {
      valid.assign(1);
      const integrate = (a: Node, b: Node) => {
        const first = low.toVar(),
          second = a.toVar(),
          third = b.toVar();
        If(a.lessThan(low).and(a.lessThan(b)), () => {
          first.assign(a);
          second.assign(b);
          third.assign(low);
        });
        If(b.lessThan(low).and(b.lessThan(a)), () => {
          first.assign(b);
          second.assign(low);
          third.assign(a);
        });
        const p0 = mesh.position(first).toVar(),
          p1 = mesh.position(second).toVar(),
          p2 = mesh.position(third).toVar(),
          load = triangleMembraneLoads(
            [p0, p1, p2],
            [
              tangent(options.velocity(first), p0),
              tangent(options.velocity(second), p1),
              tangent(options.velocity(third), p2),
            ],
            vec3(0),
            vec3(0),
          ),
          corner = (id: Node) =>
            select(id.equal(first), uint(0), select(id.equal(second), uint(1), uint(2))),
          row = corner(low).toVar(),
          column = corner(high).toVar(),
          forward = row.add(1).mod(3).equal(column).toVar(),
          value = load.flux.element(select(forward, row, column)).toVar();
        If(load.valid, () => {
          result.assign(addFloatPair(result, vec2(select(forward, value, value.negate()), 0)));
        }).Else(() => {
          valid.assign(0);
        });
      };
      integrate(high, left);
      integrate(right, high);
      local.assign(result);
      const center = mesh.position(low).toVar(),
        other = mesh.position(high).toVar(),
        before = triangleVertex(low, center, high, other, right, mesh.position(right)).toVar(),
        after = triangleVertex(low, center, high, other, left, mesh.position(left)).toVar(),
        rotation = (options.rotation ?? vec3(0)).toVar();
      result.assign(
        addFloatPair(
          result,
          membraneFaceFlux(before, after, rotation, [vec3(0), vec3(0), vec3(0)]),
        ),
      );
      If(
        rotation
          .abs()
          .lessThan(3.4028234e38)
          .all()
          .and(result.abs().lessThan(3.4028234e38).all())
          .not(),
        () => {
          valid.assign(0);
        },
      );
    });
    If(valid.equal(0), () => {
      atomicMax(control.element(1), uint(1));
    });
    return vec4(result, local);
  }).setLayout({
    name: "plateSimLocalMaterialEdgeFlux",
    type: "vec4",
    inputs: [
      { name: "low", type: "uint" },
      { name: "high", type: "uint" },
    ],
  });
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimLocalFluxReset");
  const apply = Fn(() => {
    const slot = uint(instanceIndex);
    for (let k = 0; k < 7; k++) output.element(slot.mul(7).add(k)).assign(vec2(0));
    If(mesh.complete.and(mesh.active(slot)), () => {
      const divergence = vec2(0).toVar();
      for (let k = 0; k < 6; k++) {
        const pair = mesh.triangle(slot, k).toVar();
        If(pair.x.greaterThanEqual(0), () => {
          const neighbor = uint(pair.x).toVar(),
            low = min(slot, neighbor).toVar(),
            high = max(slot, neighbor).toVar(),
            flux = edge(low, high).toVar();
          output
            .element(slot.mul(7).add(k))
            .assign(select(slot.equal(low), flux.xy, flux.xy.negate()));
          divergence.assign(
            addFloatPair(divergence, select(slot.equal(low), flux.zw, flux.zw.negate())),
          );
        });
      }
      output.element(slot.mul(7).add(6)).assign(divergence);
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalFluxApply");
  const finish = Fn(() => {
    If(mesh.complete, () => {
      atomicStore(control.element(0), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimLocalFluxFinish");
  return {
    attribute,
    controlAttribute,
    mesh,
    passes: [reset, apply, finish],
    complete: state.element(0).equal(1).and(state.element(1).equal(0)).and(mesh.complete),
    failed: state.element(1).notEqual(0).or(mesh.failed),
    flux: (slot: Node, side: number) => read.element(slot.mul(7).add(side)),
    // The rigid stream-function part has identically zero divergence. Keep
    // that identity separate from summing rounded total edge differences.
    divergence: (slot: Node) => read.element(slot.mul(7).add(6)),
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    dispose() {
      for (const pass of [reset, apply, finish]) pass.dispose();
    },
  };
}
