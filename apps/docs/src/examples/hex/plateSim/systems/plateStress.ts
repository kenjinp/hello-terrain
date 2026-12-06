import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicMax,
  atomicStore,
  float,
  int,
  instanceIndex,
  localId,
  round,
  storage,
  uint,
  vec3,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { addSignedInteger, addWideInteger, signedIntegerToFloat } from "../behaviours/signedSum";

export type PlateStressInputs = {
  cellCount: number;
  plateCount: number;
  radiusKm: number;
  /** Equal-area samples; plate >= plateCount excludes a sample.
   * position is Cartesian position / radius, not necessarily a unit vector.
   * tractionPa is force per surface area, including any boundary-force density.
   * All force contributions must be supplied for a complete stress estimate. */
  cell: (slot: Node) => { plate: Node; position: Node; tractionPa: Node };
  write: (plate: Node, center: Node, count: Node, stressRows: [Node, Node, Node]) => void;
};

/**
 * Area-mean membrane stress resultant from the first moment of applied force:
 * N = R <sym((r-<r>) tensor traction)> (N/m).
 * Integrating div(N)+traction=0 against position gives this identity for a flat
 * membrane with zero boundary traction. Supply boundary forces in tractionPa
 * for other boundaries. Centering removes a uniform translation force.
 *
 * On a spherical plate the chord/tangent construction is a reduced local-plane
 * approximation, not a solved shell stress field. It does not resolve local
 * concentrations or bending, and must not be represented as such by consumers.
 *
 * Signed two-word moments use 1e-7 position and 1e-2 Pa traction quanta. All
 * samples are accumulated before publication; invalid contributions retain
 * prior outputs. Workgroup barriers require unconditional/indirect dispatch.
 */
export function createPlateStress(inputs: PlateStressInputs) {
  const { cellCount, plateCount, radiusKm } = inputs;
  if (
    !Number.isSafeInteger(cellCount) ||
    cellCount < 1 ||
    !Number.isInteger(plateCount) ||
    plateCount < 1 ||
    plateCount > 48 ||
    !Number.isFinite(radiusKm) ||
    radiusKm <= 0
  )
    throw new Error("Invalid plate stress dimensions");
  // center[3], traction[3], symmetric raw moment[6], count[1], all wide.
  const words = 26,
    components = 12;
  const attribute = new StorageBufferAttribute(new Uint32Array(plateCount * words + 1), 1);
  const sums = storage(attribute, "uint", attribute.array.length).toAtomic();
  const read = storage(attribute, "uint", attribute.array.length);
  const error = read.element(plateCount * words);
  const reset = Fn(() => {
    atomicStore(sums.element(uint(instanceIndex)), uint(0));
  })()
    .compute(attribute.array.length)
    .setName("plateSimStressReset");
  const sample = Fn(() => {
    const lane = uint(localId.x),
      group = uint(workgroupId.x);
    const shared = workgroupArray("uint", plateCount * words);
    (shared as typeof shared & { isAtomic: boolean }).isAtomic = true;
    for (let offset = 0; offset < plateCount * words; offset += 64) {
      const word = lane.add(offset);
      If(word.lessThan(plateCount * words), () => {
        atomicStore(shared.element(word), uint(0));
      });
    }
    workgroupBarrier();
    for (let item = 0; item < 4; item++) {
      const slot = group
        .mul(256)
        .add(lane)
        .add(item * 64);
      If(slot.lessThan(cellCount), () => {
        const cell = inputs.cell(slot),
          plate = uint(cell.plate).toVar();
        If(plate.lessThan(plateCount), () => {
          const r = cell.position.toVar(),
            f = cell.tractionPa.toVar();
          const values = [
            r.x,
            r.y,
            r.z,
            f.x,
            f.y,
            f.z,
            r.x.mul(f.x),
            r.y.mul(f.y),
            r.z.mul(f.z),
            r.x.mul(f.y).add(r.y.mul(f.x)).mul(0.5),
            r.x.mul(f.z).add(r.z.mul(f.x)).mul(0.5),
            r.y.mul(f.z).add(r.z.mul(f.y)).mul(0.5),
          ].map((v, k) => v.mul(k < 3 ? 1e7 : 1e2).toVar());
          const valid = values.reduce(
            (ok, v) => ok.and(v.abs().lessThanEqual(2e9)).and(v.equal(v)),
            uint(1).equal(1),
          );
          If(valid, () => {
            for (const [k, value] of values.entries())
              addSignedInteger(shared, plate.mul(words).add(k * 2), int(round(value)));
            atomicAdd(shared.element(plate.mul(words).add(24)), uint(1));
          }).Else(() => {
            atomicMax(sums.element(plateCount * words), uint(1));
          });
        });
      });
    }
    workgroupBarrier();
    If(lane.lessThan(plateCount), () => {
      const base = lane.mul(words),
        count = atomicLoad(shared.element(base.add(24))).toVar();
      If(count.greaterThan(0), () => {
        for (let k = 0; k < components; k++) {
          const low = atomicLoad(shared.element(base.add(k * 2))).toVar();
          const high = atomicLoad(shared.element(base.add(k * 2 + 1))).toVar();
          addWideInteger(sums, base.add(k * 2), low, high);
        }
        addWideInteger(sums, base.add(24), count, uint(0));
      });
    });
  })()
    .compute(Math.ceil(cellCount / 256) * 64, [64])
    .setName("plateSimStressSample");
  const publish = Fn(() => {
    If(error.equal(0), () => {
      const plate = uint(instanceIndex),
        base = plate.mul(words);
      const count = float(read.element(base.add(25)))
        .mul(4294967296)
        .add(float(read.element(base.add(24))))
        .toVar();
      const center = vec3(0).toVar(),
        diagonal = vec3(0).toVar(),
        off = vec3(0).toVar();
      If(count.greaterThan(0), () => {
        const values = Array.from({ length: components }, (_, k) =>
          signedIntegerToFloat(
            read.element(base.add(k * 2)).toVar(),
            read.element(base.add(k * 2 + 1)).toVar(),
          )
            .mul(k < 3 ? 1e-7 : 1e-2)
            .div(count)
            .toVar(),
        );
        center.assign(vec3(values[0], values[1], values[2]));
        const force = vec3(values[3], values[4], values[5]);
        diagonal.assign(
          vec3(values[6], values[7], values[8])
            .sub(center.mul(force))
            .mul(radiusKm * 1000),
        );
        off.assign(
          vec3(values[9], values[10], values[11])
            .sub(
              vec3(
                center.x.mul(force.y).add(center.y.mul(force.x)),
                center.x.mul(force.z).add(center.z.mul(force.x)),
                center.y.mul(force.z).add(center.z.mul(force.y)),
              ).mul(0.5),
            )
            .mul(radiusKm * 1000),
        );
      });
      inputs.write(plate, center, count, [
        vec3(diagonal.x, off.x, off.y),
        vec3(off.x, diagonal.y, off.z),
        vec3(off.y, off.z, diagonal.z),
      ]);
    });
  })()
    .compute(plateCount)
    .setName("plateSimStressPublish");
  return {
    attribute,
    passes: [reset, sample, publish],
    failed: error.notEqual(0),
    bytes: attribute.array.byteLength,
    dispose() {
      for (const pass of [reset, sample, publish]) pass.dispose();
    },
  };
}
