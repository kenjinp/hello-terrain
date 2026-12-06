import { hexCanonical } from "@hello-terrain/hex";
import { hexCenter } from "@hello-terrain/hex/tsl";
import { bool, float, int, vec4 } from "three/tsl";
import type { WebGPURenderer } from "three/webgpu";
import { transportCrust } from "../behaviours/transport";
import { PLATE_SIM_MAX_RATE } from "../constants";
import { materialWordCpu } from "../material";
import { uploadPlates } from "../plates/motion";
import { createWorld } from "../world";

/** Rigid rotation has zero divergence and must preserve every uniform column. */
export async function checkTransportPrecision(renderer: WebGPURenderer, level = 8) {
  const cases = [];
  for (const spin of [
    [0, 0, 0.05],
    [0.03, -0.04, 0.02],
  ] as [number, number, number][]) {
    const world = createWorld(level, { erosion: 0, sediment: 0, collapse: 0, creep: 0 });
    const columns = [0.9375, 0.0625, 0.03125],
      valid: number[] = [],
      canonical = [0, 0];
    for (let slot = 0; slot < world.slotCount; slot++) {
      const i = (slot % world.width) - world.n,
        j = Math.floor(slot / world.width) - world.n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      world.rest.data.set([0, 0, columns[1], 1], slot * 4);
      world.crust.data.set([columns[0], 0, materialWordCpu(1, 0), 80], slot * 4);
      world.tag.data[slot * 4 + 3] = columns[2];
      valid.push(slot);
    }
    uploadPlates(
      world,
      [
        {
          active: true,
          rotation: [0, 0, 0, 1],
          spin,
          load: [0, 0, 0],
          flow: spin,
          flowTarget: spin,
          strain: 0,
          anchor: [1, 0, 0],
        },
      ],
      "all",
    );
    world.uniforms.mountainRate.value = 0;
    const steps = Math.ceil(
      0.5 / ((world.maxStepYears * PLATE_SIM_MAX_RATE) / Math.hypot(...spin) / 2),
    );
    world.uniforms.years.value = 0.5 / steps;
    const move = world
      .forEachCell((slot, cell) => {
        const center = hexCenter(cell, int(level)).toVar();
        const { rock } = transportCrust(world, slot, cell, center, float(1), bool(false));
        world.crust.write[1].element(slot).assign(vec4(rock, 0));
      })
      .setName("plateSimTransportPrecisionMove");
    const apply = world
      .forEachCell((slot) => {
        const rock = world.crust.read[1].element(slot).xyz;
        world.crust.write[0].element(slot).x.assign(rock.x);
        world.rest.write[0].element(slot).z.assign(rock.y);
        world.tag.write[0].element(slot).w.assign(rock.z);
      })
      .setName("plateSimTransportPrecisionApply");
    try {
      for (let i = 0; i < steps; i++) renderer.compute([move, apply] as never);
      const result = new Float32Array(
        await renderer.getArrayBufferAsync(world.crust.attributes[1]),
      );
      const totals = [0, 0, 0];
      let maximumColumnError = 0;
      for (const slot of valid)
        for (let k = 0; k < 3; k++) {
          totals[k] += result[slot * 4 + k];
          maximumColumnError = Math.max(
            maximumColumnError,
            Math.abs(result[slot * 4 + k] / columns[k] - 1),
          );
        }
      const inventoryError = Math.max(
        ...totals.map((total, k) => Math.abs(total / (valid.length * columns[k]) - 1)),
      );
      cases.push({
        spin,
        steps,
        maximumColumnError,
        inventoryError,
        pass: maximumColumnError < 2e-5 && inventoryError < 2e-6,
      });
    } finally {
      move.dispose();
      apply.dispose();
    }
  }
  return { level, cases, pass: cases.every((item) => item.pass) };
}
