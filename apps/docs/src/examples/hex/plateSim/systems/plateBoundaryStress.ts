import { Fn, If, atomicStore, float, instanceIndex, storage, uint, vec3 } from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { accumulateForceMoment } from "../behaviours/forceMoment";
import { signedIntegerToFloat } from "../behaviours/signedSum";

export type PlateBoundaryStressInputs = {
  count: number;
  /** Upper bound on point contributions between resets, including both ends
   * of internal force pairs. Used to guarantee signed-wide accumulation bounds. */
  maximumContributions: number;
  /** Optional shared movement/census binding. The range must be exclusively owned. */
  counterAttribute?: StorageBufferAttribute;
  wordOffset?: number;
};

/** Reset -> caller accumulates point forces -> consume stress moments.
 * These are external force moments only. They add to an area-force reduction;
 * neither component alone is a full plate stress solution. No readback selects
 * accumulation, completion or reset in a live adapter. */
export function createPlateBoundaryStress(inputs: PlateBoundaryStressInputs) {
  const { count, maximumContributions } = inputs,
    offset = inputs.wordOffset ?? 0;
  const words = count * 18 + 1;
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 48 ||
    !Number.isSafeInteger(maximumContributions) ||
    maximumContributions < 1 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw new Error("Invalid boundary stress dimensions");
  const attribute =
    inputs.counterAttribute ?? new StorageBufferAttribute(new Uint32Array(offset + words), 1);
  if (!(attribute.array instanceof Uint32Array) || attribute.array.length < offset + words)
    throw new Error("Boundary stress counter range is unavailable");
  const counter = storage(attribute, "uint", attribute.array.length).toAtomic();
  const read = storage(attribute, "uint", attribute.array.length);
  const error = uint(offset + count * 18);
  const reset = Fn(() => {
    atomicStore(counter.element(uint(instanceIndex).add(offset)), uint(0));
  })()
    .compute(words)
    .setName("plateSimBoundaryStressReset");
  return {
    attribute,
    reset,
    failed: read.element(error).notEqual(0),
    bytes: words * 4,
    add(plate: Node, position: Node, forceN: Node) {
      If(plate.lessThan(count), () =>
        accumulateForceMoment(
          counter,
          uint(offset).add(plate.mul(18)),
          error,
          position,
          forceN,
          maximumContributions,
        ),
      );
    },
    /** radius in km, physical area in km², center is the mean position/radius. */
    stress(plate: Node, center: Node, areaKm2: Node, radiusKm: number): [Node, Node, Node] {
      const base = uint(offset).add(plate.mul(18));
      const values = Array.from({ length: 9 }, (_, k) =>
        signedIntegerToFloat(
          read.element(base.add(k * 2)).toVar(),
          read.element(base.add(k * 2 + 1)).toVar(),
        ).toVar(),
      );
      const factor = float(radiusKm * 1e5)
        .div(areaKm2)
        .toVar(); // 1e8 N * Rkm*1e3 / (Akm²*1e6)
      const force = vec3(values[0], values[1], values[2]);
      const diagonal = vec3(values[3], values[4], values[5])
        .sub(center.mul(force))
        .mul(factor)
        .toVar();
      const off = vec3(values[6], values[7], values[8])
        .sub(
          vec3(
            center.x.mul(force.y).add(center.y.mul(force.x)),
            center.x.mul(force.z).add(center.z.mul(force.x)),
            center.y.mul(force.z).add(center.z.mul(force.y)),
          ).mul(0.5),
        )
        .mul(factor)
        .toVar();
      return [
        vec3(diagonal.x, off.x, off.y),
        vec3(off.x, diagonal.y, off.z),
        vec3(off.y, off.z, diagonal.z),
      ];
    },
    dispose() {
      reset.dispose();
    },
  };
}
