import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicStore,
  float,
  instanceIndex,
  max,
  select,
  storage,
  uint,
  vec4,
} from "three/tsl";
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";

/** Immutable input fields for a drainage solve. Heights and edge lengths use km. */
export type DrainageRouteInputs = {
  count: number;
  /** Optional GPU stage gate; inactive iterations preserve convergence state. */
  enabled?: Node;
  height: (slot: Node) => Node;
  outlet: (slot: Node) => Node;
  neighbours: (slot: Node, visit: (neighbour: Node, lengthKm: Node) => void) => void;
};

/**
 * Parallel priority-flood water surface, without changing bedrock.
 *
 * The minimax path law F(i) = max(h(i), min_j F(j)) finds the lowest spill
 * elevation on a path to an outlet. On a flat filled surface, shortest physical
 * distance breaks ties; a receiver strictly descends (F, distance), so the
 * converged receiver graph has no cycles. Among equal spill/distance labels, water takes the steepest descent; equal
 * gradients use the lower slot id.
 *
 * Every iteration is a global relaxation with immutable input/output fields.
 * A path has at most N-1 edges, giving N iterations (including the convergence
 * check) as an exact bound. A GPU convergence word makes subsequent iterations
 * indirect zero-work dispatches. The host schedules iterations, without reading
 * convergence or making a drainage decision. Runtime integration can schedule
 * fixed batches across frames; it must not advance river physics until the GPU
 * convergence gate opens. This builder is not yet wired into river evolution.
 *
 * Output vec4: filled elevation (km), flat distance (km), receiver slot (-1 at
 * outlets/unreachable cells), reachable flag. No outlet means unreachable, not
 * an invented ocean or an altered land surface.
 */
export function createDrainageRoutes(inputs: DrainageRouteInputs) {
  const { count } = inputs;
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffff)
    throw new Error("Drainage routes require 1..2^24-1 slots");
  const attributes = [0, 1].map(() => new StorageBufferAttribute(new Float32Array(count * 4), 4));
  const read = attributes.map((attribute) => storage(attribute, "vec4", count).toReadOnly());
  const write = attributes.map((attribute) => storage(attribute, "vec4", count));
  const controlAttribute = new StorageBufferAttribute(new Uint32Array(2), 1);
  const control = storage(controlAttribute, "uint", 2).toAtomic();
  const completedControl = storage(controlAttribute, "uint", 2).toReadOnly();
  const indirectAttribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
  const indirect = storage(indirectAttribute, "uint", 3);
  let from = 0;

  const initializeControl = Fn(() => {
    atomicStore(control.element(0), uint(1));
    atomicStore(control.element(1), uint(0));
  })()
    .compute(1)
    .setName("plateSimDrainageRoutesReset");
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    const outlet = inputs.outlet(slot).toVar();
    write[0]
      .element(slot)
      .assign(
        vec4(
          select(outlet, inputs.height(slot), float(1e30)),
          select(outlet, float(0), float(1e30)),
          -1,
          select(outlet, float(1), float(0)),
        ),
      );
  })()
    .compute(count, [64])
    .setName("plateSimDrainageRoutesInitialize");
  const prepare = Fn(() => {
    const changed = atomicLoad(control.element(0)).toVar();
    const active = inputs.enabled
      ? changed.greaterThan(0).and(inputs.enabled)
      : changed.greaterThan(0);
    indirect.element(0).assign(select(active, uint(Math.ceil(count / 64)), uint(0)));
    indirect.element(1).assign(uint(1));
    indirect.element(2).assign(uint(1));
    If(active, () => {
      atomicStore(control.element(0), uint(0));
      atomicAdd(control.element(1), uint(1));
    });
  })()
    .compute(1)
    .setName("plateSimDrainageRoutesPrepare");
  const relax = [0, 1].map((source) =>
    Fn(() => {
      const slot = uint(instanceIndex);
      const previous = read[source].element(slot).toVar();
      const best = previous.toVar();
      const bestSlope = float(-1).toVar();
      If(inputs.outlet(slot).not(), () => {
        const height = inputs.height(slot).toVar();
        inputs.neighbours(slot, (neighbour, lengthKm) => {
          const near = read[source].element(neighbour).toVar();
          If(near.w.greaterThan(0), () => {
            const filled = max(height, near.x).toVar();
            const distance = select(
              height.greaterThan(near.x),
              float(0),
              near.y.add(lengthKm),
            ).toVar();
            const slope = filled.sub(near.x).div(lengthKm).toVar();
            const sameHeight = filled.equal(best.x);
            const sameDistance = distance.equal(best.y);
            If(
              best.w
                .lessThan(0.5)
                .or(filled.lessThan(best.x))
                .or(sameHeight.and(distance.lessThan(best.y)))
                .or(
                  sameHeight
                    .and(sameDistance)
                    .and(
                      slope
                        .greaterThan(bestSlope)
                        .or(slope.equal(bestSlope).and(float(neighbour).lessThan(best.z))),
                    ),
                ),
              () => {
                best.assign(vec4(filled, distance, float(neighbour), 1));
                bestSlope.assign(slope);
              },
            );
          });
        });
      });
      write[1 - source].element(slot).assign(best);
      If(
        best.x
          .notEqual(previous.x)
          .or(best.y.notEqual(previous.y))
          .or(best.z.notEqual(previous.z))
          .or(best.w.notEqual(previous.w)),
        () => {
          atomicAdd(control.element(0), uint(1));
        },
      );
    })()
      .compute(count, [64])
      .setName(`plateSimDrainageRoutesRelax${source}`),
  );

  for (const kernel of relax)
    (kernel as typeof kernel & { dispatchSize: IndirectStorageBufferAttribute }).dispatchSize =
      indirectAttribute;
  return {
    initializationPasses: [initializeControl, initialize],
    iterationPasses: [prepare, relax[0], prepare, relax[1]],
    ready: completedControl.element(0).equal(0),
    iterations: completedControl.element(1),
    bytes: count * 32 + 20,
    controlAttribute,
    currentAttribute: () => attributes[from],
    field: (slot: Node) => read[from].element(slot),
    initialize(renderer: WebGPURenderer) {
      from = 0;
      renderer.compute(initializeControl as never);
      renderer.compute(initialize as never);
    },
    step(renderer: WebGPURenderer) {
      renderer.compute(prepare as never);
      renderer.compute(relax[from] as never, indirectAttribute);
      from = 1 - from;
    },
    dispose() {
      for (const pass of [initializeControl, initialize, prepare, ...relax]) pass.dispose();
    },
  };
}
