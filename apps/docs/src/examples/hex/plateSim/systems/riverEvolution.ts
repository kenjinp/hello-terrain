import {
  Fn,
  If,
  float,
  instanceIndex,
  select,
  storage,
  uint,
  uniform,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { erodeRockColumns, sedimentLoadedElevation } from "../behaviours/rockColumns";
import { streamPowerWeight } from "../behaviours/streamPower";
import { createComputeGate } from "./computeGate";
import { createDrainageArea, DRAINAGE_OUTLET } from "./drainageArea";
import { createDrainageRoutes } from "./drainageRoutes";
import { createImplicitSediment } from "./implicitSediment";
import { createRiverIncision } from "./riverIncision";
import { createSedimentTransfer } from "./sedimentTransfer";

export type RiverEvolutionInputs = {
  count: number;
  cellAreaKm2: number;
  valid: (slot: Node) => Node;
  /** Initial/evolved columns are (continental solid, sediment bulk, volcanic solid), km. */
  columns: (slot: Node) => Node;
  /** Optional passive solid-equivalent km in each reservoir. */
  markers?: (slot: Node) => Node;
  /** Physical basement, including volcanic support but excluding sediment. */
  bareHeightKm: (slot: Node, columns: Node) => Node;
  neighbours: (slot: Node, visit: (near: Node, distanceKm: Node) => void) => void;
  /** Changes material components only; coordinate/age/origin metadata stays intact. */
  write: (slot: Node, columns: Node, markers: Node) => void;
  /** Optional GPU clock request. A new sequence starts once the previous solve completes. */
  request?: { active: Node; sequence: Node; interval: Node; rate: Node };
};

/**
 * Compose the tested GPU routing/incision/material/capacity/mixing builders.
 * All material decisions and evolution execute on GPU; inputs stay immutable
 * until a completed solve is applied. Every tick submits the same command list.
 * GPU stage gates select initialization, routing, incision, capacity iteration,
 * positive transfer and final application without convergence readbacks.
 * A partial solve persists across ticks; extra ticks after completion are inert.
 *
 * Ocean outlets retain the delivered sediment in this operation. Subsequent
 * marine transport is a separate physical system, not an instantaneous basin
 * fill or a target-shaped shelf. This builder alone does not establish the
 * marine feature targets or replace the live river path.
 */
export function createRiverEvolution(inputs: RiverEvolutionInputs) {
  const { count } = inputs;
  const requested = {
    active: uniform(false),
    sequence: uniform(0),
    interval: uniform(1),
    rate: uniform(1),
  };
  const request = inputs.request ?? requested;
  // (phase, sequence, capacity steps, error), (interval, rate, route rounds, carry rounds).
  // 0idle,1prepare,2route,3incise,4capacity,5prepare transfer,6transfer,7apply,8done,9error.
  const controlAttribute = new StorageBufferAttribute(new Float32Array(8), 4);
  const control = storage(controlAttribute, "vec4", 2);
  const state = () => control.element(uint(0)),
    parameters = () => control.element(uint(1));
  const phase = () => state().x;
  const years = parameters().x,
    erodibility = parameters().y;
  const gate = createComputeGate();
  const start = Fn(() => {
    If(
      request.active
        .and(request.sequence.notEqual(state().y))
        .and(phase().equal(0).or(phase().equal(8))),
      () => {
        state().assign(vec4(1, request.sequence, 0, 0));
        parameters().assign(vec4(request.interval, request.rate, 0, 0));
        If(request.interval.lessThan(0).or(request.rate.lessThan(0)), () => {
          phase().assign(9);
          state().w.assign(1);
        }).ElseIf(request.rate.equal(0).or(request.interval.equal(0)), () => {
          // The exact zero-forcing solution preserves every input bit.
          phase().assign(8);
        });
      },
    );
  })()
    .compute(1)
    .setName("plateSimRiverStart");
  const reset = Fn(() => {
    state().assign(vec4(0));
    parameters().assign(vec4(0));
  })()
    .compute(1)
    .setName("plateSimRiverReset");
  const advance = (from: number, to: number) =>
    Fn(() => {
      If(phase().equal(from), () => {
        phase().assign(to);
      });
    })()
      .compute(1)
      .setName(`plateSimRiverStage${from}to${to}`);
  // Rows per slot: original C/S/V/h; bare/available S/k/receiver;
  // retained C/V/marked C/marked V; marked sediment/0/0/valid.
  const attribute = new StorageBufferAttribute(new Float32Array(count * 16), 4);
  const field = storage(attribute, "vec4", count * 4);
  const row = (slot: Node, index: number) => field.element(slot.mul(4).add(index));
  const valid = (slot: Node) => row(slot, 3).w.greaterThan(0);
  const prepare = Fn(() => {
    const slot = uint(instanceIndex);
    If(inputs.valid(slot), () => {
      const columns = inputs.columns(slot).toVar();
      const height = sedimentLoadedElevation(inputs.bareHeightKm(slot, columns), columns.y);
      row(slot, 0).assign(vec4(columns, height));
      row(slot, 3).assign(vec4(inputs.markers?.(slot) ?? vec3(0), 1));
    }).Else(() => {
      row(slot, 0).assign(vec4(0));
      row(slot, 3).assign(vec4(0));
    });
  })()
    .compute(count)
    .setName("plateSimRiverPrepareColumns");
  const routes = createDrainageRoutes({
    count,
    enabled: phase().equal(2),
    height: (slot) => row(slot, 0).w,
    outlet: (slot) => valid(slot).not().or(row(slot, 0).w.lessThanEqual(0)),
    neighbours: inputs.neighbours,
  });
  // Route batches have even length, keeping the canonical result in bank zero.
  const parent = (slot: Node) =>
    select(
      routes.field(slot).z.greaterThanEqual(0),
      uint(routes.field(slot).z),
      uint(DRAINAGE_OUTLET),
    );
  const area = createDrainageArea(parent, (slot) => select(valid(slot), uint(1), uint(0)), count);
  const weight = (slot: Node) => {
    const receiver = parent(slot).toVar();
    const distance = float(1).toVar();
    inputs.neighbours(slot, (near, km) => {
      If(near.equal(receiver), () => distance.assign(km));
    });
    return select(
      receiver.lessThan(uint(count)),
      streamPowerWeight(
        float(area.area(slot)).mul(inputs.cellAreaKm2),
        distance,
        inputs.cellAreaKm2,
        years,
        erodibility,
      ),
      float(0),
    );
  };
  const incision = createRiverIncision({
    count,
    heightKm: (slot) => row(slot, 0).w,
    receiver: parent,
    weight,
  });
  const convert = Fn(() => {
    const slot = uint(instanceIndex);
    const before = row(slot, 0).xyz.toVar();
    const markers = row(slot, 3).xyz.toVar();
    const cut = erodeRockColumns(before, incision.loweringKm(slot), markers);
    row(slot, 1).assign(
      vec4(
        inputs.bareHeightKm(slot, cut.columns),
        cut.columns.y.add(cut.sedimentLoadKm),
        weight(slot).mul(20),
        float(select(parent(slot).lessThan(uint(count)), parent(slot), uint(count))),
      ),
    );
    row(slot, 2).assign(vec4(cut.columns.x, cut.columns.z, cut.markers!.x, cut.markers!.z));
    row(slot, 3).xyz.assign(vec3(cut.markers!.y.add(cut.markedLoadKm!), 0, 0));
  })()
    .compute(count)
    .setName("plateSimRiverConvertIncision");
  const children = (slot: Node, visit: (child: Node) => void) =>
    inputs.neighbours(slot, (near) => {
      If(parent(near).equal(slot), () => visit(near));
    });
  const material = {
    count,
    children,
    parent: (slot: Node) => uint(row(slot, 1).w),
    bulkSedimentKm: (slot: Node) => row(slot, 1).y,
  };
  const capacity = createImplicitSediment({
    ...material,
    bareHeightKm: (slot) => row(slot, 1).x,
    coefficient: (slot) => row(slot, 1).z,
  });
  const transfer = createSedimentTransfer({
    ...material,
    enabled: phase().equal(6),
    markedSolidKm: (slot) => row(slot, 3).x,
    // Exact zero capacity has no flux, including residual-scale Newton noise.
    // The positive mixer still conserves all material when requests are finite.
    requestedFlowKm: (slot) =>
      select(row(slot, 1).z.greaterThan(0), capacity.field(slot).y, float(0)),
  });
  const prepareResult = Fn(() => {
    const slot = uint(instanceIndex);
    If(capacity.complete.and(transfer.ready), () => {
      const retained = transfer.retained(slot).toVar(),
        solid = row(slot, 2).toVar();
      row(slot, 0).xyz.assign(vec3(solid.x, retained.x, solid.y));
      row(slot, 3).xyz.assign(vec3(solid.z, retained.y, solid.w));
    });
  })()
    .compute(count)
    .setName("plateSimRiverPrepareResult");
  const apply = Fn(() => {
    const slot = uint(instanceIndex);
    If(valid(slot).and(capacity.complete).and(transfer.ready), () =>
      inputs.write(slot, row(slot, 0).xyz, row(slot, 3).xyz),
    );
  })()
    .compute(count)
    .setName("plateSimRiverApplyColumns");
  const afterRoutes = Fn(() => {
    If(phase().equal(2), () => {
      parameters().z.assign(float(routes.iterations));
      If(routes.ready, () => {
        phase().assign(3);
      }).ElseIf(routes.iterations.greaterThan(uint(count)), () => {
        phase().assign(9);
        state().w.assign(2);
      });
    });
  })()
    .compute(1)
    .setName("plateSimRiverAfterRoutes");
  const afterCapacity = Fn(() => {
    If(phase().equal(4), () => {
      state().z.addAssign(1);
      If(capacity.failed, () => {
        phase().assign(9);
        state().w.assign(3);
      })
        .ElseIf(capacity.complete, () => {
          phase().assign(5);
        })
        .ElseIf(state().z.greaterThanEqual(4096), () => {
          phase().assign(9);
          state().w.assign(4);
        });
    });
  })()
    .compute(1)
    .setName("plateSimRiverAfterCapacity");
  const afterTransfer = Fn(() => {
    If(phase().equal(6), () => {
      parameters().w.assign(float(transfer.iterations));
      If(transfer.ready, () => {
        phase().assign(7);
      }).ElseIf(transfer.iterations.greaterThan(uint(count + 1)), () => {
        phase().assign(9);
        state().w.assign(5);
      });
    });
  })()
    .compute(1)
    .setName("plateSimRiverAfterTransfer");
  const afterPrepare = advance(1, 2),
    afterIncision = advance(3, 4),
    afterTransferPrepare = advance(5, 6),
    afterApply = advance(7, 8);
  const passes = [
    start,
    ...gate.group(
      phase().equal(1),
      [prepare, ...routes.initializationPasses],
      "plateSimRiverPrepareGate",
    ),
    afterPrepare,
    ...routes.iterationPasses,
    ...routes.iterationPasses,
    afterRoutes,
    ...gate.group(
      phase().equal(3),
      [...area.passes, ...incision.passes, convert, ...capacity.initializationPasses],
      "plateSimRiverIncisionGate",
    ),
    afterIncision,
    ...gate.group(phase().equal(4), capacity.stepPasses, "plateSimRiverCapacityGate"),
    afterCapacity,
    ...gate.group(phase().equal(5), transfer.initializationPasses, "plateSimRiverTransferGate"),
    afterTransferPrepare,
    ...transfer.iterationPasses,
    ...transfer.iterationPasses,
    afterTransfer,
    ...gate.group(phase().equal(7), [prepareResult, apply], "plateSimRiverApplyGate"),
    afterApply,
  ];
  return {
    passes,
    controlAttribute,
    statusAttribute: capacity.statusAttribute,
    diagnosticAttributes: {
      input: attribute,
      solution: capacity.attribute,
      basins: capacity.controlAttribute,
    },
    complete: phase().equal(8),
    failed: phase().equal(9),
    bytes:
      attribute.array.byteLength +
      controlAttribute.array.byteLength +
      gate.bytes +
      routes.bytes +
      area.bytes +
      incision.bytes +
      capacity.bytes +
      transfer.bytes,
    request(interval: number, rate: number) {
      if (inputs.request) throw new Error("River requests belong to the supplied GPU clock");
      if (!Number.isFinite(interval) || interval < 0 || !Number.isFinite(rate) || rate < 0)
        throw new Error("River interval and erodibility must be finite and nonnegative");
      requested.active.value = true;
      requested.sequence.value += 1;
      requested.interval.value = interval;
      requested.rate.value = rate;
    },
    tick(renderer: WebGPURenderer, batches = 1) {
      for (let batch = 0; batch < batches; batch++) renderer.compute(passes as never);
    },
    reset(renderer: WebGPURenderer) {
      requested.active.value = false;
      renderer.compute(reset as never);
    },
    dispose() {
      routes.dispose();
      area.dispose();
      incision.dispose();
      capacity.dispose();
      transfer.dispose();
      gate.dispose();
      for (const pass of [
        start,
        reset,
        prepare,
        convert,
        prepareResult,
        apply,
        afterPrepare,
        afterRoutes,
        afterIncision,
        afterCapacity,
        afterTransferPrepare,
        afterTransfer,
        afterApply,
      ])
        pass.dispose();
    },
  };
}
