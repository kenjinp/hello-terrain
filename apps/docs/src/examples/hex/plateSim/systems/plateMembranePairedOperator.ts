import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  cross,
  float,
  instanceIndex,
  mat3,
  mat4,
  normalize,
  select,
  storage,
  uint,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { addFloatPair, divideFloatPairs, multiplyFloatPair } from "../behaviours/pairedFloat";
import { triangleMembranePaired } from "../behaviours/triangleMembranePaired";
import type { createPlateTriangleMesh } from "./plateTriangleMesh";

/** Numerical coordinates only: use the least-aligned Cartesian axis to form
 * two well-conditioned tangents. The choice introduces no force or physics. */
export function plateTangentFrame(position: Node) {
  const a = position.abs().toVar(),
    axis = select(
      a.x.lessThanEqual(a.y).and(a.x.lessThanEqual(a.z)),
      vec3(1, 0, 0),
      select(a.y.lessThanEqual(a.z), vec3(0, 1, 0), vec3(0, 0, 1)),
    ).toVar(),
    t = normalize(cross(axis, position)).toVar(),
    u = normalize(cross(position, t)).toVar();
  return { t, u };
}

/** Local membrane action in two tangent coordinates, with float-pair fields.
 * Velocity is packed (x_high,x_low,y_high,y_low). Output action uses the same
 * coordinates and pairing. The two-coordinate space removes the radial null
 * direction without inserting a penalty or artificial physical resistance.
 * Each face uses one canonical ordering, B/transpose(B) share coefficients,
 * and basal drag is a nonnegative lumped-area action in the same world frame.
 * All coefficients/geometry stay fixed for a solve; outputs are scratch until
 * complete. This applies a matrix, not an equilibrium or material update. */
