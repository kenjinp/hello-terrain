import { Fn, If, ceil, float, max, min, select, storage, uint, vec2, vec4 } from "three/tsl";
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  type Node,
  type WebGPURenderer,
} from "three/webgpu";

export type StepScheduleInputs = {
  /** External request, sampled only when request() is explicitly submitted. */
  requestedYears: Node;
  maximumStepYears: Node;
  /** GPU stability calculation after movement; the result is rounded up odd. */
  requiredExchanges: (years: Node) => Node;
  clearMaximumCrust: () => void;
  riverDone: Node;
  riverFailed?: Node;
  /** Optional reaction barrier after each committed motion/aging step, before rivers. */
  reaction?: { required: Node; complete: Node; failed: Node };
  workgroups: { rotation: number; move: number; exchange: number; age: number };
  initialTime?: number;
  /** Optional shared source binding; element addresses four writable vec4 rows. */
  state?: {
    attribute: StorageBufferAttribute;
    offset: number;
    element: (row: Node) => Node;
    readElement: (row: Node) => Node;
  };
};

/** Error-free two-sum followed by renormalization of a float32 high/low pair. */
function addTimePair(high: Node, low: Node, delta: Node) {
  const sum = high.add(delta).toVar();
  const virtual = sum.sub(high).toVar();
  const error = high.sub(sum.sub(virtual)).add(delta.sub(virtual)).add(low).toVar();
  const next = sum.add(error).toVar();
  return vec2(next, error.sub(next.sub(sum)));
}

/**
 * GPU advancement state machine. Host calls the same fixed sequence each batch:
 * begin -> rotation/move -> afterMove -> exchange1to0 -> exchange0to1 ->
 * prepareAge -> age -> finish -> river systems -> finishRiver.
 * Each simulation pass uses its corresponding indirect dispatch attribute.
 * More batches are harmless when idle; no readback chooses dt or substeps.
 *
 * Requested time is retained while exchanges/rivers span batches. An odd total
 * exchange count leaves an even number of exchange-only passes, followed by one
 * final exchange in age1to0. Physical time advances only after that aging pass.
 * River work is a GPU-gated barrier at each integer Myr. Runtime integration must
 * supply the same GPU river implementation used by scenario tests; this isolated
 * controller accepts completion from the GPU river system.
 *
 * Records: (timeHi,timeLo,pendingHi,pendingLo), (dt,exchangeDt,remaining,phase),
 * (nextRiver,endsAtRiver,steps,lastExchangeCount), (totalExchanges,rivers,error,runtime diagnostic).
 * Phases:0idle,1move,2exchange,3age,4river,5error,6reaction.
 * Error1 invalid step;2 invalid count;3 river failure;4 reaction failure.
 */
