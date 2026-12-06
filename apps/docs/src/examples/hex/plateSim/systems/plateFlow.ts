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
  max,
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

export type PlateFlowInputs = {
  cellCount: number;
  plateCount: number;
  /** Invalid cells return plate >= plateCount. All weights are nonnegative integers. */
  cell: (slot: Node) => { plate: Node; weight: Node; angularDrive: Node };
  /** Receives the equivalent angular mantle flow in rad/Myr. */
  write: (plate: Node, flow: Node) => void;
};

/**
 * Project a basal velocity field onto each plate's rotational force balance.
 * angularDrive = r cross u / R, where u is km/Myr and R is the plate radius
 * in km. The scalar spherical drag approximation is (2/3) weighted area;
 * equal cell area cancels in the quotient. This builder does not evolve u.
 *
 * Workgroup integer sums avoid contended per-cell global atomics. Each input
 * component is rounded at 1e-9 rad/Myr; deterministic signed 64-bit sums retain
 * reset/repeat reproducibility. Out-of-range/nonfinite contributions fail the
 * transaction and leave the previous flow untouched. Run reset/sample/publish
 * together behind a GPU phase gate, never selected by readback.
 */
export function createPlateFlow(inputs: PlateFlowInputs) {
  const { cellCount, plateCount } = inputs;
  if (
    !Number.isSafeInteger(cellCount) ||
    cellCount < 1 ||
    !Number.isInteger(plateCount) ||
    plateCount < 1 ||
    plateCount > 48
  )
    throw new Error("Invalid plate flow projection dimensions");
  const attribute = new StorageBufferAttribute(new Uint32Array(plateCount * 8 + 1), 1);
  const sums = storage(attribute, "uint", attribute.array.length).toAtomic();
  const read = storage(attribute, "uint", attribute.array.length);
  const error = read.element(plateCount * 8);
  const reset = Fn(() => {
    atomicStore(sums.element(uint(instanceIndex)), uint(0));
  })()
    .compute(plateCount * 8 + 1)
    .setName("plateSimFlowReset");
  const sample = Fn(() => {
    const lane = uint(localId.x),
      group = uint(workgroupId.x);
    // Three two-word sums and two words for the global total weight.
    const shared = workgroupArray("uint", plateCount * 8);
    // Three r186 supports workgroup atomics; its published typings omit this flag.
    (shared as typeof shared & { isAtomic: boolean }).isAtomic = true;
    for (let offset = 0; offset < plateCount * 8; offset += 64) {
      const word = lane.add(offset);
      If(word.lessThan(plateCount * 8), () => {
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
          const weight = float(cell.weight).toVar();
          const value = cell.angularDrive.mul(weight).toVar();
          const valid = max(value.abs().x, value.abs().y, value.abs().z)
            .lessThanEqual(2)
            .and(value.equal(value).all())
            .and(weight.greaterThanEqual(0))
            .and(weight.lessThanEqual(1024))
            .and(weight.equal(round(weight)));
          If(valid, () => {
            for (const [k, component] of [value.x, value.y, value.z].entries())
              addSignedInteger(shared, plate.mul(8).add(k * 2), int(round(component.mul(1e9))));
            atomicAdd(shared.element(plate.mul(8).add(6)), uint(weight));
          }).Else(() => atomicMax(sums.element(plateCount * 8), uint(1)));
        });
      });
    }
    workgroupBarrier();
    If(lane.lessThan(plateCount), () => {
      const base = lane.mul(8),
        weight = atomicLoad(shared.element(base.add(6))).toVar();
      If(weight.greaterThan(0), () => {
        for (let k = 0; k < 3; k++) {
          // Capture atomic return values before passing them through a helper;
          // otherwise TSL may emit a standalone load and substitute zero.
          const low = atomicLoad(shared.element(base.add(k * 2))).toVar();
          const high = atomicLoad(shared.element(base.add(k * 2 + 1))).toVar();
          addWideInteger(sums, base.add(k * 2), low, high);
        }
        addWideInteger(sums, base.add(6), weight, uint(0));
      });
    });
  })()
    .compute(Math.ceil(cellCount / 256) * 64, [64])
    .setName("plateSimFlowSample");
  const publish = Fn(() => {
    If(error.equal(0), () => {
      const plate = uint(instanceIndex),
        base = plate.mul(8);
      const weight = float(read.element(base.add(7)))
        .mul(4294967296)
        .add(float(read.element(base.add(6))))
        .toVar();
      const flow = vec3(0).toVar();
      If(weight.greaterThan(0), () => {
        const components = Array.from({ length: 3 }, (_, k) =>
          signedIntegerToFloat(
            read.element(base.add(k * 2)).toVar(),
            read.element(base.add(k * 2 + 1)).toVar(),
          ),
        );
        flow.assign(
          vec3(components[0], components[1], components[2])
            .mul(1e-9)
            .div(weight.mul(2 / 3)),
        );
      });
      inputs.write(plate, flow);
    });
  })()
    .compute(plateCount)
    .setName("plateSimFlowPublish");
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
