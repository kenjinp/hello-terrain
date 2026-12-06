import {
  Fn,
  If,
  atomicLoad,
  atomicMax,
  atomicStore,
  float,
  instanceIndex,
  min,
  select,
  storage,
  uint,
  vec2,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import {
  addFloatPair,
  divideFloatPairs,
  multiplyFloatPair,
  multiplyFloatPairs,
} from "../behaviours/pairedFloat";
import { createMaximumBound } from "./maximumBound";
import type { createPlateMembraneFlux } from "./plateMembraneFlux";

/** First-order upwind finite-volume transport of four nonnegative columns.
 * Face flux is angular area/time; area is the explicitly supplied positive
 * control area. The flux-difference form is algebraically the same edge-volume
 * balance: sum F*(upwind-central) + central*div(F). The rigid stream function's
 * exact zero divergence preserves uniform columns even in the low words;
 * the local P1 divergence still changes thickness. No empirical thinning or
 * Jacobian rescale is applied afterward. Conservation is checked across steps.
 * The GPU selects dt<=.5/max(outgoingFlux/area), with roundoff margin. This is
 * a numerical positivity interval, not a cap on a physical process rate.
 * Inputs/flux stay frozen through the passes. Output remains scratch until
 * complete; invalid input or any negative/nonfinite proposal rejects the step.
 * An owner must publish both column and remainder, then advance its clock by
 * duration. Carrying the low words prevents per-step density rounding from
 * accumulating into a material source. Omitting columnRemainder starts with
 * exact single-word inputs; dropping output remainders loses that guarantee.
 */
export function createPlateMembraneAdvection(options: {
  flux: ReturnType<typeof createPlateMembraneFlux>;
  column: (slot: Node) => Node;
  columnRemainder?: (slot: Node) => Node;
  area: (slot: Node) => Node;
  requested: Node;
}) {
  const { flux, column, area } = options,
    mesh = flux.mesh,
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 8), 4),
    output = storage(attribute, "vec4", mesh.slots * 2),
    read = storage(attribute, "vec4", mesh.slots * 2).toReadOnly(),
    remainder = options.columnRemainder ?? (() => vec4(0)),
    controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1),
    control = storage(controlAttribute, "uint", 2).toAtomic(),
    state = storage(controlAttribute, "uint", 2).toReadOnly(),
    intervalAttribute = new StorageBufferAttribute(new Float32Array(4), 4),
    interval = storage(intervalAttribute, "vec4", 1),
    bound = createMaximumBound(
      mesh.slots,
      flux.complete,
      (slot) => {
        const value = float(0).toVar();
        If(mesh.active(slot), () => {
          const measure = area(slot).toVar(),
            sum = vec2(0).toVar();
          for (let k = 0; k < 6; k++) {
            const f = flux.flux(slot, k).toVar();
            If(f.x.add(f.y).greaterThan(0), () => {
              sum.assign(addFloatPair(sum, f));
            });
          }
          If(measure.greaterThan(0).and(measure.lessThan(3.4028234e38)), () => {
            value.assign(sum.x.add(sum.y).div(measure));
          }).Else(() => {
            value.assign(-1);
          });
        });
        return value;
      },
      "plateSimLocalAdvectionBound",
    ),
    finite = (v: Node) => v.abs().lessThan(3.4028234e38).all();
  const reset = Fn(() => {
    atomicStore(control.element(0), uint(0));
    atomicStore(control.element(1), uint(0));
    interval.element(0).assign(vec4(0));
  })()
    .compute(1)
    .setName("plateSimLocalAdvectionReset");
  const choose = Fn(() => {
    const requested = options.requested.toVar();
    If(flux.complete.not().or(bound.failed), () => {
      atomicMax(control.element(1), uint(2));
    })
      .ElseIf(requested.greaterThanEqual(0).and(finite(requested)), () => {
        const dt = requested.toVar();
        If(bound.maximum.greaterThan(0), () => {
          dt.assign(min(requested, float(0.5 / (1 + 2 ** -20)).div(bound.maximum)));
        });
        interval.element(0).assign(vec4(dt, bound.maximum, requested, 0));
      })
      .Else(() => {
        atomicMax(control.element(1), uint(1));
      });
  })()
    .compute(1)
    .setName("plateSimLocalAdvectionChoose");
  const apply = Fn(() => {
    const slot = uint(instanceIndex);
    output.element(slot.mul(2)).assign(vec4(0));
    output.element(slot.mul(2).add(1)).assign(vec4(0));
    If(atomicLoad(control.element(1)).equal(0).and(mesh.active(slot)), () => {
      const central = column(slot).toVar(),
        centralLow = remainder(slot).toVar(),
        measure = area(slot).toVar(),
        valid = finite(central)
          .and(finite(centralLow))
          .and(central.add(centralLow).greaterThanEqual(0).all())
          .toVar(),
        change = Array.from({ length: 4 }, () => vec2(0).toVar());
      for (let k = 0; k < 6; k++) {
        const pair = mesh.triangle(slot, k).toVar();
        If(pair.x.greaterThanEqual(0), () => {
          const neighbor = column(uint(pair.x)).toVar(),
            neighborLow = remainder(uint(pair.x)).toVar(),
            f = flux.flux(slot, k).toVar(),
            upwind = select(f.x.add(f.y).greaterThanEqual(0), central, neighbor).toVar(),
            upwindLow = select(f.x.add(f.y).greaterThanEqual(0), centralLow, neighborLow).toVar(),
            swept = multiplyFloatPair(f, interval.element(0).x).toVar();
          valid.andAssign(
            finite(neighbor)
              .and(finite(neighborLow))
              .and(neighbor.add(neighborLow).greaterThanEqual(0).all()),
          );
          for (let j = 0; j < 4; j++)
            change[j].assign(
              addFloatPair(
                change[j],
                multiplyFloatPairs(
                  swept,
                  addFloatPair(
                    vec2(upwind.element(uint(j)), upwindLow.element(uint(j))),
                    vec2(central.element(uint(j)), centralLow.element(uint(j))).negate(),
                  ),
                ).negate(),
              ),
            );
        });
      }
      const proposed = vec4(0).toVar(),
        proposedLow = vec4(0).toVar(),
        divergence = multiplyFloatPair(flux.divergence(slot), interval.element(0).x).toVar();
      for (let j = 0; j < 4; j++) {
        change[j].assign(
          addFloatPair(
            change[j],
            multiplyFloatPairs(
              divergence,
              vec2(central.element(uint(j)), centralLow.element(uint(j))),
            ).negate(),
          ),
        );
        const value = addFloatPair(
          vec2(central.element(uint(j)), centralLow.element(uint(j))),
          divideFloatPairs(change[j], vec2(measure, 0)),
        ).toVar();
        proposed.element(uint(j)).assign(value.x);
        proposedLow.element(uint(j)).assign(value.y);
      }
      valid.andAssign(
        finite(proposed)
          .and(finite(proposedLow))
          .and(proposed.add(proposedLow).greaterThanEqual(0).all()),
      );
      If(valid, () => {
        output.element(slot.mul(2)).assign(proposed);
        output.element(slot.mul(2).add(1)).assign(proposedLow);
      }).Else(() => {
        atomicMax(control.element(1), uint(3));
      });
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalAdvectionApply");
  const finish = Fn(() => {
    If(atomicLoad(control.element(1)).equal(0).and(flux.complete), () => {
      atomicStore(control.element(0), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimLocalAdvectionFinish");
  return {
    attribute,
    controlAttribute,
    intervalAttribute,
    reset,
    passes: [reset, ...bound.passes, choose, apply, finish],
    complete: state.element(0).equal(1).and(state.element(1).equal(0)),
    failed: state.element(1).notEqual(0),
    column: (slot: Node) => read.element(slot.mul(2)),
    remainder: (slot: Node) => read.element(slot.mul(2).add(1)),
    duration: interval.element(0).x,
    bytes:
      attribute.array.byteLength +
      controlAttribute.array.byteLength +
      intervalAttribute.array.byteLength +
      bound.bytes,
    dispose() {
      bound.dispose();
      for (const pass of [reset, choose, apply, finish]) pass.dispose();
    },
  };
}
