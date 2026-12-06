import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicMax,
  atomicStore,
  float,
  instanceIndex,
  localId,
  select,
  storage,
  uint,
  vec3,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import { membraneCapPairProducts, membraneCapWeights } from "../behaviours/membraneCap";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { addWideFloat, wideIntegerToFloatPair } from "../behaviours/wideFloat";
import { addWideInteger } from "../behaviours/signedSum";

export type MembraneProjectionInputs = {
  cellCount: number;
  plateCount: number;
  cellSolidAngle: number;
  /** Nondimensional coefficient bounds used only to scale integer sums.
   * No clamping occurs. Invalid samples fail and preserve prior publication. */
  maximumBasal: number;
  maximumMembrane: number;
  /** Plate >= plateCount denotes an unused/folded slot. Coefficients are
   * nonnegative. With resistance normalized by eta_a/h*R^2, basal is the
   * relative drag and membrane is 2*eta_l*H/(eta_a/h*R^2), in consistent SI. */
  cell: (slot: Node) => { plate: Node; position: Node; basal: Node; membrane: Node };
};

/** Integrate finite-cell basal and viscous-sheet resistance for eight modes.
 * Per-plate outputs are means (sum divided by occupied cell count), appropriate
 * for symmetric area scaling of a coupled system: x'=sqrt(N)*x. Cross-plate
 * blocks then require division by sqrt(N_i*N_j). This builder assembles only
 * diagonal cell terms; boundary tractions, force drives and publication of
 * physical motion belong to the coupled transaction, not this projection.
 *
 * Thirty-six matrix entries use the y dispatch dimension. Workgroups sum256
 * cells into exact two-word counters before global addition, bounding atomics
 * and avoiding a gigantic unrolled matrix shader. Both float components are
 * quantized separately at Q60 after power-of-two normalization. */
