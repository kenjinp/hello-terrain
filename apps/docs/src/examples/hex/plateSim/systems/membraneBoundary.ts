import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicMax,
  atomicStore,
  float,
  instanceIndex,
  max,
  min,
  select,
  storage,
  uint,
  vec3,
} from "three/tsl";
import { IndirectStorageBufferAttribute, StorageBufferAttribute, type Node } from "three/webgpu";
import {
  membraneEdgeGeometry,
  membraneEdgeMode,
  membraneEdgeProduct,
} from "../behaviours/membraneEdge";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { membraneNormalMode, membraneNormalProduct } from "../behaviours/membraneNormal";
import { addWideFloat, wideIntegerToFloatPair } from "../behaviours/wideFloat";

export type MembraneBoundaryInputs = {
  edgeCount: number;
  /** Optional GPU list length, frozen at initialization. The source list must
   * already be complete and stay immutable until this assembly completes. */
  activeEdgeCount?: Node;
  inputFailed?: Node;
  plateCount: number;
  maximumSlip: number;
  maximumNormalResistance?: number;
  maximumPressure: number;
  /** Each distinct physical edge is supplied once. first>=plateCount skips a
   * slot; equal plate IDs denote an internal edge and are also skipped.
   * before/after are unit vertices oriented with conormal before×after.
   * Pressure is signed, applied along that conormal to first and opposite to
   * second. Slip and optional normal resistance are nonnegative. Coefficients
   * use the SI conversions in membraneEdgeProduct/membraneNormalProduct,
   * before angle integration. Omitted normal resistance is exactly zero. */
  edge: (index: Node) => {
    first: Node;
    second: Node;
    before: Node;
    after: Node;
    slip: Node;
    normalResistance?: Node;
    pressure: Node;
  };
};

/** Assemble finite-edge viscous resistance and normal pressure loads.
 * Inputs remain immutable through the transaction. All sums use signed64 Q60
 * arithmetic; each unordered contact pair is normalized by its edge count.
 * Pressure uses one common count so vertex-potential differences telescope and
 * every quantized internal force is added with exactly opposite signs.
 * Published blocks/loads are SUMS, not means. A coupled solver applies the
 * symmetric area scaling after adding these to its cell projection.
 * No cohesive or fracture law is implied by this viscous resistance. */
