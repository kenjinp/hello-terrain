import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import { COUNTER_RESIST, COUNTERS_PER_PLATE, CRUST_KM_PER_HEIGHT, FORCE_SCALE } from "../constants";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { uploadPlates } from "../plates/motion";
import { createMoveCrust } from "../systems/moveCrust";
import { createWorld } from "../world";

/** Uniform continental pressure cannot torque closed irregular plates. Actual
 * movement geometry visits all edges/seams/triple junctions. Kinematics are
 * stationary and the same column lies on both sides of every boundary. */
export async function checkPressureClosure(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases = [];
  for (const thickness of [40, 70, 0]) {
    const world = createWorld(
      level,
      { erosion: 0, sediment: 0, collapse: 0, creep: 0 },
      false,
      true,
    );
    const canonical = [0, 0],
      center = [0, 0, 0];
    for (let slot = 0; slot < world.slotCount; slot++) {
      const i = (slot % world.width) - world.n,
        j = Math.floor(slot / world.width) - world.n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      hexCenter(i, j, level, center);
      const [x, y, z] = center;
      const owner =
        x > 0.15 + 0.12 * Math.sin(5 * y) * Math.cos(3 * z)
          ? 1
          : y > 0.2 + 0.1 * Math.sin(4 * z)
            ? 2
            : 3;
      world.rest.data.set([...packDirectionCpu(x, y, z), 0, owner], slot * 4);
      world.crust.data.set(
        [thickness / CRUST_KM_PER_HEIGHT, 0, materialWordCpu(thickness ? owner : 0, 0), 80],
        slot * 4,
      );
    }
    uploadPlates(
      world,
      [0, 1, 2].map(() => ({
        active: true,
        rotation: [0, 0, 0, 1],
        spin: [0, 0, 0],
        load: [0, 0, 0],
        flow: [0, 0, 0],
        flowTarget: [0, 0, 0],
        strain: 0,
        anchor: [1, 0, 0],
      })),
      "all",
    );
    const move = createMoveCrust(world);
    const execute = () => {
      world.counters.data.fill(0);
      world.counters.attribute.needsUpdate = true;
      renderer.compute(move as never);
    };
    const read = async () => {
      const counters = new Int32Array(await renderer.getArrayBufferAsync(world.counters.attribute));
      return Array.from({ length: 3 }, (_, p) =>
        Array.from(
          counters.slice(
            p * COUNTERS_PER_PLATE + COUNTER_RESIST,
            p * COUNTERS_PER_PLATE + COUNTER_RESIST + 3,
          ),
        ),
      );
    };
    try {
      execute();
      const first = await read();
      execute();
      const second = await read();
      const repeat = JSON.stringify(first) === JSON.stringify(second);
      const timings: unknown[] = [],
        repetitions = 32;
      if (time && thickness === 70) {
        // Fixed warmup avoids reporting the device's initial clock/cache ramp
        // as steady movement cost; no observation chooses simulation work.
        for (let i = 0; i < 128; i++) renderer.compute(move as never);
        await renderer.getArrayBufferAsync(world.counters.attribute);
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await time(() => {
              for (let i = 0; i < repetitions; i++) renderer.compute(move as never);
            }),
          );
      }
      const total = [0, 1, 2].map((k) => first.reduce((sum, row) => sum + row[k], 0));
      cases.push({
        thickness,
        raw: first,
        torques: first.map((row) => row.map((v) => v / FORCE_SCALE)),
        total,
        repeat,
        timings,
        repetitions,
        pass: first.flat().every((v) => v === 0) && total.every((v) => v === 0) && repeat,
      });
    } finally {
      move.dispose();
    }
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
