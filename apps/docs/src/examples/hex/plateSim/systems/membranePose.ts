import {
  Fn,
  If,
  atomicMax,
  atomicStore,
  instanceIndex,
  storage,
  uint,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { membraneRelativeFlowMap, type MembraneRate } from "../behaviours/membraneMotion";
import { rotateRigidPlate } from "../behaviours/rigidRotation";
import { turn, turnBack } from "../crust";

export type MembranePoseInputs = {
  count: number;
  rotation: (plate: Node) => Node;
  spin: (plate: Node) => Node;
  rate: (plate: Node) => MembraneRate;
  active: (plate: Node) => Node;
  years: Node;
  /** Caller-owned row storage for the old-rest -> new-rest increment.
   * Apply normalize(rest + restIncrement*rest); do not round it into I+delta.
   * No pose or map is written when any active input fails validation. */
  write: (plate: Node, rotation: Node, restIncrement: MembraneRate) => void;
};

/** Prepare all held-velocity maps, then publish all poses/maps together.
 * Old rest coordinates map to world by R_old; after a physical exponential
 * step they map into the updated rigid frame by R_new^-1*M*R_old. We store its
 * increment from identity as R_new^-1*(M-R_step)*R_old, computing M-R_step
 * directly to preserve weak deformation and exact zero strain in rigid motion.
 * Material
 * positions therefore follow rotation and deformation in the same interval,
 * without a first-order split or an extra column-thickness rescale.
 *
 * The caller owns time-step selection and must gate subsequent movement on
 * !failed. The map's ||dt*A||_F<=1/4 accuracy condition and unit-pose condition
 * are checked on GPU. Invalid work preserves all previous published poses. */
export function createMembranePose(inputs: MembranePoseInputs) {
  const { count } = inputs;
  if (!Number.isInteger(count) || count < 1 || count > 48)
    throw new Error("Membrane pose supports 1 through 48 plates");
  // Proposed pose plus three material-coordinate map rows per plate.
  const attribute = new StorageBufferAttribute(new Float32Array(count * 16), 4),
    scratch = storage(attribute, "vec4", count * 4),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(1), 1),
    counter = storage(controlAttribute, "uint", 1).toAtomic(),
    control = storage(controlAttribute, "uint", 1).toReadOnly();
  const reset = Fn(() => {
    atomicStore(counter.element(0), uint(0));
  })()
    .compute(1)
    .setName("plateSimMembranePoseReset");
  const prepare = Fn(() => {
    const plate = uint(instanceIndex),
      base = plate.mul(4);
    If(inputs.active(plate), () => {
      const previous = inputs.rotation(plate).toVar(),
        spin = inputs.spin(plate).toVar(),
        map = membraneRelativeFlowMap(spin, inputs.rate(plate), inputs.years),
        next = previous.toVar();
      If(inputs.years.greaterThan(0), () =>
        next.assign(rotateRigidPlate(previous, spin, inputs.years)),
      );
      const valid = map.valid
        .and(previous.dot(previous).sub(1).abs().lessThan(1e-5))
        .and(inputs.years.greaterThanEqual(0))
        .and(next.equal(next).all());
      If(valid, () => {
        const columns = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)].map((axis) => {
          const oldWorld = turn(previous, axis).toVar(),
            moved = vec3(
              map.rows[0].dot(oldWorld),
              map.rows[1].dot(oldWorld),
              map.rows[2].dot(oldWorld),
            ).toVar();
          return turnBack(next, moved).toVar();
        });
        scratch.element(base).assign(next);
        for (const [row, axis] of (["x", "y", "z"] as const).entries())
          scratch
            .element(base.add(row + 1))
            .assign(vec4(columns[0][axis], columns[1][axis], columns[2][axis], 0));
      }).Else(() => atomicMax(counter.element(0), uint(1)));
    }).Else(() => {
      // Inactive source slots may be uninitialized. Their outputs are never
      // read or published, and do not invalidate active physical material.
      scratch.element(base).assign(vec4(0));
    });
  })()
    .compute(count)
    .setName("plateSimMembranePosePrepare");
  const publish = Fn(() => {
    const plate = uint(instanceIndex),
      base = plate.mul(4);
    If(control.element(0).equal(0).and(inputs.active(plate)), () => {
      inputs.write(plate, scratch.element(base), [
        scratch.element(base.add(1)).xyz,
        scratch.element(base.add(2)).xyz,
        scratch.element(base.add(3)).xyz,
      ]);
    });
  })()
    .compute(count)
    .setName("plateSimMembranePosePublish");
  return {
    passes: [reset, prepare, publish],
    attribute,
    controlAttribute,
    failed: control.element(0).notEqual(0),
    bytes: attribute.array.byteLength + controlAttribute.array.byteLength,
    run(renderer: WebGPURenderer) {
      renderer.compute([reset, prepare, publish] as never);
    },
    dispose() {
      for (const pass of [reset, prepare, publish]) pass.dispose();
    },
  };
}
