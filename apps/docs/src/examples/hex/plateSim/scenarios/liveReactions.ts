import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import { CRUST_KM_PER_HEIGHT, PLATE_SIM_MAX_RATE } from "../constants";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { uploadPlates } from "../plates/motion";
import { createStepRuntime } from "../systems/stepRuntime";
import { createWorld } from "../world";

/** Live motion/age/census/force composition with a closed-form free-plate solution. */
export async function checkLiveReactions(renderer: WebGPURenderer, level = 8) {
  const cases = [];
  for (const fast of [false, true]) {
    const world = createWorld(
      level,
      { erosion: 0, sediment: 0, collapse: 0, creep: 0 },
      false,
      true,
    );
    const duration = 0.5,
      initialSpin = fast ? 0.05 : 0,
      flow = fast ? 0.03 : 0.001;
    const canonical = [0, 0],
      center = [0, 0, 0],
      valid: number[] = [];
    const column = Math.fround(40 / CRUST_KM_PER_HEIGHT);
    for (let slot = 0; slot < world.slotCount; slot++) {
      const i = (slot % world.width) - world.n,
        j = Math.floor(slot / world.width) - world.n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      hexCenter(i, j, level, center);
      world.rest.data.set([...packDirectionCpu(center[0], center[1], center[2]), 0, 1], slot * 4);
      world.crust.data.set([column, 0, materialWordCpu(1, 0), 80], slot * 4);
      valid.push(slot);
    }
    uploadPlates(
      world,
      [
        {
          active: true,
          rotation: [0, 0, 0, 1],
          spin: [0, 0, initialSpin],
          load: [0, 0, 0],
          flow: [0, 0, flow],
          flowTarget: [0, 0, flow],
          strain: 0,
          anchor: [1, 0, 0],
        },
      ],
      "all",
    );
    world.clock.data[8] = 1;
    world.uniforms.forcesEnabled.value = true;
    for (const key of ["erosionRate", "hotspotRate", "arcRate", "mountainRate"] as const)
      world.uniforms[key].value = 0;
    const runtime = createStepRuntime(world);
    const initialStep =
      (Math.fround(world.maxStepYears) / 2) *
      (initialSpin > PLATE_SIM_MAX_RATE
        ? Math.fround(PLATE_SIM_MAX_RATE) / Math.fround(initialSpin)
        : 1);
    const expectedAngle =
      Math.fround(initialSpin) * initialStep + Math.fround(flow) * (duration - initialStep);
    const batches = Math.ceil(duration / initialStep) * 4 + 16;
    const execute = () => {
      world.plates.attribute.clearUpdateRanges();
      world.plates.attribute.needsUpdate = true;
      world.plateFlow.attribute.needsUpdate = true;
      for (const pair of [world.rest, world.crust, world.tag])
        pair.attributes[0].needsUpdate = true;
      world.counters.data.fill(0);
      world.counters.attribute.needsUpdate = true;
      runtime.resetAuxiliaryState(renderer);
      runtime.request(renderer, duration);
      runtime.tick(renderer, batches);
    };
    try {
      const repetitions = [];
      for (let repetition = 0; repetition < 2; repetition++) {
        execute();
        const source = Array.from(
          new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute)),
        );
        const reaction = Array.from(
          new Float32Array(await renderer.getArrayBufferAsync(runtime.reactions.controlAttribute)),
        );
        const crust = new Float32Array(
          await renderer.getArrayBufferAsync(world.crust.attributes[0]),
        );
        const clock = source.slice(world.clock.offset, world.clock.offset + 16);
        const actualAngle = 2 * Math.atan2(source[2], source[3]);
        let total = 0,
          maximumColumnError = 0;
        for (const slot of valid) {
          total += crust[slot * 4];
          maximumColumnError = Math.max(maximumColumnError, Math.abs(crust[slot * 4] / column - 1));
        }
        const inventoryError = Math.abs(total / (valid.length * column) - 1);
        repetitions.push({
          source: source.slice(0, 24),
          clock,
          reaction,
          actualAngle,
          expectedAngle,
          angleError: Math.abs(actualAngle - expectedAngle),
          inventoryError,
          maximumColumnError,
        });
      }
      const first = repetitions[0],
        repeat = JSON.stringify(first) === JSON.stringify(repetitions[1]);
      cases.push({
        fast,
        initialSpin,
        flow,
        initialStep,
        batches,
        repeat,
        ...first,
        pass:
          first.clock[0] + first.clock[1] === duration &&
          first.clock[7] === 0 &&
          first.clock[14] === 0 &&
          first.reaction[0] === 3 &&
          first.reaction[3] === first.clock[10] &&
          Math.abs(first.source[6] - flow) < 1e-8 &&
          first.angleError < 2e-7 &&
          first.inventoryError < 2e-6 &&
          first.maximumColumnError < 2e-5 &&
          repeat,
      });
    } finally {
      runtime.dispose();
    }
  }
  return { level, cases, pass: cases.every((x) => x.pass) };
}
