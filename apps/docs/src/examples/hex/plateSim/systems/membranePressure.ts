import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicLoad,
  atomicMax,
  atomicMin,
  atomicStore,
  float,
  floatBitsToUint,
  instanceIndex,
  localId,
  min,
  select,
  storage,
  uint,
  uintBitsToFloat,
  vec2,
  vec3,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";
import { IndirectStorageBufferAttribute, StorageBufferAttribute, type Node } from "three/webgpu";
import { membraneEdgePressureGeometry, membraneEdgePressureMode } from "../behaviours/membraneEdge";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { addFloatPair, multiplyFloatPair, multiplyFloatPairs } from "../behaviours/pairedFloat";
import { addWideFloat, wideIntegerToFloatPair } from "../behaviours/wideFloat";
import { addWideInteger } from "../behaviours/signedSum";

export type MembranePressureInputs = {
  edgeCount: number;
  activeEdgeCount?: Node;
  inputFailed?: Node;
  plateCount: number;
  maximumPressure: number;
  /** Unique edges with conormal before×after pointing INTO the first cell.
   * Each pressure coefficient is T*secondsPerMyr/((eta_a/h)*A_cell), where T
   * is the prescribed depth-integrated pressure in N/m. Internal pressures
   * are cell values; external is the applied inter-plate normal traction.
   * Equal-owner faces are included, and external traction cancels on them.
   * A face with first>=plateCount is unused. All inputs remain immutable. */
  edge: (index: Node) => {
    first: Node;
    second: Node;
    before: Node;
    after: Node;
    internalFirst: Node;
    internalSecond: Node;
    external: Node;
  };
};

/** Discrete pressure virtual work: integral(P div(phi),area) plus applied
 * boundary traction. Constant cell pressure integrates through each polygon's
 * actual outward face flux. Relative to the first inward conormal, a face
 * contributes (P_ext-P_i)*flux to i and (P_j-P_ext)*flux to j.
 *
 * Separate quantized vertex potentials preserve zero rigid torque of each
 * cell's internal pressure and equal/opposite external traction. Deformation
 * modes use compensated pressure differences before fixed-point rounding.
 * A deterministic GPU minimum supplies a shared numerical pressure reference,
 * so an arbitrary offset cannot exhaust the precision of small loads.
 * These gravity
 * body forces need not be equal/opposite face by face. Uniform matched pressure
 * cancels for all eight modes. This operator does not choose a thermal pressure
 * model, normal contact law, deformation velocity or fracture criterion. */
