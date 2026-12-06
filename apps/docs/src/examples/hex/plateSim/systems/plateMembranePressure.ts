import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  instanceIndex,
  mat3,
  storage,
  uint,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { triangleMembraneLoads } from "../behaviours/triangleMembraneLoads";
import { addFloatPair } from "../behaviours/pairedFloat";
import type { createPlateTriangleMesh } from "./plateTriangleMesh";

/** Local pressure force and its compatible unit-column volume rate on the
 * fixed spherical mesh. Both use the same facet weak form. Each node gathers
 * its three-node contributions; no atomic floating-point scatter or readback
 * controls the calculation. Inputs stay frozen until all passes complete.
 *
 * Pressure force is a tangent integrated nodal action. Inflow is volume/time
 * for a unit column; it is an observer/weak-form building block, not a bounded
 * material update. Actual transport must reconstruct the column at each paired
 * face and use a GPU positivity interval. Invalid data cannot complete.
 */
export function createPlateMembranePressure(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  pressure: (slot: Node) => Node;
  velocity: (slot: Node) => Node;
}) {
  const { mesh, pressure, velocity } = options,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    output = storage(attribute, "vec4", mesh.slots),
    read = storage(attribute, "vec4", mesh.slots).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly();
  const tangent = (v: Node, p: Node) => v.sub(p.mul(v.dot(p).div(p.dot(p))));
  const element = Fn(([p0, p1, p2, v0, v1, v2, pressures]: Node[]) => {
    const load = triangleMembraneLoads([p0, p1, p2], [v0, v1, v2], pressures, vec3(0));
    return mat3(load.pressureAction, load.flux, vec3(load.valid, 0, 0));
  }).setLayout({
    name: "plateSimTrianglePressureFlux",
    type: "mat3",
    inputs: ["p0", "p1", "p2", "v0", "v1", "v2", "pressures"].map((name) => ({
      name,
      type: "vec3",
    })),
  });
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimLocalPressureReset");
  const apply = Fn(() => {
    const slot = uint(instanceIndex),
      sum = vec4(0).toVar();
    If(mesh.complete.and(mesh.active(slot)), () => {
      const center = mesh.position(slot).toVar(),
        volume = vec2(0).toVar();
      for (let k = 0; k < 6; k++) {
        const pair = mesh.triangle(slot, k).toVar();
        If(pair.x.greaterThanEqual(0), () => {
          const a = uint(pair.x),
            b = uint(pair.y),
            first = slot.toVar(),
            second = a.toVar(),
            third = b.toVar(),
            corner = uint(0).toVar();
          // All three incident nodes evaluate a face in the same cyclic order.
          // This makes each paired flux identical, not just algebraically equal.
          If(a.lessThan(slot).and(a.lessThan(b)), () => {
            first.assign(a);
            second.assign(b);
            third.assign(slot);
            corner.assign(2);
          });
          If(b.lessThan(slot).and(b.lessThan(a)), () => {
            first.assign(b);
            second.assign(slot);
            third.assign(a);
            corner.assign(1);
          });
          const p0 = mesh.position(first).toVar(),
            p1 = mesh.position(second).toVar(),
            p2 = mesh.position(third).toVar(),
            v0 = tangent(velocity(first), p0).toVar(),
            v1 = tangent(velocity(second), p1).toVar(),
            v2 = tangent(velocity(third), p2).toVar(),
            contribution = element(
              p0,
              p1,
              p2,
              v0,
              v1,
              v2,
              vec3(pressure(first), pressure(second), pressure(third)),
            ).toVar(),
            flux = contribution.element(uint(1)).toVar(),
            inflow = addFloatPair(vec2(flux.z, 0), vec2(flux.x.negate(), 0)).toVar();
          If(corner.equal(1), () => {
            inflow.assign(addFloatPair(vec2(flux.x, 0), vec2(flux.y.negate(), 0)));
          });
          If(corner.equal(2), () => {
            inflow.assign(addFloatPair(vec2(flux.y, 0), vec2(flux.z.negate(), 0)));
          });
          If(contribution.element(uint(2)).x.equal(1), () => {
            sum.xyz.addAssign(contribution.element(uint(0)));
            volume.assign(addFloatPair(volume, inflow));
          }).Else(() => {
            atomicMax(control.element(1), uint(1));
          });
        });
      }
      sum.w.assign(volume.x.add(volume.y));
      sum.xyz.assign(tangent(sum.xyz, center));
      If(sum.abs().lessThan(3.4028234e38).all().not(), () => {
        atomicMax(control.element(1), uint(1));
        sum.assign(vec4(0));
      });
    });
    output.element(slot).assign(sum);
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalPressureApply");
  const finish = Fn(() => {
    If(mesh.complete, () => {
      atomicStore(control.element(0), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimLocalPressureFinish");
  return {
    passes: [reset, apply, finish],
    attribute,
    controlAttribute,
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    complete: state.element(0).equal(1).and(state.element(1).equal(0)).and(mesh.complete),
    failed: state.element(1).notEqual(0).or(mesh.failed),
    force: (slot: Node) => read.element(slot).xyz,
    inflow: (slot: Node) => read.element(slot).w,
    dispose() {
      for (const pass of [reset, apply, finish]) pass.dispose();
    },
  };
}
