import { hexCellsEqual } from "@hello-terrain/hex/tsl";
import { Fn, If, Loop, bool, float, int, ivec2, max, min, storage, uint, vec3 } from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import type { MembraneRate } from "../behaviours/membraneMotion";
import { createPlateEdgeGeometry } from "../behaviours/plateEdgeGeometry";
import { PLATE_SIM_MAX_PLATES } from "../constants";
import type { World } from "../world";
import { createMaximumBound } from "./maximumBound";

/** GPU interval bound for held eight-mode motion. For a face of chord length l,
 * |integral(v.n ds)| <= l*(|omega|+||E||_F). The grid's largest dual perimeter
 * divided by cell solid angle therefore bounds every cell's outgoing fraction.
 * The existing monotone linear reconstruction is at most twice its nonnegative
 * cell column (the quadratic branch is capped at 1.5); dt*outflow<=1/2 keeps the
 * conservative remaining column nonnegative. This is a numerical stability
 * condition, not a physical rate clamp. A separate dt*||skew(omega)+E||_F<=1/4
 * condition enforces the trajectory polynomial's accuracy domain.
 *
 * Geometry is reduced once per world on GPU. Subsequent calls scan only the 48
 * motion slots. An invalid active field publishes zero time and a failure flag;
 * an inactive call retains the previous bound. Consumers must gate on !failed.
 * All source rates must remain fixed through the resulting material interval. */
export function createMembraneTimeStep(
  world: World,
  rate: (plate: Node) => MembraneRate,
  enabled: Node = bool(true),
) {
  const attribute = new StorageBufferAttribute(new Float32Array([0, 1, 0, 0]), 4),
    state = storage(attribute, "vec4", 1).element(0),
    face = createPlateEdgeGeometry(world.level);
  const perimeter = Fn(([slot]: [Node]) => {
    const cell = ivec2(
        int(slot.mod(world.width)).sub(world.n),
        int(slot.div(world.width)).sub(world.n),
      ),
      sum = float(0).toVar();
    If(hexCellsEqual(world.geometry.canonical(cell), cell), () => {
      Loop(6, ({ i }) => {
        const side = uint(i);
        const neighbor = world.geometry.neighbor(cell, int(side)).toVar();
        If(neighbor.z.equal(1), () => {
          const edge = face(slot.mul(6).add(side));
          sum.addAssign(edge.after.sub(edge.before).length());
        });
      });
    });
    return sum.mul(world.cellCount / (4 * Math.PI));
  }).setLayout({
    name: `plateSimMembranePerimeter${world.level}`,
    type: "float",
    inputs: [{ name: "slot", type: "uint" }],
  });
  const geometry = createMaximumBound(
    world.slotCount,
    enabled.and(state.z.equal(0)),
    (slot) => perimeter(slot),
    "plateSimMembranePerimeter",
  );
  const publish = Fn(() => {
    If(enabled, () => {
      state.x.assign(0);
      state.y.assign(0);
      If(geometry.failed.or(geometry.maximum.lessThanEqual(0)), () => {
        state.y.assign(1);
      }).Else(() => {
        state.z.assign(1);
        const speed = float(0).toVar(),
          matrixNorm = float(0).toVar();
        Loop(PLATE_SIM_MAX_PLATES, ({ i }) => {
          const motion = world.plates.element(uint(i).mul(3).add(1)).toVar();
          If(motion.w.greaterThan(0), () => {
            const rows = rate(uint(i)),
              mean = rows[0].x.add(rows[1].y).add(rows[2].z).div(3).toVar(),
              e = rows.map((row, k) =>
                row.sub(vec3(k === 0 ? mean : 0, k === 1 ? mean : 0, k === 2 ? mean : 0)).toVar(),
              ),
              strainSquared = e.reduce<Node>((s, row) => s.add(row.dot(row)), float(0)).toVar(),
              spinSquared = motion.xyz.dot(motion.xyz).toVar(),
              normSquared = spinSquared.mul(2).add(strainSquared).toVar();
            // Symmetric E is orthogonal to skew(omega), so this Frobenius norm
            // includes all eight modes without cancellation or a spectral fit.
            const valid = motion.xyz
              .equal(motion.xyz)
              .all()
              .and(rows[0].equal(rows[0]).all())
              .and(rows[1].equal(rows[1]).all())
              .and(rows[2].equal(rows[2]).all())
              .and(rows[0].y.equal(rows[1].x))
              .and(rows[0].z.equal(rows[2].x))
              .and(rows[1].z.equal(rows[2].y))
              .and(normSquared.greaterThanEqual(0))
              .and(normSquared.lessThan(3.4028234e38));
            If(valid, () => {
              speed.assign(max(speed, spinSquared.sqrt().add(strainSquared.sqrt())));
              matrixNorm.assign(max(matrixNorm, normSquared.sqrt()));
            }).Else(() => state.y.assign(1));
          });
        });
        If(state.y.equal(0), () => {
          // Eight binary ulps of relative guard cover accumulation/rounding in
          // the bound and consuming maps. No physical velocity is modified.
          const roundoff = 1 + 2 ** -20;
          state.x.assign(
            min(
              float(0.5 / roundoff).div(max(geometry.maximum.mul(speed), 1e-30)),
              float(0.25 / roundoff).div(max(matrixNorm, 1e-30)),
            ),
          );
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneTimeStepPublish");
  return {
    attribute,
    geometryAttribute: geometry.attribute,
    maximum: state.x,
    failed: state.y.notEqual(0),
    perimeter: geometry.maximum,
    passes: [...geometry.passes, publish],
    bytes: attribute.array.byteLength + geometry.bytes,
    dispose() {
      geometry.dispose();
      publish.dispose();
    },
  };
}