export function createMembraneProjection(inputs: MembraneProjectionInputs) {
  const { cellCount, plateCount, maximumBasal, maximumMembrane } = inputs;
  if (
    !Number.isSafeInteger(cellCount) ||
    cellCount < 1 ||
    Math.ceil(cellCount / 256) > 65535 ||
    !Number.isInteger(plateCount) ||
    plateCount < 1 ||
    plateCount > 48 ||
    !Number.isFinite(maximumBasal) ||
    maximumBasal < 0 ||
    !Number.isFinite(maximumMembrane) ||
    maximumMembrane < 0 ||
    maximumBasal + maximumMembrane <= 0
  )
    throw new Error("Invalid membrane projection dimensions or coefficient bounds");
  const weights = membraneCapWeights(inputs.cellSolidAngle);
  // Unit Frobenius modes have basal self product <=1 and membrane <=9.
  // A conservative bound also covers the accepted float unit-vector error.
  const scale = 2 ** Math.ceil(Math.log2(2 * maximumBasal + 16 * maximumMembrane));
  if (!Number.isFinite(scale) || scale < 1e-20 || scale > 1e20)
    throw new Error("Membrane projection coefficients need nondimensionalization");
  const countOffset = plateCount * 36 * 4,
    errorOffset = countOffset + plateCount,
    cursorOffset = errorOffset + 1,
    phaseOffset = errorOffset + 2;
  const tileCount = Math.ceil(cellCount / 256),
    tilesPerBatch = Math.min(tileCount, 128);
  const batches = Math.ceil(tileCount / tilesPerBatch);
  const counterAttribute = new StorageBufferAttribute(new Uint32Array(phaseOffset + 1), 1);
  const counters = storage(counterAttribute, "uint", phaseOffset + 1).toAtomic();
  const counts = storage(counterAttribute, "uint", phaseOffset + 1).toReadOnly();
  const attribute = new StorageBufferAttribute(new Float32Array(plateCount * 128 * 2), 2);
  const output = storage(attribute, "vec2", plateCount * 128);
  const block = (plate: Node, row: Node, col: Node, basal = false) =>
    output.element(
      plate
        .mul(128)
        .add(basal ? 64 : 0)
        .add(row.mul(8))
        .add(col),
    );
  const error = counts.element(errorOffset);
  const readCell = (slot: Node) => {
    const cell = inputs.cell(slot);
    return {
      plate: uint(cell.plate).toVar(),
      position: cell.position.toVar(),
      basal: cell.basal.toVar(),
      membrane: cell.membrane.toVar(),
    };
  };
  const reset = Fn(() => {
    const index = uint(instanceIndex);
    atomicStore(counters.element(index), select(index.equal(phaseOffset), uint(1), uint(0)));
  })()
    .compute(phaseOffset + 1)
    .setName("plateSimMembraneProjectionReset");
  const valid = (cell: ReturnType<MembraneProjectionInputs["cell"]>) =>
    cell.position
      .dot(cell.position)
      .sub(1)
      .abs()
      .lessThan(1e-4)
      .and(cell.basal.greaterThanEqual(0))
      .and(cell.basal.lessThanEqual(maximumBasal))
      .and(cell.membrane.greaterThanEqual(0))
      .and(cell.membrane.lessThanEqual(maximumMembrane));
  const count = Fn(() => {
    for (let k = 0; k < 4; k++) {
      const slot = uint(instanceIndex).mul(4).add(k);
      If(slot.lessThan(cellCount), () => {
        const cell = readCell(slot),
          plate = uint(cell.plate).toVar();
        If(plate.lessThan(plateCount), () => {
          If(valid(cell), () => atomicAdd(counters.element(plate.add(countOffset)), uint(1))).Else(
            () => atomicMax(counters.element(errorOffset), uint(1)),
          );
        });
      });
    }
  })()
    .compute(Math.ceil(cellCount / 4))
    .setName("plateSimMembraneProjectionCount");
  const mode = (index: Node) => {
    // Hoist this shared expression before all per-cell branches. Otherwise TSL
    // can cache it at its first conditional use; a folded/unused first slot then
    // leaves later valid slots with an uninitialized rotation mode.
    const rotation = vec3(
      float(index.equal(0)),
      float(index.equal(1)),
      float(index.equal(2)),
    ).toVar();
    const rate: [Node, Node, Node] = [vec3(0).toVar(), vec3(0).toVar(), vec3(0).toVar()];
    for (let k = 0; k < 5; k++) {
      const basis = sphericalMembraneBasis(k);
      for (let row = 0; row < 3; row++)
        rate[row].addAssign(
          select(index.equal(k + 3), vec3(basis[row][0], basis[row][1], basis[row][2]), vec3(0)),
        );
    }
    return { rotation, rate };
  };
  const sample = Fn(() => {
    const cursor = atomicLoad(counters.element(cursorOffset)).toVar();
    const phase = atomicLoad(counters.element(phaseOffset)).toVar();
    const failure = atomicLoad(counters.element(errorOffset)).toVar();
    const active = phase.equal(1).and(failure.equal(0)).toVar();
    const lane = uint(localId.x),
      tile = uint(workgroupId.x).add(cursor),
      pair = uint(workgroupId.y);
    const row = uint(0).toVar();
    for (let k = 1; k < 8; k++) If(pair.greaterThanEqual((k * (k + 1)) / 2), () => row.assign(k));
    const col = pair.sub(row.mul(row.add(1)).div(2)).toVar();
    const first = mode(row),
      second = mode(col);
    const shared = workgroupArray("uint", plateCount * 4);
    (shared as typeof shared & { isAtomic: boolean }).isAtomic = true;
    for (let k = 0; k < plateCount * 4; k += 64) {
      const word = lane.add(k);
      If(word.lessThan(plateCount * 4), () => {
        atomicStore(shared.element(word), uint(0));
      });
    }
    workgroupBarrier();
    for (let k = 0; k < 4; k++) {
      const slot = tile
        .mul(256)
        .add(lane)
        .add(k * 64);
      If(active.and(slot.lessThan(cellCount)), () => {
        const cell = readCell(slot),
          plate = uint(cell.plate).toVar();
        If(plate.lessThan(plateCount).and(valid(cell)), () => {
          const occupied = atomicLoad(counters.element(plate.add(countOffset))).toVar();
          const inverse = float(1 / scale)
            .div(float(occupied))
            .toVar();
          const product = membraneCapPairProducts(cell.position, first, second, weights);
          const basal = multiplyFloatPair(product.basal, cell.basal).toVar();
          const total = addFloatPair(
            basal,
            multiplyFloatPair(product.membrane, cell.membrane),
          ).toVar();
          for (const [offset, term] of [
            [0, total],
            [2, basal],
          ] as [number, Node][]) {
            const scaled = multiplyFloatPair(term, inverse).toVar();
            const lowValid = addWideFloat(shared, plate.mul(4).add(offset), scaled.x, 60);
            const highValid = addWideFloat(shared, plate.mul(4).add(offset), scaled.y, 60);
            If(lowValid.and(highValid).not(), () =>
              atomicMax(counters.element(errorOffset), uint(2)),
            );
          }
        });
      });
    }
    workgroupBarrier();
    If(lane.lessThan(plateCount), () => {
      for (const offset of [0, 2]) {
        const low = atomicLoad(shared.element(lane.mul(4).add(offset))).toVar();
        const high = atomicLoad(shared.element(lane.mul(4).add(offset + 1))).toVar();
        If(low.notEqual(0).or(high.notEqual(0)), () => {
          addWideInteger(counters, lane.mul(36).add(pair).mul(4).add(offset), low, high);
        });
      }
    });
  })()
    .computeKernel([64, 1, 1])
    .setName("plateSimMembraneProjectionSample");
  // Installed Three uses an explicit workgroup dispatchSize for multidimensional
  // kernels; its published declarations instead describe a newer setCount API.
  (sample as typeof sample & { dispatchSize: number[] }).dispatchSize = [tilesPerBatch, 36, 1];
  // Phase1 accumulates, phase2 publishes once, phase3 stays complete, phase4
  // fails. No intermediate matrix is visible; a reset abandons an unfinished
  // sum while preserving the previous published matrix until the new one ends.
  const advance = Fn(() => {
    const phase = atomicLoad(counters.element(phaseOffset)).toVar();
    If(phase.equal(2), () => {
      atomicStore(counters.element(phaseOffset), uint(3));
    }).ElseIf(phase.equal(1), () => {
      const failure = atomicLoad(counters.element(errorOffset)).toVar();
      If(failure.notEqual(0), () => {
        atomicStore(counters.element(phaseOffset), uint(4));
      }).Else(() => {
        const cursor = atomicLoad(counters.element(cursorOffset)).toVar();
        const next = cursor.add(tilesPerBatch).toVar();
        atomicStore(
          counters.element(cursorOffset),
          select(next.lessThan(tileCount), next, uint(tileCount)),
        );
        If(next.greaterThanEqual(tileCount), () => {
          atomicStore(counters.element(phaseOffset), uint(2));
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneProjectionAdvance");
  const publish = Fn(() => {
    If(error.equal(0).and(counts.element(phaseOffset).equal(2)), () => {
      const index = uint(instanceIndex),
        plate = index.div(36),
        pair = index.mod(36);
      const row = uint(0).toVar();
      for (let k = 1; k < 8; k++) If(pair.greaterThanEqual((k * (k + 1)) / 2), () => row.assign(k));
      const col = pair.sub(row.mul(row.add(1)).div(2)).toVar();
      for (const basal of [false, true]) {
        const first = index.mul(4).add(basal ? 2 : 0);
        const term = multiplyFloatPair(
          wideIntegerToFloatPair(counts.element(first), counts.element(first.add(1)), 60),
          float(scale),
        ).toVar();
        block(plate, row, col, basal).assign(term);
        // One invocation owns the mirrored pair, ensuring exact symmetry.
        If(row.notEqual(col), () => block(plate, col, row, basal).assign(term));
      }
    });
  })()
    .compute(plateCount * 36)
    .setName("plateSimMembraneProjectionPublish");
  const initializationPasses = [reset, count],
    stepPasses = [sample, advance, publish];
  return {
    initializationPasses,
    stepPasses,
    batches,
    cellsPerBatch: tilesPerBatch * 256,
    // Complete fixed submission for diagnostics. Live scheduling uses one
    // stepPasses batch at a time and the authoritative GPU completion flag.
    passes: [...initializationPasses, ...Array.from({ length: batches }, () => stepPasses).flat()],
    indices: { counts: countOffset, error: errorOffset, cursor: cursorOffset, phase: phaseOffset },
    attribute,
    counterAttribute,
    failed: error.notEqual(0),
    complete: counts.element(phaseOffset).equal(2).or(counts.element(phaseOffset).equal(3)),
    count: (plate: Node) => counts.element(plate.add(countOffset)),
    resistance: (plate: Node, row: Node, col: Node) => block(plate, row, col),
    basal: (plate: Node, row: Node, col: Node) => block(plate, row, col, true),
    bytes: attribute.array.byteLength + counterAttribute.array.byteLength,
    dispose() {
      for (const pass of [...initializationPasses, ...stepPasses]) pass.dispose();
    },
  };
}
