import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import { Fn, If, instanceIndex, storage, uint, uniform } from "three/tsl";
import { StorageBufferAttribute, Vector3, type WebGPURenderer } from "three/webgpu";
import { createPlateSplit } from "../systems/plateSplit";

/** Ownership transaction on real GPU storage. Independent classification checks
 * every input word: only ownership may change, and the daughter must inherit
 * the exact parent pose/motion. No split supplies energy or creates rock. */
export async function checkPlateSplit(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [];
  const allocated = 48;
  const small = new Float32Array(257 * 12);
  for (let i = 0; i < 257; i++) {
    const x = ((i % 17) - 8) / 10,
      y = (Math.floor(i / 17) - 8) / 10;
    small.set([x, y, 1, i % 5 === 0 ? 4 : 2, i + 1, 0.2, 0.3, i % 7, x, y, 0.125, i % 3], i * 12);
  }
  const run = async (
    name: string,
    values: Float32Array,
    options: {
      normal?: [number, number, number];
      offset?: number;
      parent?: number;
      full?: boolean;
      disabled?: boolean;
      invalid?: boolean;
      benchmark?: boolean;
      lifecycle?: boolean;
    } = {},
  ) => {
    const normal = options.normal ?? [1, 0, 0],
      offset = options.offset ?? 0,
      parent = options.parent ?? 2,
      cellCount = values.length / 12;
    const original = storage(
      new StorageBufferAttribute(values.slice(), 4),
      "vec4",
      cellCount * 3,
    ).toReadOnly();
    const cellAttribute = new StorageBufferAttribute(values.slice(), 4),
      cells = storage(cellAttribute, "vec4", cellCount * 3);
    const plates = new Float32Array(allocated * 12);
    for (let p = 0; p < allocated; p++) {
      const active = options.full || [0, 2, 4].includes(p);
      plates.set([0.1 + p, 0.2, 0.3, 0.4, p / 1000, -0.02, 0.01, +active, 3 + p, 4, 5, 6], p * 12);
    }
    const originalPlates = storage(
      new StorageBufferAttribute(plates.slice(), 4),
      "vec4",
      allocated * 3,
    ).toReadOnly();
    const plateAttribute = new StorageBufferAttribute(plates.slice(), 4),
      plate = storage(plateAttribute, "vec4", allocated * 3);
    const sequence = uniform(0),
      request = uniform(!options.disabled),
      planeOffset = uniform(offset);
    const system = createPlateSplit({
      cellCount,
      plateCount: allocated,
      request,
      sequence,
      parent: uint(parent),
      normal: uniform(new Vector3(...normal)),
      offset: planeOffset,
      active: (p) => plate.element(p.mul(3).add(1)).w.greaterThan(0),
      cell: (slot) => ({
        plate: cells.element(slot.mul(3)).w,
        position: cells.element(slot.mul(3)).xyz,
      }),
      initializeDaughter: (p, d) => {
        for (let k = 0; k < 3; k++)
          plate.element(d.mul(3).add(k)).assign(plate.element(p.mul(3).add(k)));
      },
      transfer: (slot, _p, d) => {
        cells.element(slot.mul(3)).w.assign(d);
      },
    });
    const restore = Fn(() => {
      const slot = uint(instanceIndex);
      for (let k = 0; k < 3; k++)
        cells.element(slot.mul(3).add(k)).assign(original.element(slot.mul(3).add(k)));
      If(slot.lessThan(allocated), () => {
        for (let k = 0; k < 3; k++)
          plate.element(slot.mul(3).add(k)).assign(originalPlates.element(slot.mul(3).add(k)));
      });
    })()
      .compute(cellCount)
      .setName("plateSimSplitFixtureRestore");
    const execute = () => renderer.compute(system.passes as never);
    const reset = () => {
      sequence.value = 0;
      system.reset(renderer);
      renderer.compute(restore as never);
    };
    const read = async () => ({
      cells: new Uint32Array(await renderer.getArrayBufferAsync(cellAttribute)),
      plates: new Uint32Array(await renderer.getArrayBufferAsync(plateAttribute)),
      control: Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(system.controlAttribute)),
      ),
      counts: Array.from(
        new Uint32Array(await renderer.getArrayBufferAsync(system.countAttribute)),
      ),
    });
    const same = (a: Uint32Array, b: Uint32Array) =>
      a.length === b.length && a.every((v, i) => v === b[i]);
    const sameObservation = (
      a: Awaited<ReturnType<typeof read>>,
      b: Awaited<ReturnType<typeof read>>,
    ) =>
      same(a.cells, b.cells) &&
      same(a.plates, b.plates) &&
      JSON.stringify(a.control) === JSON.stringify(b.control) &&
      JSON.stringify(a.counts) === JSON.stringify(b.counts);
    try {
      execute();
      const first = await read();
      execute();
      const repeated = await read();
      reset();
      execute();
      const restarted = await read();
      const expected = values.slice(),
        expectedPlates = plates.slice();
      const eligible = parent < allocated && plates[parent * 12 + 7] > 0 && !options.disabled;
      let left = 0,
        right = 0;
      for (let i = 0; i < values.length; i += 12)
        if (values[i + 3] === parent) {
          const side = normal.reduce((s, v, k) => s + v * values[i + k], 0) > offset;
          if (side) right++;
          else left++;
        }
      const daughter =
        Array.from({ length: allocated }, (_, p) => p).find((p) => plates[p * 12 + 7] === 0) ??
        allocated;
      const split = eligible && daughter < allocated && left > 0 && right > 0 && !options.invalid;
      if (split) {
        expectedPlates.set(plates.subarray(parent * 12, parent * 12 + 12), daughter * 12);
        for (let i = 0; i < values.length; i += 12)
          if (
            values[i + 3] === parent &&
            normal.reduce((s, v, k) => s + v * values[i + k], 0) > offset
          )
            expected[i + 3] = daughter;
      }
      const reason =
        options.invalid && eligible
          ? 3
          : !eligible
            ? 0
            : daughter === allocated
              ? 1
              : !left || !right
                ? 2
                : 0;
      const state = options.disabled ? 0 : options.invalid && eligible ? 4 : 3;
      const ownershipAndMaterialExact = same(first.cells, new Uint32Array(expected.buffer));
      const inheritedMotionExact = same(first.plates, new Uint32Array(expectedPlates.buffer));
      const timings: unknown[] = [],
        repetitions = 32;
      if (time && options.benchmark) {
        for (let i = 0; i < 64; i++) {
          reset();
          execute();
        }
        await renderer.getArrayBufferAsync(system.controlAttribute);
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await time(() => {
              for (let i = 0; i < repetitions; i++) {
                reset();
                execute();
              }
            }),
          );
      }
      const record = {
        name,
        cellCount,
        normal,
        offset,
        parent,
        daughter,
        left,
        right,
        split,
        control: first.control,
        counts: first.counts,
        ownershipAndMaterialExact,
        inheritedMotionExact,
        repeated: sameObservation(first, repeated),
        reset: sameObservation(first, restarted),
        bytes: system.bytes,
        repetitions,
        timings,
        pass:
          ownershipAndMaterialExact &&
          inheritedMotionExact &&
          sameObservation(first, repeated) &&
          sameObservation(first, restarted) &&
          first.control[0] === state &&
          first.control[8] === +split &&
          first.control[9] === reason,
      };
      cases.push(record);
      if (options.lifecycle) {
        // A second GPU transaction reuses the next inactive slot, without
        // changing the first daughter or adding to any material/velocity.
        sequence.value = 1;
        planeOffset.value = -0.4;
        execute();
        const next = await read();
        expectedPlates.set(plates.subarray(parent * 12, parent * 12 + 12), 3 * 12);
        for (let i = 0; i < expected.length; i += 12)
          if (expected[i + 3] === parent && expected[i] > Math.fround(-0.4)) expected[i + 3] = 3;
        execute();
        const duplicate = await read();
        cases.push({
          name: "next sequence allocates next slot; prior daughter is immutable",
          control: next.control,
          pass:
            same(next.cells, new Uint32Array(expected.buffer)) &&
            same(next.plates, new Uint32Array(expectedPlates.buffer)) &&
            next.control[0] === 3 &&
            next.control[1] === 1 &&
            next.control[3] === 3 &&
            next.control[8] === 2 &&
            sameObservation(next, duplicate),
        });
      }
      return record;
    } finally {
      system.dispose();
      restore.dispose();
    }
  };
  await run("partial workgroup / inactive-slot reuse / sequence zero", small, { lifecycle: true });
  await run("equivalent scaled plane", small, { normal: [4, 0, 0] });
  await run("oblique plane", small, { normal: [3, 4, 0], offset: 0.125 });
  await run("empty cut", small, { offset: 2 });
  await run("slot exhaustion", small, { full: true });
  await run("no eligible parent", small, { parent: 48 });
  await run("inactive parent", small, { parent: 3 });
  await run("disabled request", small, { disabled: true });
  await run("zero normal rejected", small, { normal: [0, 0, 0], invalid: true });
  await run("nonfinite normal rejected", small, { normal: [Infinity, 0, 0], invalid: true });
  const invalid = small.slice();
  invalid[0] = NaN;
  invalid[3] = 2;
  await run("invalid geometry preserves all input", invalid, { invalid: true });
  const n = 2 ** level,
    width = 2 * n + 1,
    sphere = new Float32Array(width * width * 12),
    canonical = [0, 0],
    center = [0, 0, 0];
  for (let slot = 0; slot < width * width; slot++) {
    const i = (slot % width) - n,
      j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, canonical);
    hexCenter(i, j, level, center);
    const owner =
      canonical[0] !== i || canonical[1] !== j
        ? 48
        : center[2] > 0.1
          ? 2
          : center[1] > 0.25
            ? 4
            : 0;
    sphere.set(
      [
        ...center,
        owner,
        30 + (slot % 19),
        slot % 7,
        slot % 13,
        (slot % 13) * 0.2,
        ...center,
        slot % 5,
      ],
      slot * 12,
    );
  }
  await run("canonical spherical grid / folded seams / immutable material", sphere, {
    benchmark: true,
  });
  return { level, cases, pass: cases.every((c) => c.pass) };
}
