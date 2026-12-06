import { Fn, atomicAdd, storage, uniform } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { COUNTERS_PER_PLATE, CRUST_COUNT_SCALE, FORCE_SCALE, JOIN_SCALE } from "../constants";
import { createPlateCensus } from "../systems/plateCensus";

/** Real GPU counter wrap, unequal step lengths, idle work and interval reset. */
export async function checkPlateCensus(
  renderer: WebGPURenderer,
  time?: (run: () => void) => Promise<unknown>,
) {
  const attribute = new StorageBufferAttribute(new Uint32Array(48 * COUNTERS_PER_PLATE), 1);
  const counters = storage(attribute, "uint", 48 * COUNTERS_PER_PLATE).toAtomic();
  const enabled = uniform(true),
    years = uniform(0.25);
  const delta = Array.from({ length: COUNTERS_PER_PLATE }, () => uniform(0, "uint"));
  const add = Fn(() => {
    for (let k = 0; k < COUNTERS_PER_PLATE; k++) atomicAdd(counters.element(k), delta[k]);
  })()
    .compute(1)
    .setName("plateSimCensusFixtureCounters");
  const census = createPlateCensus({ count: 48, counterAttribute: attribute, enabled, years });
  const cases = [];
  const read = async () =>
    Array.from(new Float32Array(await renderer.getArrayBufferAsync(census.attribute))).slice(0, 20);
  const submit = (values: number[], duration: number) => {
    delta.forEach((node, k) => (node.value = values[k] >>> 0));
    years.value = duration;
    renderer.compute([add, census.passes.sample] as never);
  };
  try {
    renderer.compute(census.passes.reset as never);
    const first = [
      2,
      10,
      6,
      3 * FORCE_SCALE,
      -FORCE_SCALE,
      2 * FORCE_SCALE,
      -3 * FORCE_SCALE,
      0,
      FORCE_SCALE,
      0,
      -2 * FORCE_SCALE,
      0,
      4 * FORCE_SCALE,
      0xfffffff0,
      0xffffffed,
      JOIN_SCALE,
    ];
    const second = [
      4,
      30,
      10,
      FORCE_SCALE,
      3 * FORCE_SCALE,
      -2 * FORCE_SCALE,
      FORCE_SCALE,
      4 * FORCE_SCALE,
      -FORCE_SCALE,
      2 * FORCE_SCALE,
      0,
      2 * FORCE_SCALE,
      -4 * FORCE_SCALE,
      48,
      52,
      2 * JOIN_SCALE,
    ];
    submit(first, 0.25);
    submit(second, 0.75);
    const expected = [
      3.5,
      25,
      9,
      1.5,
      2,
      -1,
      0,
      0,
      3,
      -0.5,
      1.5,
      0,
      -0.5,
      1.5,
      -2,
      0,
      1,
      -1 / CRUST_COUNT_SCALE,
      2,
      1.75,
    ];
    const actual = await read();
    cases.push({
      name: "physical-time means and wrapping counter differences",
      actual,
      expected,
      pass: actual.every((v, i) => v === expected[i]),
    });
    enabled.value = false;
    renderer.compute(census.passes.sample as never);
    const idle = await read();
    cases.push({ name: "idle sample is inert", pass: idle.every((v, i) => v === actual[i]) });
    enabled.value = true;
    renderer.compute(census.passes.clearWindow as never);
    submit(
      first.map((v, k) => (k >= 13 ? 0 : v)),
      0.5,
    );
    const next = await read();
    const expectedNext = [
      1,
      5,
      3,
      1.5,
      -0.5,
      1,
      -1.5,
      0,
      0,
      0.5,
      0,
      0,
      -1,
      0,
      2,
      0,
      0.5,
      -1 / CRUST_COUNT_SCALE,
      1,
      0,
    ];
    cases.push({
      name: "new window preserves counter history and diagnostic ledger",
      actual: next,
      expected: expectedNext,
      pass: next.every((v, i) => v === expectedNext[i]),
    });
    years.value = 0;
    renderer.compute(census.passes.sample as never);
    const zero = await read();
    cases.push({
      name: "zero duration does not consume counter history",
      pass: zero.every((v, i) => v === next[i]),
    });
    years.value = 0.5;
    const samples = 1024;
    const timing = time
      ? await time(() => {
          for (let sample = 0; sample < samples; sample++)
            renderer.compute(census.passes.sample as never);
        })
      : undefined;
    return { cases, bytes: census.bytes, samples, timing, pass: cases.every((x) => x.pass) };
  } finally {
    census.dispose();
    add.dispose();
  }
}
