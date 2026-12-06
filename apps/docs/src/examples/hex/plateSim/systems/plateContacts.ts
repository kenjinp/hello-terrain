import { Fn, If, float, instanceIndex, max, select, storage, uint, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node } from "three/webgpu";
import {
  PLATE_CONTACT_AXIS_SCALE,
  PLATE_CONTACT_WORDS,
  plateContactPair,
} from "../behaviours/plateContact";

export type PlateContactsInputs = {
  count: number;
  counterAttribute: StorageBufferAttribute;
  wordOffset: number;
  /** Nominal length represented by one contact observation, in km. */
  boundaryLengthKm: number;
  enabled: Node;
  years: Node;
};

/**
 * Time-integrated interplate sliding resistance. Contact writers use the shared
 * integer counter binding, then this pass consumes and clears their exact sums
 * after each completed physical step. No physical decision uses a CPU read.
 * Each tensor has units km; a force model supplies its viscosity/drag multiplier.
 */
export function createPlateContacts(inputs: PlateContactsInputs) {
  const pairs = (inputs.count * (inputs.count - 1)) / 2;
  if (
    !Number.isInteger(inputs.count) ||
    inputs.count < 2 ||
    !Number.isFinite(inputs.boundaryLengthKm) ||
    inputs.boundaryLengthKm <= 0 ||
    inputs.wordOffset < 0 ||
    !Number.isInteger(inputs.wordOffset) ||
    inputs.wordOffset + pairs * PLATE_CONTACT_WORDS > inputs.counterAttribute.array.length
  )
    throw new Error("Invalid plate contact storage or geometry");
  const counters = storage(inputs.counterAttribute, "uint", inputs.counterAttribute.array.length);
  // (xx,xy,xz,yy), (yz,zz,0,0), followed by one shared duration record.
  const attribute = new StorageBufferAttribute(new Float32Array(pairs * 8 + 4), 4);
  const field = storage(attribute, "vec4", pairs * 2 + 1);
  const duration = field.element(pairs * 2).x;
  const scale = inputs.boundaryLengthKm / PLATE_CONTACT_AXIS_SCALE ** 2;
  const reset = Fn(() => {
    const pair = uint(instanceIndex);
    field.element(pair.mul(2)).assign(vec4(0));
    field.element(pair.mul(2).add(1)).assign(vec4(0));
    for (let k = 0; k < PLATE_CONTACT_WORDS; k++)
      counters.element(pair.mul(PLATE_CONTACT_WORDS).add(inputs.wordOffset + k)).assign(uint(0));
    If(pair.equal(0), () => {
      field.element(pairs * 2).assign(vec4(0));
    });
  })()
    .compute(pairs)
    .setName("plateSimContactsReset");
  const sample = Fn(() => {
    If(inputs.enabled.and(inputs.years.greaterThan(0)), () => {
      const pair = uint(instanceIndex),
        base = pair.mul(PLATE_CONTACT_WORDS).add(inputs.wordOffset);
      const values = [];
      for (let k = 0; k < 6; k++) {
        const low = counters.element(base.add(k * 2)).toVar(),
          high = counters.element(base.add(k * 2 + 1)).toVar(),
          negative = high.greaterThan(uint(0x7fffffff)).toVar();
        // Form the magnitude before float conversion; subtracting ~2^32 from
        // ~2^32 would erase a small negative sum, even one integer quantum.
        const magnitudeLow = select(negative, uint(0).sub(low), low).toVar();
        const magnitudeHigh = select(
          negative,
          uint(0)
            .sub(high)
            .sub(select(low.equal(0), uint(0), uint(1))),
          high,
        ).toVar();
        values.push(
          float(magnitudeHigh)
            .mul(4294967296)
            .add(float(magnitudeLow))
            .mul(select(negative, float(-1), float(1)))
            .mul(scale)
            .mul(inputs.years),
        );
        counters.element(base.add(k * 2)).assign(uint(0));
        counters.element(base.add(k * 2 + 1)).assign(uint(0));
      }
      field.element(pair.mul(2)).addAssign(vec4(values[0], values[1], values[2], values[3]));
      field.element(pair.mul(2).add(1)).addAssign(vec4(values[4], values[5], 0, 0));
      If(pair.equal(0), () => {
        duration.addAssign(inputs.years);
      });
    });
  })()
    .compute(pairs)
    .setName("plateSimContactsSample");
  const clearWindow = Fn(() => {
    const pair = uint(instanceIndex);
    field.element(pair.mul(2)).assign(vec4(0));
    field.element(pair.mul(2).add(1)).assign(vec4(0));
    If(pair.equal(0), () => {
      duration.assign(0);
    });
  })()
    .compute(pairs)
    .setName("plateSimContactsClearWindow");
  const rows = (first: Node, second: Node): [Node, Node, Node] => {
    const pair = plateContactPair(first, second);
    const a = field.element(pair.mul(2)),
      b = field.element(pair.mul(2).add(1));
    const divisor = max(duration, 1e-30);
    return [
      vec3(a.x, a.y, a.z).div(divisor),
      vec3(a.y, a.w, b.x).div(divisor),
      vec3(a.z, b.x, b.y).div(divisor),
    ];
  };
  return {
    attribute,
    duration,
    rows,
    passes: { reset, sample, clearWindow },
    bytes: attribute.array.byteLength,
    counterBytes: pairs * PLATE_CONTACT_WORDS * 4,
    dispose() {
      reset.dispose();
      sample.dispose();
      clearWindow.dispose();
    },
  };
}
