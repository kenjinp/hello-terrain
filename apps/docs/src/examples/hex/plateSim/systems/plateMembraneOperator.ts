import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  cross,
  float,
  instanceIndex,
  storage,
  uint,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { triangleMembrane } from "../behaviours/triangleMembrane";
import type { createPlateTriangleMesh } from "./plateTriangleMesh";

/** Matrix-free local viscous action on the sphere's spatial triangles. Units
 * follow triangleMembrane: unit-sphere positions, angular velocity per time,
 * and caller-supplied eta*H. The action is K*v, not an acceleration or a time
 * update. Tangential projection on both sides gives P*K*P. Each node gathers
 * its incident elements, avoiding floating-point atomic scatter.
 *
 * etaH must be nonnegative and invariant under cyclic permutation of a face's
 * three IDs. Inputs remain frozen through all passes. Failure leaves only
 * invalid scratch, never a published velocity. Consumers must check complete.
 * Optional nodal basal resistance uses lumped triangle mass A/3. No pressure,
 * plate contact, rupture law or value of either resistance is selected here.
 */
export function createPlateMembraneOperator(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  velocity: (slot: Node) => Node;
  etaH: (a: Node, b: Node, c: Node) => Node;
  /** Nonnegative drag coefficient; physical drag times R² on the unit sphere. */
  basal?: (slot: Node) => Node;
}) {
  const { mesh, velocity, etaH, basal } = options;
  const attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    output = storage(attribute, "vec4", mesh.slots),
    read = storage(attribute, "vec4", mesh.slots).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly();
  const tangent = (v: Node, p: Node) => v.sub(p.mul(v.dot(p).div(p.dot(p))));
  const element = Fn(([p0, p1, p2, v0, v1, v2, weight]: Node[]) => {
    const result = triangleMembrane([p0, p1, p2], [v0, v1, v2], weight),
      out = vec4(0, 0, 0, -1).toVar();
    If(result.valid, () => {
      out.assign(vec4(result.action[0], result.power.div(3)));
    });
    return out;
  }).setLayout({
    name: "plateSimTriangleMembraneAction",
    type: "vec4",
    inputs: [
      ...["p0", "p1", "p2", "v0", "v1", "v2"].map((name) => ({ name, type: "vec3" })),
      { name: "weight", type: "float" },
    ],
  });
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimLocalMembraneReset");
  const apply = Fn(() => {
    const slot = uint(instanceIndex),
      sum = vec4(0).toVar();
    If(mesh.complete.and(mesh.active(slot)), () => {
      const p0 = mesh.position(slot).toVar(),
        v0 = tangent(velocity(slot), p0).toVar(),
        mass = basal ? float(0).toVar() : undefined;
      for (let k = 0; k < 6; k++) {
        const pair = mesh.triangle(slot, k).toVar();
        If(pair.x.greaterThanEqual(0), () => {
          const a = uint(pair.x),
            b = uint(pair.y),
            p1 = mesh.position(a).toVar(),
            p2 = mesh.position(b).toVar(),
            v1 = tangent(velocity(a), p1).toVar(),
            v2 = tangent(velocity(b), p2).toVar(),
            contribution = element(p0, p1, p2, v0, v1, v2, float(etaH(slot, a, b))).toVar();
          If(contribution.w.greaterThanEqual(0), () => {
            sum.addAssign(contribution);
            if (mass) mass.addAssign(cross(p1.sub(p0), p2.sub(p0)).length().div(6));
          }).Else(() => {
            atomicMax(control.element(1), uint(1));
          });
        });
      }
      sum.xyz.assign(tangent(sum.xyz, p0));
      if (basal && mass) {
        const drag = basal(slot).toVar();
        If(drag.greaterThanEqual(0).and(drag.lessThan(3.4028234e38)), () => {
          // Add the diagonal basal action after cancellation of internal face
          // actions, so a weak nodal drag is not rounded into each face term.
          const resistance = v0.mul(drag.mul(mass)).toVar();
          sum.xyz.addAssign(resistance);
          sum.w.addAssign(resistance.dot(v0));
        }).Else(() => {
          atomicMax(control.element(1), uint(1));
          sum.assign(vec4(0));
        });
      }
      If(sum.abs().lessThan(3.4028234e38).all().not(), () => {
        atomicMax(control.element(1), uint(1));
        sum.assign(vec4(0));
      });
    });
    output.element(slot).assign(sum);
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalMembraneApply");
  const finish = Fn(() => {
    If(mesh.complete, () => {
      atomicStore(control.element(0), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimLocalMembraneFinish");
  return {
    passes: [reset, apply, finish],
    attribute,
    controlAttribute,
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    complete: state.element(0).equal(1).and(state.element(1).equal(0)).and(mesh.complete),
    failed: state.element(1).notEqual(0).or(mesh.failed),
    action: (slot: Node) => read.element(slot).xyz,
    /** Each triangle contributes one third of its power to each node. */
    power: (slot: Node) => read.element(slot).w,
    dispose() {
      for (const pass of [reset, apply, finish]) pass.dispose();
    },
  };
}
