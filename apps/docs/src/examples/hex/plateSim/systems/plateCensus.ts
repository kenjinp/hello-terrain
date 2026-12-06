import { Fn, If, float, instanceIndex, int, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import {
  COUNTERS_PER_PLATE,
  COUNTER_CRASHES,
  COUNTER_AREA,
  COUNTER_CONTINENT,
  COUNTER_TRENCH,
  COUNTER_PULL,
  COUNTER_GRIP,
  COUNTER_RESIST,
  COUNTER_CRUST_SETTLED,
  COUNTER_CRUST_MOVED,
  COUNTER_JOINS,
  CRUST_COUNT_SCALE,
  FORCE_SCALE,
  JOIN_SCALE,
} from "../constants";

export type PlateCensusInputs = {
  count: number;
  counterAttribute: StorageBufferAttribute;
  /** A completed physical step, never an exchange-only or river iteration. */
  enabled: Node;
  years: Node;
};

/**
 * Integrate per-step plate observations in physical time on GPU. Counter
 * differences are decoded before conversion to float, including signed torque
 * wrap and unsigned inventory wrap. Mean force/area depends on elapsed Myr,
 * not on how many unequal steps happened to be submitted in that interval.
 * The material ledger is diagnostic and never feeds replacement rock back.
 */
export function createPlateCensus(inputs: PlateCensusInputs) {
  const { count } = inputs;
  // Writers finish in the preceding dispatch. This pass only observes the
  // counter buffer, so ordinary reads avoid an unnecessary atomic-load fence.
  const counters = storage(
    inputs.counterAttribute,
    "uint",
    inputs.counterAttribute.array.length,
  ).toReadOnly();
  const previousAttribute = new StorageBufferAttribute(
    new Uint32Array(count * COUNTERS_PER_PLATE),
    1,
  );
  const previous = storage(previousAttribute, "uint", count * COUNTERS_PER_PLATE);
  // Four integral rows: crashes/area/continent/trench, pull, grip, resistance.
  // Fifth: duration, cumulative ledger, completed steps, integrated joins.
  const attribute = new StorageBufferAttribute(new Float32Array(count * 20), 4);
  const moments = storage(attribute, "vec4", count * 5);
  const row = (plate: Node, offset: number) => moments.element(plate.mul(5).add(offset));
  const reset = Fn(() => {
    const plate = uint(instanceIndex);
    for (let k = 0; k < COUNTERS_PER_PLATE; k++)
      previous.element(plate.mul(COUNTERS_PER_PLATE).add(k)).assign(uint(0));
    for (let k = 0; k < 5; k++) row(plate, k).assign(vec4(0));
  })()
    .compute(count)
    .setName("plateSimCensusReset");
  const sample = Fn(() => {
    If(inputs.enabled.and(inputs.years.greaterThan(0)), () => {
      const plate = uint(instanceIndex);
      const delta: Node[] = [];
      for (let k = 0; k < COUNTERS_PER_PLATE; k++) {
        const index = plate.mul(COUNTERS_PER_PLATE).add(k);
        const current = counters.element(index).toVar();
        delta.push(current.sub(previous.element(index)).toVar());
        previous.element(index).assign(current);
      }
      row(plate, 0).addAssign(
        vec4(
          float(delta[COUNTER_CRASHES]),
          float(delta[COUNTER_AREA]),
          float(delta[COUNTER_CONTINENT]),
          float(delta[COUNTER_TRENCH]).div(FORCE_SCALE),
        ).mul(inputs.years),
      );
      for (let group = 0; group < 3; group++) {
        const offset = [COUNTER_PULL, COUNTER_GRIP, COUNTER_RESIST][group];
        row(plate, group + 1).xyz.addAssign(
          vec4(
            float(int(delta[offset])),
            float(int(delta[offset + 1])),
            float(int(delta[offset + 2])),
            0,
          ).xyz.mul(inputs.years.div(FORCE_SCALE)),
        );
      }
      row(plate, 4).x.addAssign(inputs.years);
      // Subtract uint counts before float conversion: large matching columns
      // can differ by one inventory quantum even above float32's exact range.
      row(plate, 4).y.addAssign(
        float(int(delta[COUNTER_CRUST_SETTLED].sub(delta[COUNTER_CRUST_MOVED]))).div(
          CRUST_COUNT_SCALE,
        ),
      );
      row(plate, 4).z.addAssign(1);
      row(plate, 4).w.addAssign(float(delta[COUNTER_JOINS]).mul(inputs.years.div(JOIN_SCALE)));
    });
  })()
    .compute(count)
    .setName("plateSimCensusSample");
  const clearWindow = Fn(() => {
    const plate = uint(instanceIndex);
    for (let k = 0; k < 4; k++) row(plate, k).assign(vec4(0));
    row(plate, 4).x.assign(0);
    row(plate, 4).z.assign(0);
    row(plate, 4).w.assign(0);
  })()
    .compute(count)
    .setName("plateSimCensusClearWindow");
  return {
    attribute,
    previousAttribute,
    passes: { reset, sample, clearWindow },
    /** Consumer must require duration > 0 before using a window mean. */
    duration: (plate: Node) => row(plate, 4).x,
    mean: (plate: Node, offset: 0 | 1 | 2 | 3) => row(plate, offset).div(row(plate, 4).x),
    ledger: (plate: Node) => row(plate, 4).y,
    bytes: attribute.array.byteLength + previousAttribute.array.byteLength,
    dispose() {
      reset.dispose();
      sample.dispose();
      clearWindow.dispose();
    },
  };
}
