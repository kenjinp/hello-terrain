import { Fn, If, instanceIndex, storage, uint, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateBoundaryStress } from "../systems/plateBoundaryStress";

/** Real wide atomic point-force moments: a tensile force dipole has zero net
 * force/torque but nonzero membrane stress. Includes shared-range isolation,
 * scaling, translated/rotated coordinates, rejected input and exact reset. */
export async function checkBoundaryStress(
  renderer: WebGPURenderer,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases: { pass: boolean; [key: string]: unknown }[] = [];
  const count = 48,
    prefix = 7,
    suffix = 5,
    words = count * 18 + 1;
  const radius = 6371,
    area = 2e6,
    center = [0.1, 0.2, 1],
    samples = 257;
  const values = new Float32Array(samples * 8);
  for (let i = 0; i < samples; i++) {
    const p = i % 4,
      sign = (Math.floor(i / 4) % 2) * 2 - 1;
    const position = [...center];
    position[0] += sign * 0.1;
    let force = [sign * 6e18, 0, 0];
    if (p === 1) force = force.map((v) => -v);
    if (p === 2) {
      position.push(position.shift()!);
      force.push(force.shift()!);
    }
    if (p === 3) {
      position.splice(0, 3, ...center);
      force = [3e12, -4e12, 5e12];
    }
    values.set([...position, p, ...force, 0], i * 8);
  }
  const run = async (invalid: boolean, radiusScale: number, areaScale: number) => {
    const inputData = values.slice();
    if (invalid) inputData[4] = 1e35;
    const input = storage(
      new StorageBufferAttribute(inputData, 4),
      "vec4",
      samples * 2,
    ).toReadOnly();
    const counterData = new Uint32Array(prefix + words + suffix).fill(0xaabbccdd);
    const counterAttribute = new StorageBufferAttribute(counterData, 1);
    const moments = createPlateBoundaryStress({
      count,
      maximumContributions: samples,
      counterAttribute,
      wordOffset: prefix,
    });
    const attribute = new StorageBufferAttribute(new Float32Array(count * 12).fill(99), 4);
    const output = storage(attribute, "vec4", count * 3);
    const accumulate = Fn(() => {
      const slot = uint(instanceIndex),
        point = input.element(slot.mul(2));
      moments.add(uint(point.w), point.xyz, input.element(slot.mul(2).add(1)).xyz);
    })()
      .compute(samples)
      .setName("plateSimBoundaryStressAccumulateCheck");
    const publish = Fn(() => {
      If(moments.failed.not(), () => {
        const plate = uint(instanceIndex);
        const baseCenter = vec3(...center),
          rotated = vec3(center[1], center[2], center[0]);
        const at = baseCenter.toVar();
        If(plate.equal(2), () => at.assign(rotated));
        const rows = moments.stress(plate, at, vec3(area * areaScale).x, radius * radiusScale);
        for (let row = 0; row < 3; row++)
          output.element(plate.mul(3).add(row)).assign(vec4(rows[row], 0));
      });
    })()
      .compute(count)
      .setName("plateSimBoundaryStressPublishCheck");
    const expected = Array.from({ length: 4 }, () => Array.from({ length: 3 }, () => [0, 0, 0]));
    const net = Array.from({ length: 4 }, () => [0, 0, 0]);
    const torque = Array.from({ length: 4 }, () => [0, 0, 0]);
    for (let i = 0; i < inputData.length; i += 8) {
      const p = inputData[i + 3],
        r = Array.from(inputData.slice(i, i + 3)),
        f = Array.from(inputData.slice(i + 4, i + 7));
      const c = p === 2 ? [center[1], center[2], center[0]] : center;
      for (let k = 0; k < 3; k++) {
        net[p][k] += f[k];
        torque[p][k] += r[(k + 1) % 3] * f[(k + 2) % 3] - r[(k + 2) % 3] * f[(k + 1) % 3];
        for (let j = 0; j < 3; j++)
          expected[p][k][j] +=
            ((((r[k] - Math.fround(c[k])) * f[j] + (r[j] - Math.fround(c[j])) * f[k]) / 2) *
              (radius * radiusScale * 1000)) /
            (area * areaScale * 1e6);
      }
    }
    try {
      const execute = () => renderer.compute([moments.reset, accumulate, publish] as never);
      execute();
      const first = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
      const raw = new Uint32Array(await renderer.getArrayBufferAsync(counterAttribute));
      execute();
      const repeat =
        JSON.stringify(first) ===
        JSON.stringify(Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute))));
      const isolated =
        raw.slice(0, prefix).every((v) => v === 0xaabbccdd) &&
        raw.slice(prefix + words).every((v) => v === 0xaabbccdd);
      let error = 0;
      for (let p = 0; p < 4; p++) {
        const scale = Math.max(1e4, ...expected[p].flat().map(Math.abs));
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++)
            error = Math.max(
              error,
              Math.abs(first[p * 12 + i * 4 + j] - expected[p][i][j]) / scale,
            );
      }
      const timings: unknown[] = [],
        repetitions = 128;
      if (time && !invalid && radiusScale === 1 && areaScale === 1)
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await time(() => {
              for (let i = 0; i < repetitions; i++) execute();
            }),
          );
      const record = {
        invalid,
        radiusScale,
        areaScale,
        repeat,
        isolated,
        error,
        bytes: moments.bytes,
        expected,
        actual: first.slice(0, 48),
        net,
        torque,
        repetitions,
        timings,
        pass:
          repeat &&
          isolated &&
          (invalid
            ? raw[prefix + count * 18] === 1 && first.every((v) => v === 99)
            : raw[prefix + count * 18] === 0 &&
              error < 2e-5 &&
              first.slice(48).every((v) => v === 0)),
      };
      cases.push(record);
      return record;
    } finally {
      moments.dispose();
      accumulate.dispose();
      publish.dispose();
    }
  };
  const paired = await run(false, 1, 1);
  await run(false, 2, 1);
  await run(false, 1, 2);
  await run(true, 1, 1);
  // Plate one has 32 exactly opposite pairs and zero net force/torque, yet
  // negative (compressive) xx stress. Plate two is its rotated tensile version.
  cases.push({
    name: "balanced force dipoles survive zero torque",
    pass:
      paired.net[1].every((v) => v === 0) &&
      paired.net[2].every((v) => v === 0) &&
      Math.hypot(...paired.torque[1]) < 1e-7 * 6e18 &&
      Math.hypot(...paired.torque[2]) < 1e-7 * 6e18 &&
      paired.actual[12] < 0 &&
      paired.actual[24 + 10] > 0,
  });
  return { cases, pass: cases.every((c) => c.pass) };
}