export function createStepSchedule(inputs: StepScheduleInputs) {
  const initialTime = inputs.initialTime ?? 0;
  if (!Number.isFinite(initialTime) || initialTime < 0 || initialTime >= 0xffffff)
    throw new Error("GPU schedule initial time must be in [0,2^24-1)");
  const initial = new Float32Array(16);
  initial[0] = initialTime;
  initial[1] = initialTime - initial[0];
  initial[8] = Math.floor(initialTime) + 1;
  const attribute = inputs.state?.attribute ?? new StorageBufferAttribute(initial, 4);
  const ownState = inputs.state ? undefined : storage(attribute, "vec4", 4);
  const element = inputs.state?.element ?? ((row: Node) => ownState!.element(row));
  const readElement = inputs.state?.readElement ?? element;
  const time = () => element(uint(0)),
    step = () => element(uint(1)),
    counters = () => element(uint(2)),
    totals = () => element(uint(3));
  const dispatch = () => {
    const attribute = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 1]), 1);
    return { attribute, node: storage(attribute, "uint", 3) };
  };
  const rotation = dispatch(),
    move = dispatch(),
    exchange1to0 = dispatch(),
    exchange0to1 = dispatch(),
    age = dispatch();
  const setDispatch = (target: ReturnType<typeof dispatch>, condition: Node, workgroups: number) =>
    target.node.element(0).assign(select(condition, uint(workgroups), uint(0)));
  const reset = Fn(() => {
    for (let row = 0; row < 4; row++)
      element(uint(row)).assign(vec4(...Array.from(initial.subarray(row * 4, row * 4 + 4))));
    for (const target of [rotation, move, exchange1to0, exchange0to1, age])
      target.node.element(0).assign(uint(0));
  })()
    .compute(1)
    .setName("plateSimScheduleReset");
  const request = Fn(() => {
    const old = time().toVar();
    time().zw.assign(addTimePair(old.z, old.w, max(inputs.requestedYears, 0)));
  })()
    .compute(1)
    .setName("plateSimScheduleRequest");
  const begin = Fn(() => {
    rotation.node.element(0).assign(uint(0));
    move.node.element(0).assign(uint(0));
    If(step().w.equal(0).and(time().z.greaterThan(0)), () => {
      const gap = counters().x.sub(time().x).sub(time().y).toVar();
      const available = time().z.add(time().w).toVar();
      const dt = min(available, inputs.maximumStepYears, gap).toVar();
      If(dt.greaterThan(0), () => {
        step().assign(vec4(dt, 0, 0, 1));
        counters().y.assign(
          select(
            gap.lessThanEqual(available).and(gap.lessThanEqual(inputs.maximumStepYears)),
            float(1),
            float(0),
          ),
        );
        rotation.node.element(0).assign(uint(inputs.workgroups.rotation));
        move.node.element(0).assign(uint(inputs.workgroups.move));
      }).Else(() => {
        step().w.assign(5);
        totals().z.assign(1);
      });
    });
  })()
    .compute(1)
    .setName("plateSimScheduleBegin");
  const afterMove = Fn(() => {
    If(step().w.equal(1), () => {
      const required = max(ceil(inputs.requiredExchanges(step().x)), 1).toVar();
      If(required.lessThan(0xffffff), () => {
        const count = required.add(float(1).sub(required.mod(2))).toVar();
        step().y.assign(step().x.div(count));
        step().z.assign(count.sub(1));
        step().w.assign(2);
        counters().w.assign(count);
        inputs.clearMaximumCrust();
      }).Else(() => {
        step().w.assign(5);
        totals().z.assign(2);
      });
    });
  })()
    .compute(1)
    .setName("plateSimScheduleAfterMove");
  const prepareFirst = Fn(() => {
    const active = step().w.equal(2).and(step().z.greaterThanEqual(2)).toVar();
    setDispatch(exchange1to0, active, inputs.workgroups.exchange);
    If(active, () => step().z.subAssign(1));
  })()
    .compute(1)
    .setName("plateSimScheduleExchange1to0");
  const prepareSecond = Fn(() => {
    const active = step().w.equal(2).and(step().z.mod(2).equal(1)).toVar();
    setDispatch(exchange0to1, active, inputs.workgroups.exchange);
    If(active, () => step().z.subAssign(1));
  })()
    .compute(1)
    .setName("plateSimScheduleExchange0to1");
  const prepareAge = Fn(() => {
    const active = step().w.equal(2).and(step().z.equal(0)).toVar();
    setDispatch(age, active, inputs.workgroups.age);
    If(active, () => step().w.assign(3));
  })()
    .compute(1)
    .setName("plateSimSchedulePrepareAge");
  const finish = Fn(() => {
    If(step().w.equal(3), () => {
      const old = time().toVar();
      time().xy.assign(addTimePair(old.x, old.y, step().x));
      time().zw.assign(addTimePair(old.z, old.w, step().x.negate()));
      counters().z.addAssign(1);
      totals().x.addAssign(counters().w);
      If(counters().y.greaterThan(0), () => {
        // dt was the exact remaining interval to this physical-time barrier.
        time().xy.assign(vec2(counters().x, 0));
        step().w.assign(4);
      }).Else(() => step().w.assign(0));
      if (inputs.reaction) {
        If(inputs.reaction.required, () => {
          step().w.assign(6);
        });
      }
    });
  })()
    .compute(1)
    .setName("plateSimScheduleFinish");
  const finishReaction = Fn(() => {
    if (inputs.reaction) {
      If(step().w.equal(6).and(inputs.reaction.complete), () => {
        step().w.assign(select(counters().y.greaterThan(0), float(4), float(0)));
      }).ElseIf(step().w.equal(6).and(inputs.reaction.failed), () => {
        step().w.assign(5);
        totals().z.assign(4);
      });
    }
  })()
    .compute(1)
    .setName("plateSimScheduleFinishReaction");
  const finishRiver = Fn(() => {
    If(step().w.equal(4).and(inputs.riverDone), () => {
      counters().x.addAssign(1);
      totals().y.addAssign(1);
      step().w.assign(0);
    });
    if (inputs.riverFailed) {
      If(step().w.equal(4).and(inputs.riverFailed), () => {
        step().w.assign(5);
        totals().z.assign(3);
      });
    }
  })()
    .compute(1)
    .setName("plateSimScheduleFinishRiver");
  return {
    bytes: (inputs.state ? 0 : 64) + 5 * 12,
    attribute,
    offset: inputs.state?.offset ?? 0,
    years: readElement(uint(1)).x,
    exchangeYears: readElement(uint(1)).y,
    riverActive: readElement(uint(1)).w.equal(4),
    reactionActive: readElement(uint(1)).w.equal(6),
    dispatch: {
      rotation: rotation.attribute,
      move: move.attribute,
      exchange1to0: exchange1to0.attribute,
      exchange0to1: exchange0to1.attribute,
      age: age.attribute,
    },
    request: (renderer: WebGPURenderer) => renderer.compute(request as never),
    reset: (renderer: WebGPURenderer) => renderer.compute(reset as never),
    passes: {
      request,
      begin,
      afterMove,
      prepareFirst,
      prepareSecond,
      prepareAge,
      finish,
      finishReaction,
      finishRiver,
    },
    begin: (renderer: WebGPURenderer) => renderer.compute(begin as never),
    afterMove: (renderer: WebGPURenderer) => renderer.compute(afterMove as never),
    prepareExchange1to0: (renderer: WebGPURenderer) => renderer.compute(prepareFirst as never),
    prepareExchange0to1: (renderer: WebGPURenderer) => renderer.compute(prepareSecond as never),
    prepareAge: (renderer: WebGPURenderer) => renderer.compute(prepareAge as never),
    finish: (renderer: WebGPURenderer) => renderer.compute(finish as never),
    finishReaction: (renderer: WebGPURenderer) => renderer.compute(finishReaction as never),
    finishRiver: (renderer: WebGPURenderer) => renderer.compute(finishRiver as never),
    dispose() {
      for (const pass of [
        reset,
        request,
        begin,
        afterMove,
        prepareFirst,
        prepareSecond,
        prepareAge,
        finish,
        finishReaction,
        finishRiver,
      ])
        pass.dispose();
    },
  };
}
