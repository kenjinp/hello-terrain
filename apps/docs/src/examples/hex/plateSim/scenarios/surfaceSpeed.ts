import { hexCanonical, hexCenter, hexNeighbor } from "@hello-terrain/hex";
import { storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { uploadPlates } from "../plates/motion";
import { CRUST_KM_PER_HEIGHT, PLATE_SIM_MAX_RATE } from "../constants";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { createMaximumBound } from "../systems/maximumBound";
import { createSurfaceSpeed } from "../systems/surfaceSpeed";
import { createStepRuntime } from "../systems/stepRuntime";
import { createWorld } from "../world";

/** Actual spherical ownership/motion, independent double geometric and speed
 * bounds, exact lifecycle and invalid publication. No observation schedules
 * the reductions; all requests follow a fixed GPU command list. */
export async function checkSurfaceSpeed(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [];
  // Separate workgroups must not let -0 mask a positive float maximum.
  for (const invalid of [false, true]) {
    const values = new Float32Array(513).fill(-0);
    values[500] = 1.25;
    if (invalid) values[3] = NaN;
    const input = storage(
      new StorageBufferAttribute(values, 1),
      "float",
      values.length,
    ).toReadOnly();
    const system = createMaximumBound(
      values.length,
      uint(1).equal(1),
      (slot) => input.element(slot),
      "plateSimMaximumFixture",
    );
    renderer.compute(system.passes as never);
    const raw = new Uint32Array(await renderer.getArrayBufferAsync(system.attribute));
    cases.push({
      name: invalid ? "nonfinite maximum input fails" : "signed-zero / partial-workgroup maximum",
      raw: Array.from(raw),
      pass: new Float32Array(raw.buffer)[0] === 1.25 && raw[1] === +invalid,
    });
    system.dispose();
  }
  const world = createWorld(level, { erosion: 0, sediment: 0, collapse: 0, creep: 0 }, false, true),
    system = createSurfaceSpeed(world);
  const centers = new Float32Array(world.slotCount * 3),
    valid = new Uint8Array(world.slotCount),
    canonical = [0, 0],
    center = [0, 0, 0],
    neighbor = [0, 0],
    at = [0, 0, 0];
  let maximumChord = 0;
  for (let slot = 0; slot < world.slotCount; slot++) {
    const i = (slot % world.width) - world.n,
      j = Math.floor(slot / world.width) - world.n;
    hexCanonical(i, j, level, canonical);
    if (canonical[0] !== i || canonical[1] !== j) continue;
    valid[slot] = 1;
    hexCenter(i, j, level, center);
    centers.set(center, slot * 3);
    for (let k = 0; k < 6; k++)
      if (hexNeighbor(i, j, level, k, neighbor)) {
        hexCenter(neighbor[0], neighbor[1], level, at);
        maximumChord = Math.max(
          maximumChord,
          Math.hypot(center[0] - at[0], center[1] - at[1], center[2] - at[2]),
        );
      }
  }
  const read = async () => ({
    state: Array.from(new Float32Array(await renderer.getArrayBufferAsync(system.attribute))),
    clock: Array.from(
      new Float32Array(await renderer.getArrayBufferAsync(world.clock.attribute)).slice(
        world.clock.offset,
        world.clock.offset + 16,
      ),
    ),
    geometry: Array.from(
      new Uint32Array(await renderer.getArrayBufferAsync(system.geometryAttribute)),
    ),
    speed: Array.from(new Uint32Array(await renderer.getArrayBufferAsync(system.speedAttribute))),
  });
  try {
    for (const mode of [
      "slow before geometry",
      "compact axial",
      "compact oblique",
      "whole sphere",
      "stationary",
    ]) {
      const axis = mode === "compact oblique" ? [0.36, 0.48, 0.8] : [0, 0, 1],
        rate = mode === "stationary" ? 0 : mode === "slow before geometry" ? 0.01 : 0.5;
      const spin = axis.map((v) => Math.fround(v * rate)),
        other = [0, 0, mode === "stationary" ? 0 : 0.001];
      let expected = 0,
        maximumCenterSpeed = 0,
        owned = 0;
      const cover = maximumChord < Math.SQRT2 ? Math.max(maximumChord, world.reach) : 2;
      for (let slot = 0; slot < world.slotCount; slot++)
        if (valid[slot]) {
          const r = centers.subarray(slot * 3, slot * 3 + 3),
            p =
              mode === "whole sphere" || axis.reduce((s, v, k) => s + v * r[k], 0) > 0.985 ? 1 : 2;
          world.rest.data[slot * 4 + 3] = p;
          owned += +(p === 1);
          const w = p === 1 ? spin : other,
            omega = Math.hypot(...w),
            speed = Math.hypot(
              w[1] * r[2] - w[2] * r[1],
              w[2] * r[0] - w[0] * r[2],
              w[0] * r[1] - w[1] * r[0],
            );
          maximumCenterSpeed = Math.max(maximumCenterSpeed, speed);
          expected = Math.max(expected, Math.min(omega, speed + omega * cover));
        }
      if (rate <= PLATE_SIM_MAX_RATE)
        expected = Math.max(Math.hypot(...spin), Math.hypot(...other));
      uploadPlates(
        world,
        [spin, other].map((w) => ({
          active: true,
          rotation: [0, 0, 0, 1],
          spin: w as [number, number, number],
          load: [0, 0, 0],
          flow: [0, 0, 0],
          flowTarget: [0, 0, 0],
          strain: 0,
          anchor: [0, 0, 1],
        })),
        "all",
      );
      world.rest.attributes[0].needsUpdate = true;
      world.clock.data.fill(0);
      world.clock.data[2] = 1;
      world.clock.data[8] = 1;
      world.clock.attribute.addUpdateRange(world.clock.offset, 16);
      world.clock.attribute.needsUpdate = true;
      const execute = () => {
        system.reset(renderer);
        renderer.compute(system.passes as never);
      };
      execute();
      const first = await read();
      renderer.compute(system.passes as never);
      const idle = await read();
      execute();
      const repeated = await read();
      const actual = first.clock[15],
        geometry = new Float32Array(new Uint32Array(first.geometry).buffer)[0];
      const timings: unknown[] = [],
        repetitions = 32;
      if (time && (mode === "compact oblique" || mode === "slow before geometry")) {
        for (let i = 0; i < 64; i++) execute();
        await renderer.getArrayBufferAsync(system.attribute);
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await time(() => {
              for (let i = 0; i < repetitions; i++) execute();
            }),
          );
      }
      cases.push({
        name: mode,
        owned,
        maximumChord,
        geometry,
        expected,
        actual,
        maximumCenterSpeed,
        globalAngularBound: Math.hypot(...spin),
        bytes: system.bytes,
        repetitions,
        timings,
        pass:
          Math.abs(geometry - (mode === "slow before geometry" ? 0 : maximumChord)) < 2e-6 &&
          Math.abs(actual - expected) < 2e-6 &&
          actual >= maximumCenterSpeed - 2e-7 &&
          first.speed[1] === 0 &&
          first.state[1] === 0 &&
          JSON.stringify(first) === JSON.stringify(idle) &&
          JSON.stringify(first) === JSON.stringify(repeated),
      });
      if (mode === "compact axial") {
        // A new physical sequence recomputes the bound from GPU motion.
        world.plates.data[6] = 0.25;
        world.clock.data[10] = 1;
        world.plates.attribute.addUpdateRange(6, 1);
        world.plates.attribute.addUpdateRange(world.clock.offset + 10, 1);
        world.plates.attribute.needsUpdate = true;
        renderer.compute(system.passes as never);
        const changed = await read();
        cases.push({
          name: "new physical sequence samples changed motion",
          actual: changed.clock[15],
          pass: changed.state[1] === 1 && Math.abs(changed.clock[15] - actual / 2) < 2e-6,
        });
        world.plates.data[6] = NaN;
        world.clock.data[10] = 2;
        world.plates.attribute.addUpdateRange(6, 1);
        world.plates.attribute.addUpdateRange(world.clock.offset + 10, 1);
        world.plates.attribute.needsUpdate = true;
        renderer.compute(system.passes as never);
        const failed = await read();
        cases.push({
          name: "invalid motion retains the prior published bound",
          pass:
            failed.state[3] === 1 &&
            failed.state[1] === 1 &&
            failed.clock[15] === changed.clock[15],
        });
      }
    }
    // Real conservative movement with a small, rapidly rotating plate. Its
    // angular speed is large while the occupied cap's surface speed is small.
    const column = Math.fround(40 / CRUST_KM_PER_HEIGHT),
      duration = 0.1;
    // Requests now retain their low component. Compare the exact represented
    // pair, not the single-float truncation that the old API discarded.
    const representedTime = (time: number) =>
      Math.fround(time) + Math.fround(time - Math.fround(time));
    let count = 0;
    for (let slot = 0; slot < world.slotCount; slot++)
      if (valid[slot]) {
        const r = centers.subarray(slot * 3, slot * 3 + 3),
          owner = r[2] > 0.985 ? 1 : 2;
        count++;
        world.rest.data.set([...packDirectionCpu(r[0], r[1], r[2]), 0, owner], slot * 4);
        world.crust.data.set([column, 0, materialWordCpu(owner, 0), 80], slot * 4);
      }
    uploadPlates(
      world,
      [0.5, 0.001].map((rate) => ({
        active: true,
        rotation: [0, 0, 0, 1],
        spin: [0, 0, rate],
        load: [0, 0, 0],
        flow: [0, 0, rate],
        flowTarget: [0, 0, rate],
        strain: 0,
        anchor: [0, 0, 1],
      })),
      "all",
    );
    world.clock.data.fill(0);
    world.clock.data[8] = 1;
    world.clock.attribute.addUpdateRange(world.clock.offset, 16);
    world.clock.attribute.needsUpdate = true;
    for (const pair of [world.rest, world.crust, world.tag]) pair.attributes[0].needsUpdate = true;
    world.counters.data.fill(0);
    world.counters.attribute.needsUpdate = true;
    for (const key of ["mountainRate", "erosionRate", "arcRate", "hotspotRate"] as const)
      world.uniforms[key].value = 0;
    world.uniforms.forcesEnabled.value = false;
    world.uniforms.mantleEnabled.value = false;
    const runtime = createStepRuntime(world);
    try {
      runtime.resetAuxiliaryState(renderer);
      // This fixture asks for an exact endpoint. Relative request accounting
      // is covered separately by the clock's compensated-sum error tests.
      runtime.request(renderer, duration, true);
      runtime.tick(renderer, 512);
      const clock = await runtime.observe(renderer),
        crust = new Float32Array(await renderer.getArrayBufferAsync(world.crust.attributes[0]));
      let total = 0,
        minimum = Infinity;
      for (let slot = 0; slot < world.slotCount; slot++)
        if (valid[slot]) {
          total += crust[slot * 4];
          minimum = Math.min(minimum, crust[slot * 4]);
        }
      const inventoryError = Math.abs(total / (count * column) - 1),
        oldStep = ((world.maxStepYears / 2) * PLATE_SIM_MAX_RATE) / 0.5;
      cases.push({
        name: "live compact-plate transport is positive and conservative",
        clock: Array.from(clock.slice(0, 16)),
        inventoryError,
        minimum,
        oldAngularBoundStep: oldStep,
        oldStepCount: Math.ceil(duration / oldStep),
        pass:
          clock[0] + clock[1] === representedTime(duration) &&
          clock[7] === 0 &&
          clock[14] === 0 &&
          inventoryError < 2e-6 &&
          minimum >= 0 &&
          clock[10] < Math.ceil(duration / oldStep) &&
          clock[15] < 0.2,
      });
      world.plates.data[6] = NaN;
      world.plates.attribute.addUpdateRange(6, 1);
      world.plates.attribute.needsUpdate = true;
      runtime.request(renderer, 0.05);
      runtime.tick(renderer, 16);
      const failed = await runtime.observe(renderer),
        after = new Uint32Array(await renderer.getArrayBufferAsync(world.crust.attributes[0])),
        before = new Uint32Array(crust.buffer);
      runtime.tick(renderer, 16);
      const idle = await runtime.observe(renderer);
      cases.push({
        name: "invalid live speed stops before motion and retains requested time",
        clock: Array.from(failed.slice(0, 16)),
        pass:
          failed[7] === 5 &&
          failed[14] === 1 &&
          failed[0] === clock[0] &&
          failed[1] === clock[1] &&
          failed[10] === clock[10] &&
          failed[2] + failed[3] === representedTime(0.05) &&
          failed[15] === clock[15] &&
          after.every((v, i) => v === before[i]) &&
          JSON.stringify(Array.from(failed)) === JSON.stringify(Array.from(idle)),
      });
    } finally {
      runtime.dispose();
    }
  } finally {
    system.dispose();
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