export function createMembraneBoundary(inputs: MembraneBoundaryInputs) {
  const {
    edgeCount,
    plateCount,
    maximumSlip,
    maximumPressure,
    maximumNormalResistance: maximumNormal = 0,
  } = inputs;
  if (
    !Number.isInteger(edgeCount) ||
    edgeCount < 1 ||
    edgeCount >= 2 ** 24 ||
    !Number.isInteger(plateCount) ||
    plateCount < 2 ||
    plateCount > 48 ||
    !Number.isFinite(maximumSlip) ||
    maximumSlip < 0 ||
    !Number.isFinite(maximumNormal) ||
    maximumNormal < 0 ||
    !Number.isFinite(maximumPressure) ||
    maximumPressure < 0 ||
    maximumSlip + maximumNormal + maximumPressure <= 0
  )
    throw new Error("Invalid membrane boundary dimensions or coefficient bounds");
  const slipScale = 2 ** Math.ceil(Math.log2(Math.max(4 * (maximumSlip + maximumNormal), 1e-20))),
    pressureScale = 2 ** Math.ceil(Math.log2(Math.max(4 * maximumPressure, 1e-20)));
  if (slipScale > 1e20 || pressureScale > 1e20)
    throw new Error("Membrane boundary coefficients need nondimensionalization");
  const pairCount = (plateCount * (plateCount - 1)) / 2,
    forceOffset = pairCount * 72,
    countOffset = forceOffset + plateCount * 16,
    totalOffset = countOffset + pairCount,
    errorOffset = totalOffset + 1,
    cursorOffset = errorOffset + 1,
    phaseOffset = errorOffset + 2,
    limitOffset = errorOffset + 3;
  const counterAttribute = new StorageBufferAttribute(new Uint32Array(limitOffset + 1), 1);
  const counters = storage(counterAttribute, "uint", limitOffset + 1).toAtomic(),
    read = storage(counterAttribute, "uint", limitOffset + 1).toReadOnly();
  const outputSize = pairCount * 64 + plateCount * 8;
  const attribute = new StorageBufferAttribute(new Float32Array(outputSize * 2), 2),
    output = storage(attribute, "vec2", outputSize);
  const pair = (a: Node, b: Node) => {
    const lo = min(a, b),
      hi = max(a, b);
    return hi.mul(hi.sub(1)).div(2).add(lo);
  };
  const block = (p: Node, row: Node, col: Node) =>
    output.element(p.mul(64).add(row.mul(8)).add(col));
  const load = (plate: Node, mode: Node) =>
    output.element(
      plate
        .mul(8)
        .add(mode)
        .add(pairCount * 64),
    );
  const cellsPerBatch = Math.min(edgeCount, 256),
    batches = Math.ceil(edgeCount / cellsPerBatch);
  const mode = (index: Node) => {
    const rotation = vec3(
      float(index.equal(0)),
      float(index.equal(1)),
      float(index.equal(2)),
    ).toVar();
    const rate: [Node, Node, Node] = [vec3(0).toVar(), vec3(0).toVar(), vec3(0).toVar()];
    for (let k = 0; k < 5; k++) {
      const basis = sphericalMembraneBasis(k);
      for (let r = 0; r < 3; r++)
        rate[r].addAssign(
          select(index.equal(k + 3), vec3(...(basis[r] as [number, number, number])), vec3(0)),
        );
    }
    return { rotation, rate };
  };
  const readEdge = (index: Node) => {
    const edge = inputs.edge(index);
    return {
      first: uint(edge.first).toVar(),
      second: uint(edge.second).toVar(),
      before: edge.before.toVar(),
      after: edge.after.toVar(),
      slip: edge.slip.toVar(),
      normal: (edge.normalResistance ?? float(0)).toVar(),
      pressure: edge.pressure.toVar(),
    };
  };
  const valid = (edge: ReturnType<typeof readEdge>) =>
    edge.second
      .lessThan(plateCount)
      .and(edge.before.dot(edge.before).sub(1).abs().lessThan(1e-5))
      .and(edge.after.dot(edge.after).sub(1).abs().lessThan(1e-5))
      .and(edge.before.sub(edge.after).length().greaterThan(1e-8))
      .and(edge.before.sub(edge.after).length().lessThan(1.999))
      .and(edge.slip.greaterThanEqual(0))
      .and(edge.slip.lessThanEqual(maximumSlip))
      .and(edge.normal.greaterThanEqual(0))
      .and(edge.normal.lessThanEqual(maximumNormal))
      .and(edge.pressure.abs().lessThanEqual(maximumPressure));
  const countDispatchAttribute = inputs.activeEdgeCount
    ? new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1)
    : undefined;
  const countDispatch = countDispatchAttribute
    ? storage(countDispatchAttribute, "uint", 3)
    : undefined;
  const reset = Fn(() => {
    const i = uint(instanceIndex);
    const limit = (inputs.activeEdgeCount ? uint(inputs.activeEdgeCount) : uint(edgeCount)).toVar();
    const invalid = limit
      .greaterThan(uint(edgeCount))
      .or(inputs.inputFailed ?? uint(0).notEqual(0));
    if (countDispatch)
      If(i.equal(0), () => {
        countDispatch
          .element(0)
          .assign(select(invalid, uint(0), limit.add(uint(63)).div(uint(64))));
        countDispatch.element(1).assign(1);
        countDispatch.element(2).assign(1);
      });
    atomicStore(
      counters.element(i),
      select(
        i.equal(phaseOffset),
        uint(1),
        select(
          i.equal(limitOffset),
          min(limit, uint(edgeCount)),
          select(i.equal(errorOffset), uint(invalid), uint(0)),
        ),
      ),
    );
  })()
    .compute(limitOffset + 1)
    .setName("plateSimMembraneBoundaryReset");
  const count = Fn(() => {
    If(uint(instanceIndex).lessThan(atomicLoad(counters.element(limitOffset))), () => {
      const edge = readEdge(uint(instanceIndex));
      If(edge.first.lessThan(plateCount).and(edge.first.notEqual(edge.second)), () => {
        If(valid(edge), () => {
          atomicAdd(counters.element(pair(edge.first, edge.second).add(countOffset)), uint(1));
          atomicAdd(counters.element(totalOffset), uint(1));
        }).Else(() => {
          atomicMax(counters.element(errorOffset), uint(1));
        });
      });
    });
  })()
    .compute(edgeCount)
    .setName("plateSimMembraneBoundaryCount");
  if (countDispatchAttribute)
    (count as typeof count & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
      countDispatchAttribute;
  const sample = Fn(() => {
    const cursor = atomicLoad(counters.element(cursorOffset)).toVar();
    const index = uint(instanceIndex),
      slot = cursor.add(index.div(36)),
      entry = index.mod(36);
    const row = uint(0).toVar();
    for (let k = 1; k < 8; k++) If(entry.greaterThanEqual((k * (k + 1)) / 2), () => row.assign(k));
    const col = entry.sub(row.mul(row.add(1)).div(2)).toVar();
    // Hoist mode variables before slot/edge guards, including empty slots.
    const firstMode = mode(row),
      secondMode = mode(col);
    If(
      atomicLoad(counters.element(phaseOffset))
        .equal(1)
        .and(atomicLoad(counters.element(errorOffset)).equal(0))
        .and(slot.lessThan(atomicLoad(counters.element(limitOffset)))),
      () => {
        const input = readEdge(slot);
        If(
          input.first
            .lessThan(plateCount)
            .and(input.first.notEqual(input.second))
            .and(valid(input)),
          () => {
            const p = pair(input.first, input.second).toVar(),
              edge = membraneEdgeGeometry(input.before, input.after);
            const first = membraneEdgeMode(edge, firstMode.rotation, firstMode.rate),
              second = membraneEdgeMode(edge, secondMode.rotation, secondMode.rate);
            const inverse = float(1 / slipScale)
              .div(float(atomicLoad(counters.element(p.add(countOffset)))))
              .toVar();
            let resistance = multiplyFloatPair(
              membraneEdgeProduct(edge, first, second),
              input.slip,
            );
            if (maximumNormal > 0) {
              const normalFirst = membraneNormalMode(edge, firstMode.rotation, firstMode.rate),
                normalSecond = membraneNormalMode(edge, secondMode.rotation, secondMode.rate);
              resistance = addFloatPair(
                resistance,
                multiplyFloatPair(
                  membraneNormalProduct(edge, normalFirst, normalSecond),
                  input.normal,
                ),
              );
            }
            const term = multiplyFloatPair(resistance, inverse).toVar();
            const add = (offset: Node, value: Node) => {
              const ok = addWideFloat(counters, offset, value, 60);
              If(ok.not(), () => {
                atomicMax(counters.element(errorOffset), uint(2));
              });
            };
            add(p.mul(72).add(entry.mul(2)), term.x);
            add(p.mul(72).add(entry.mul(2)), term.y);
            If(row.equal(col), () => {
              const globalInverse = float(1 / pressureScale)
                .div(float(atomicLoad(counters.element(totalOffset))))
                .toVar();
              const coefficient = input.pressure.mul(globalInverse).toVar();
              const a = input.first.mul(16).add(row.mul(2)).add(forceOffset),
                b = input.second.mul(16).add(row.mul(2)).add(forceOffset);
              // The same scalar is quantized for both owners with opposite signs.
              const both = (value: Node) => {
                add(a, value);
                add(b, value.negate());
              };
              If(row.lessThan(3), () => {
                both(input.before.element(row).mul(coefficient));
                both(input.after.element(row).mul(coefficient).negate());
              }).Else(() => {
                const pressure = multiplyFloatPair(first.pressure, coefficient).toVar();
                both(pressure.x);
                both(pressure.y);
              });
            });
          },
        );
      },
    );
  })()
    .compute(cellsPerBatch * 36)
    .setName("plateSimMembraneBoundarySample");
  const advance = Fn(() => {
    const phase = atomicLoad(counters.element(phaseOffset)).toVar();
    If(phase.equal(2), () => {
      atomicStore(counters.element(phaseOffset), uint(3));
    }).ElseIf(phase.equal(1), () => {
      If(atomicLoad(counters.element(errorOffset)).notEqual(0), () => {
        atomicStore(counters.element(phaseOffset), uint(4));
      }).Else(() => {
        const next = atomicLoad(counters.element(cursorOffset)).add(cellsPerBatch).toVar();
        atomicStore(
          counters.element(cursorOffset),
          min(next, atomicLoad(counters.element(limitOffset))),
        );
        If(next.greaterThanEqual(atomicLoad(counters.element(limitOffset))), () => {
          atomicStore(counters.element(phaseOffset), uint(2));
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimMembraneBoundaryAdvance");
  const publish = Fn(() => {
    If(read.element(errorOffset).equal(0).and(read.element(phaseOffset).equal(2)), () => {
      const i = uint(instanceIndex);
      If(i.lessThan(pairCount * 36), () => {
        const p = i.div(36),
          entry = i.mod(36),
          row = uint(0).toVar();
        for (let k = 1; k < 8; k++)
          If(entry.greaterThanEqual((k * (k + 1)) / 2), () => row.assign(k));
        const col = entry.sub(row.mul(row.add(1)).div(2)).toVar();
        const value = multiplyFloatPair(
          multiplyFloatPair(
            wideIntegerToFloatPair(read.element(i.mul(2)), read.element(i.mul(2).add(1)), 60),
            float(slipScale),
          ),
          float(read.element(p.add(countOffset))),
        ).toVar();
        block(p, row, col).assign(value);
        If(row.notEqual(col), () => block(p, col, row).assign(value));
      }).Else(() => {
        const j = i.sub(pairCount * 36),
          offset = j.mul(2).add(forceOffset);
        load(j.div(8), j.mod(8)).assign(
          multiplyFloatPair(
            multiplyFloatPair(
              wideIntegerToFloatPair(read.element(offset), read.element(offset.add(1)), 60),
              float(pressureScale),
            ),
            float(read.element(totalOffset)),
          ),
        );
      });
    });
  })()
    .compute(pairCount * 36 + plateCount * 8)
    .setName("plateSimMembraneBoundaryPublish");
  const initializationPasses = [reset, count],
    stepPasses = [sample, advance, publish];
  return {
    initializationPasses,
    stepPasses,
    batches,
    cellsPerBatch,
    attribute,
    counterAttribute,
    passes: [...initializationPasses, ...Array.from({ length: batches }, () => stepPasses).flat()],
    indices: {
      force: forceOffset,
      count: countOffset,
      total: totalOffset,
      error: errorOffset,
      cursor: cursorOffset,
      phase: phaseOffset,
      limit: limitOffset,
    },
    complete: read.element(phaseOffset).equal(2).or(read.element(phaseOffset).equal(3)),
    failed: read.element(errorOffset).notEqual(0),
    contact: (first: Node, second: Node, row: Node, col: Node) =>
      block(pair(first, second), row, col),
    load,
    bytes:
      counterAttribute.array.byteLength +
      attribute.array.byteLength +
      (countDispatchAttribute?.array.byteLength ?? 0),
    dispose() {
      for (const pass of [...initializationPasses, ...stepPasses]) pass.dispose();
    },
  };
}