export function createPlateMembranePairedOperator(options: {
  mesh: ReturnType<typeof createPlateTriangleMesh>;
  velocity: (slot: Node) => Node;
  etaH: (a: Node, b: Node, c: Node) => Node;
  basal: (slot: Node) => Node;
  /** Skip diagnostic power in force solves; the physical action is identical. */
  calculatePower?: boolean;
}) {
  const { mesh, velocity, etaH, basal } = options,
    calculatePower = options.calculatePower ?? true,
    rows = calculatePower ? 3 : 2,
    axes = ["x", "y", "z"] as const,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * rows * 2), 2),
    output = storage(attribute, "vec2", mesh.slots * rows),
    read = storage(attribute, "vec2", mesh.slots * rows).toReadOnly(),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly();
  const frame = Fn(([p]: Node[]) => {
    const { t, u } = plateTangentFrame(p);
    return mat3(t, u, p);
  }).setLayout({
    name: "plateSimLocalTangentFrame",
    type: "mat3",
    inputs: [{ name: "p", type: "vec3" }],
  });
  const worldVelocity = (slot: Node, p: Node) => {
    const basis = frame(p).toVar(),
      t = basis.element(uint(0)).toVar(),
      u = basis.element(uint(1)).toVar(),
      v = velocity(slot).toVar(),
      components = axes.map((axis) =>
        addFloatPair(multiplyFloatPair(v.xy, t[axis]), multiplyFloatPair(v.zw, u[axis])).toVar(),
      );
    return {
      components,
      high: vec3(components[0].x, components[1].x, components[2].x),
      low: vec3(components[0].y, components[1].y, components[2].y),
      t,
      u,
    };
  };
  const element = Fn(([p0, p1, p2, h0, h1, h2, l0, l1, l2, weight]: Node[]) => {
    const r = triangleMembranePaired(
      [p0, p1, p2],
      [h0, h1, h2],
      [l0, l1, l2],
      weight,
      calculatePower,
    );
    return mat4(
      vec4(r.actionHigh[1], r.power.x),
      vec4(r.actionLow[1], r.power.y),
      vec4(r.actionHigh[2], r.area),
      vec4(r.actionLow[2], r.valid),
    );
  }).setLayout({
    name: "plateSimPairedTriangleAction",
    type: "mat4",
    inputs: [
      ...["p0", "p1", "p2", "h0", "h1", "h2", "l0", "l1", "l2"].map((name) => ({
        name,
        type: "vec3",
      })),
      { name: "weight", type: "float" },
    ],
  });
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimPairedMembraneReset");
  const apply = Fn(() => {
    const slot = uint(instanceIndex),
      at = slot.mul(rows),
      force = axes.map(() => vec2(0).toVar()),
      power = vec2(0).toVar(),
      mass = float(0).toVar();
    for (let k = 0; k < rows; k++) output.element(at.add(k)).assign(vec2(0));
    If(mesh.complete.and(mesh.active(slot)), () => {
      const center = mesh.position(slot).toVar(),
        central = worldVelocity(slot, center);
      for (let k = 0; k < 6; k++) {
        const pair = mesh.triangle(slot, k).toVar();
        If(pair.x.greaterThanEqual(0), () => {
          const a = uint(pair.x),
            b = uint(pair.y),
            first = slot.toVar(),
            second = a.toVar(),
            third = b.toVar(),
            corner = uint(0).toVar();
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
            v0 = worldVelocity(first, p0),
            v1 = worldVelocity(second, p1),
            v2 = worldVelocity(third, p2),
            r = element(
              p0,
              p1,
              p2,
              v0.high,
              v1.high,
              v2.high,
              v0.low,
              v1.low,
              v2.low,
              etaH(first, second, third),
            ).toVar(),
            firstHigh = r.element(uint(0)).toVar(),
            firstLow = r.element(uint(1)).toVar(),
            secondHigh = r.element(uint(2)).toVar(),
            secondLow = r.element(uint(3)).toVar();
          If(secondLow.w.equal(1), () => {
            for (let j = 0; j < 3; j++) {
              const axis = axes[j],
                one = vec2(firstHigh[axis], firstLow[axis]),
                two = vec2(secondHigh[axis], secondLow[axis]),
                contribution = addFloatPair(one, two).negate().toVar();
              If(corner.equal(1), () => {
                contribution.assign(one);
              });
              If(corner.equal(2), () => {
                contribution.assign(two);
              });
              force[j].assign(addFloatPair(force[j], contribution));
            }
            if (calculatePower)
              power.assign(
                addFloatPair(power, divideFloatPairs(vec2(firstHigh.w, firstLow.w), vec2(3, 0))),
              );
            mass.addAssign(secondHigh.w.div(3));
          }).Else(() => {
            atomicMax(control.element(1), uint(1));
          });
        });
      }
      const drag = basal(slot).toVar(),
        valid = drag.greaterThanEqual(0).and(drag.lessThan(3.4028234e38)).toVar(),
        x = vec2(0).toVar(),
        y = vec2(0).toVar();
      If(valid, () => {
        for (let j = 0; j < 3; j++) {
          const resistance = multiplyFloatPair(central.components[j], drag.mul(mass)).toVar();
          force[j].assign(addFloatPair(force[j], resistance));
          // v dot drag*v, retaining both words in the velocity factor.
          if (calculatePower)
            power.assign(
              addFloatPair(
                power,
                addFloatPair(
                  multiplyFloatPair(resistance, central.components[j].x),
                  multiplyFloatPair(resistance, central.components[j].y),
                ),
              ),
            );
          x.assign(addFloatPair(x, multiplyFloatPair(force[j], central.t[axes[j]])));
          y.assign(addFloatPair(y, multiplyFloatPair(force[j], central.u[axes[j]])));
        }
      });
      for (const value of [x, y, power]) valid.andAssign(value.abs().lessThan(3.4028234e38).all());
      If(valid, () => {
        output.element(at).assign(x);
        output.element(at.add(1)).assign(y);
        if (calculatePower) output.element(at.add(2)).assign(power);
      }).Else(() => {
        atomicMax(control.element(1), uint(1));
      });
    });
  })()
    .compute(mesh.slots)
    .setName(calculatePower ? "plateSimPairedMembraneApply" : "plateSimPairedMembraneAction");
  const finish = Fn(() => {
    If(mesh.complete, () => {
      atomicStore(control.element(0), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimPairedMembraneFinish");
  return {
    passes: [reset, apply, finish],
    attribute,
    controlAttribute,
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    complete: state.element(0).equal(1).and(state.element(1).equal(0)).and(mesh.complete),
    failed: state.element(1).notEqual(0).or(mesh.failed),
    action: (slot: Node) => vec4(read.element(slot.mul(rows)), read.element(slot.mul(rows).add(1))),
    power: (slot: Node) => (calculatePower ? read.element(slot.mul(rows).add(2)) : vec2(0)),
    dispose() {
      for (const pass of [reset, apply, finish]) pass.dispose();
    },
  };
}
