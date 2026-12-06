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
};

/**
 * Compose the tested GPU routing/incision/material/capacity/mixing builders.
 * All material decisions and evolution execute on GPU; inputs stay immutable
 * until a completed solve is applied. This first composition still observes
 * convergence between fixed command batches. The runtime stage controller must
 * replace that host observation loop before GPU-only scheduling is complete.
 *
 * Ocean outlets retain the delivered sediment in this operation. Subsequent
 * marine transport is a separate physical system, not an instantaneous basin
 * fill or a target-shaped shelf. This builder alone does not establish the
 * marine feature targets or replace the live river path.
 */
export function createRiverEvolution(inputs: RiverEvolutionInputs) {
  const { count } = inputs;
  const years = uniform(1),
    erodibility = uniform(1);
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
    markedSolidKm: (slot) => row(slot, 3).x,
    requestedFlowKm: (slot) => capacity.field(slot).y,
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
  return {
    bytes:
      attribute.array.byteLength +
      routes.bytes +
      area.bytes +
      incision.bytes +
      capacity.bytes +
      transfer.bytes,
    async run(
      renderer: WebGPURenderer,
      interval: number,
      rate: number,
      current: () => boolean = () => true,
    ) {
      years.value = interval;
      erodibility.value = rate;
      renderer.compute(prepare as never);
      routes.initialize(renderer);
      let routeControl = new Uint32Array([1, 0]);
      for (let step = 0; step < count + 16 && routeControl[0] > 0; step += 16) {
        for (let i = 0; i < 16; i++) routes.step(renderer);
        routeControl = new Uint32Array(await renderer.getArrayBufferAsync(routes.controlAttribute));
        if (!current()) return undefined;
      }
      if (routeControl[0] !== 0)
        throw new Error("GPU river routing exceeded its finite graph convergence bound");
      area.run(renderer);
      incision.run(renderer);
      renderer.compute(convert as never);
      capacity.initialize(renderer);
      let status = new Uint32Array([1, 0, 0, 0]),
        scheduledSteps = 0;
      while (status[0] > 0 && status[1] === 0 && scheduledSteps < 4096) {
        for (let i = 0; i < 16; i++) capacity.step(renderer);
        scheduledSteps += 16;
        status = new Uint32Array(await renderer.getArrayBufferAsync(capacity.statusAttribute));
        if (!current()) return undefined;
      }
      if (status[0] !== 0 || status[1] !== 0)
        throw new Error(`GPU sediment capacity incomplete/error: ${Array.from(status).join(",")}`);
      transfer.solve(renderer);
      let transferControl = new Uint32Array(
        await renderer.getArrayBufferAsync(transfer.controlAttribute),
      );
      if (!current()) return undefined;
      for (let batch = 0; transferControl[0] > 0 && batch < 64; batch++) {
        for (let i = 0; i < 16; i++) transfer.step(renderer);
        transferControl = new Uint32Array(
          await renderer.getArrayBufferAsync(transfer.controlAttribute),
        );
        if (!current()) return undefined;
      }
      if (transferControl[0] !== 0) throw new Error("GPU sediment transfer incomplete");
      renderer.compute(prepareResult as never);
      renderer.compute(apply as never);
      return {
        routingIterations: routeControl[1],
        scheduledSteps,
        status: Array.from(status),
        transferRounds: transferControl[1],
      };
    },
    dispose() {
      routes.dispose();
      area.dispose();
      incision.dispose();
      capacity.dispose();
      transfer.dispose();
      for (const pass of [prepare, convert, prepareResult, apply]) pass.dispose();
    },
  };
}