export function createMembranePressure(inputs: MembranePressureInputs) {
  const { edgeCount, plateCount, maximumPressure } = inputs;
  if (
    !Number.isInteger(edgeCount) ||
    edgeCount < 1 ||
    edgeCount >= 2 ** 24 ||
    !Number.isInteger(plateCount) ||
    plateCount < 1 ||
    plateCount > 48 ||
    !Number.isFinite(maximumPressure) ||
    maximumPressure <= 0
  )
    throw new Error("Invalid membrane pressure dimensions or bound");
  const scale = 2 ** Math.ceil(Math.log2(8 * maximumPressure));
  if (scale < 1e-20 || scale > 1e20)
    throw new Error("Membrane pressure requires nondimensional coefficients");
  const countOffset = plateCount * 16,
    errorOffset = countOffset + 1,
    cursorOffset = countOffset + 2,
    phaseOffset = countOffset + 3,
    limitOffset = countOffset + 4,
    referenceOffset = countOffset + 5;
  const counterAttribute = new StorageBufferAttribute(new Uint32Array(referenceOffset + 1), 1),
    counters = storage(counterAttribute, "uint", referenceOffset + 1).toAtomic(),
    read = storage(counterAttribute, "uint", referenceOffset + 1).toReadOnly();
  const attribute = new StorageBufferAttribute(new Float32Array(plateCount * 16), 2),
    output = storage(attribute, "vec2", plateCount * 8);
  const countDispatchAttribute = inputs.activeEdgeCount
    ? new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1)
    : undefined;
  const countDispatch = countDispatchAttribute
    ? storage(countDispatchAttribute, "uint", 3)
    : undefined;
  // One workgroup shares each face's geometry/source across all eight modes.
  // 65,536 faces bounds a submission while amortizing controller overhead;
  // hardware L9 comparisons and exact load preservation are recorded in docs.
  const edgesPerBatch = Math.min(edgeCount, 65536),
    batches = Math.ceil(edgeCount / edgesPerBatch);
  const edgeAt = (index: Node) => {
    const e = inputs.edge(index);
    return {
      first: uint(e.first).toVar(),
      second: uint(e.second).toVar(),
      before: e.before.toVar(),
      after: e.after.toVar(),
      internalFirst: e.internalFirst.toVar(),
      internalSecond: e.internalSecond.toVar(),
      external: e.external.toVar(),
    };
  };
  const valid = (e: ReturnType<typeof edgeAt>) =>
    e.second
      .lessThan(plateCount)
      .and(e.before.dot(e.before).sub(1).abs().lessThan(1e-5))
      .and(e.after.dot(e.after).sub(1).abs().lessThan(1e-5))
      .and(e.before.sub(e.after).length().greaterThan(1e-8))
      .and(e.before.sub(e.after).length().lessThan(1.999))
      .and(e.internalFirst.abs().lessThanEqual(maximumPressure))
      .and(e.internalSecond.abs().lessThanEqual(maximumPressure))
      .and(e.external.abs().lessThanEqual(maximumPressure));
  const reset = Fn(() => {
    const index = uint(instanceIndex),
      limit = (inputs.activeEdgeCount ? uint(inputs.activeEdgeCount) : uint(edgeCount)).toVar();
    const invalid = limit
      .greaterThan(uint(edgeCount))
      .or(inputs.inputFailed ?? uint(0).notEqual(0));
    if (countDispatch)
      If(index.equal(0), () => {
        countDispatch
          .element(0)
          .assign(select(invalid, uint(0), limit.add(uint(63)).div(uint(64))));
        countDispatch.element(1).assign(1);
        countDispatch.element(2).assign(1);
      });
    atomicStore(
      counters.element(index),
      select(
        index.equal(phaseOffset),
        uint(1),
        select(
          index.equal(limitOffset),
          min(limit, uint(edgeCount)),
          select(
            index.equal(referenceOffset),
            uint(0xffffffff),
            select(index.equal(errorOffset), uint(invalid), uint(0)),
          ),
        ),
      ),
    );
  })()
    .compute(referenceOffset + 1)
    .setName("plateSimMembranePressureReset");
  const count = Fn(() => {
    const index = uint(instanceIndex),
      lane = uint(localId.x),
      shared = workgroupArray("uint", 3);
    (shared as typeof shared & { isAtomic: boolean }).isAtomic = true;
    If(lane.lessThan(3), () => {
      atomicStore(shared.element(lane), select(lane.equal(2), uint(0xffffffff), uint(0)));
    });
    workgroupBarrier();
    If(index.lessThan(atomicLoad(counters.element(limitOffset))), () => {
      const e = edgeAt(index);
      If(e.first.lessThan(plateCount), () => {
        If(valid(e), () => {
          atomicAdd(shared.element(uint(0)), uint(1));
          // Monotone IEEE-754 key for finite positive and negative floats.
          // The minimum is independent of the compact list's append order.
          const pressure = min(e.internalFirst, min(e.internalSecond, e.external)).toVar(),
            key = floatBitsToUint(pressure)
              .bitXor(select(pressure.lessThan(0), uint(0xffffffff), uint(0x80000000)))
              .toVar();
          // Canonicalize -0: its comparison sign is nonnegative, while its
          // IEEE sign bit is set, which would otherwise decode to a NaN.
          atomicMin(shared.element(uint(2)), select(pressure.equal(0), uint(0x80000000), key));
        }).Else(() => {
          atomicMax(shared.element(uint(1)), uint(1));
        });
      });
    });
    workgroupBarrier();
    If(lane.equal(0), () => {
      const occupied = atomicLoad(shared.element(uint(0))).toVar(),
        error = atomicLoad(shared.element(uint(1))).toVar(),
        reference = atomicLoad(shared.element(uint(2))).toVar();
      If(occupied.greaterThan(0), () => {
        atomicAdd(counters.element(countOffset), occupied);
        atomicMin(counters.element(referenceOffset), reference);
      });
      If(error.notEqual(0), () => {
        atomicMax(counters.element(errorOffset), error);
      });
    });
  })()
    .computeKernel([64, 1, 1])
    .setName("plateSimMembranePressureCount");
  (
    count as typeof count & { dispatchSize: number[] | IndirectStorageBufferAttribute }
  ).dispatchSize = countDispatchAttribute ?? [Math.ceil(edgeCount / 64), 1, 1];
  const sample = Fn(() => {
    const lane = uint(localId.x),
      slot = atomicLoad(counters.element(cursorOffset))
        .add(uint(workgroupId.x).mul(64))
        .add(lane)
        .toVar();
    // Separate Q60 counters per plate AND mode; shared geometry does not mix
    // mode sums. At 48 slots this uses 3,072 B of workgroup storage, no buffer.
    const shared = workgroupArray("uint", plateCount * 16);
    (shared as typeof shared & { isAtomic: boolean }).isAtomic = true;
    for (let k = 0; k < Math.ceil((plateCount * 16) / 64); k++) {
      const index = lane.add(k * 64);
      If(index.lessThan(plateCount * 16), () => {
        atomicStore(shared.element(index), uint(0));
      });
    }
    workgroupBarrier();
    If(
      atomicLoad(counters.element(phaseOffset))
        .equal(1)
        .and(atomicLoad(counters.element(errorOffset)).equal(0))
        .and(slot.lessThan(atomicLoad(counters.element(limitOffset)))),
      () => {
        const e = edgeAt(slot);
        If(e.first.lessThan(plateCount).and(valid(e)), () => {
          const inverse = float(1 / scale)
            .div(float(atomicLoad(counters.element(countOffset))))
            .toVar();
          const key = atomicLoad(counters.element(referenceOffset)).toVar(),
            reference = uintBitsToFloat(
              key.bitXor(
                select(key.greaterThanEqual(uint(0x80000000)), uint(0x80000000), uint(0xffffffff)),
              ),
            ).toVar();
          const relative = (value: Node) =>
            multiplyFloatPair(addFloatPair(vec2(value, 0), vec2(reference.negate(), 0)), inverse);
          const first = relative(e.internalFirst).toVar(),
            second = relative(e.internalSecond).toVar(),
            external = relative(e.external).toVar();
          const add = (offset: Node, value: Node) => {
            const ok = addWideFloat(shared, offset, value, 60);
            If(ok.not(), () => {
              atomicMax(counters.element(errorOffset), uint(2));
            });
          };
          const addPair = (offset: Node, value: Node, sign = 1) => {
            add(offset, value.x.mul(sign));
            add(offset, value.y.mul(sign));
          };
          const edge = membraneEdgePressureGeometry(e.before, e.after);
          Loop(8, ({ i }) => {
            const mode = uint(i),
              a = e.first.mul(16).add(mode.mul(2)),
              b = e.second.mul(16).add(mode.mul(2));
            const rows: [Node, Node, Node] = [vec3(0).toVar(), vec3(0).toVar(), vec3(0).toVar()];
            for (let k = 0; k < 5; k++) {
              const basis = sphericalMembraneBasis(k);
              for (let r = 0; r < 3; r++)
                rows[r].addAssign(
                  select(
                    mode.equal(k + 3),
                    vec3(...(basis[r] as [number, number, number])),
                    vec3(0),
                  ),
                );
            }
            If(mode.lessThan(3), () => {
              for (const [vertex, sign] of [
                [e.before, 1],
                [e.after, -1],
              ] as [Node, number][]) {
                const component = vertex.element(mode).mul(sign).toVar();
                addPair(a, multiplyFloatPair(first, component), -1);
                addPair(b, multiplyFloatPair(second, component));
                If(e.first.notEqual(e.second), () => {
                  const pressure = multiplyFloatPair(external, component).toVar();
                  addPair(a, pressure);
                  addPair(b, pressure, -1);
                });
              }
            }).Else(() => {
              const flux = membraneEdgePressureMode(edge, vec3(0), rows);
              // Unlike rigid rotations, these modes do not use telescoping
              // vertex potentials. Subtract the pressures as exact float pairs
              // before quantizing. Separately quantizing large reference terms
              // loses small differences across millions of short faces.
              const firstDifference = addFloatPair(
                  vec2(e.external, 0),
                  vec2(e.internalFirst.negate(), 0),
                ).toVar(),
                secondDifference = addFloatPair(
                  vec2(e.internalSecond, 0),
                  vec2(e.external.negate(), 0),
                ).toVar();
              addPair(a, multiplyFloatPairs(flux, multiplyFloatPair(firstDifference, inverse)));
              addPair(b, multiplyFloatPairs(flux, multiplyFloatPair(secondDifference, inverse)));
            });
          });
        });
      },
    );
    workgroupBarrier();
    If(lane.lessThan(plateCount), () => {
      Loop(8, ({ i }) => {
        const offset = lane.mul(16).add(uint(i).mul(2)),
          low = atomicLoad(shared.element(offset)).toVar(),
          high = atomicLoad(shared.element(offset.add(1))).toVar();
        If(low.notEqual(0).or(high.notEqual(0)), () => {
          addWideInteger(counters, offset, low, high);
        });
      });
    });
  })()
    .computeKernel([64, 1, 1])
    .setName("plateSimMembranePressureSample");
  (sample as typeof sample & { dispatchSize: number[] }).dispatchSize = [
    Math.ceil(edgesPerBatch / 64),
    1,
    1,
  ];
  const advance = Fn(() => {
    const phase = atomicLoad(counters.element(phaseOffset)).toVar();
    If(phase.equal(2), () => {
      atomicStore(counters.element(phaseOffset), uint(3));
    }).ElseIf(phase.equal(1), () => {
      If(atomicLoad(counters.element(errorOffset)).notEqual(0), () => {
        atomicStore(counters.element(phaseOffset), uint(4));
      }).Else(() => {
        const next = atomicLoad(counters.element(cursorOffset)).add(edgesPerBatch).toVar(),
          limit = atomicLoad(counters.element(limitOffset)).toVar();
        atomicStore(counters.element(cursorOffset), min(next, limit));
        If(next.greaterThanEqual(limit), () => {
          atomicStore(counters.element(phaseOffset), uint(2));
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimMembranePressureAdvance");
  const publish = Fn(() => {
    If(read.element(errorOffset).equal(0).and(read.element(phaseOffset).equal(2)), () => {
      const i = uint(instanceIndex),
        pair = wideIntegerToFloatPair(read.element(i.mul(2)), read.element(i.mul(2).add(1)), 60);
      output
        .element(i)
        .assign(
          multiplyFloatPair(
            multiplyFloatPair(pair, float(scale)),
            float(read.element(countOffset)),
          ),
        );
    });
  })()
    .compute(plateCount * 8)
    .setName("plateSimMembranePressurePublish");
  const initializationPasses = [reset, count],
    stepPasses = [sample, advance, publish];
  return {
    initializationPasses,
    stepPasses,
    batches,
    edgesPerBatch,
    attribute,
    counterAttribute,
    passes: [...initializationPasses, ...Array.from({ length: batches }, () => stepPasses).flat()],
    indices: {
      count: countOffset,
      error: errorOffset,
      cursor: cursorOffset,
      phase: phaseOffset,
      limit: limitOffset,
      reference: referenceOffset,
    },
    load: (plate: Node, mode: Node) => output.element(plate.mul(8).add(mode)),
    complete: read.element(phaseOffset).equal(2).or(read.element(phaseOffset).equal(3)),
    failed: read.element(errorOffset).notEqual(0),
    bytes:
      attribute.array.byteLength +
      counterAttribute.array.byteLength +
      (countDispatchAttribute?.array.byteLength ?? 0),
    dispose() {
      for (const pass of [...initializationPasses, ...stepPasses]) pass.dispose();
    },
  };
}
