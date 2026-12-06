import { type WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_MAX_HOTSPOTS, PLATE_SIM_MAX_PLATES } from "../constants";
import { pulseHotspots } from "../behaviours/hotspots";
import { uploadPlates } from "../plates/motion";
import { createHotspotSources } from "../systems/hotspotSources";
import { createPlateRotation } from "../systems/plateRotation";
import type { Plate } from "../types";
import { createWorld } from "../world";

/** Runtime storage contract, including partial uploads and passive-marker ranges. */
export async function checkPlateSources(renderer: WebGPURenderer) {
  const results = [];
  for (const tracked of [false, true]) {
    const world = createWorld(1, {}, tracked);
    const plate: Plate = {
      active: true,
      rotation: [0, 0, 0, 1],
      spin: [0, 0, 0.01],
      load: [0, 0, 0],
      flow: [0, 0, 0.01],
      flowTarget: [0, 0, 0.01],
      strain: 0,
      anchor: [1, 0, 0],
    };
    const plates = [plate];
    uploadPlates(world, plates, "all");
    for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++)
      world.hotspots.data.set([h, h + 1, h + 2, 0], h * 4);
    if (world.provenance) world.provenance.data.fill(0.375);
    const rotation = createPlateRotation({
      count: PLATE_SIM_MAX_PLATES,
      rotation: (p) => world.plates.element(p.mul(3)),
      spin: (p) => world.plates.element(p.mul(3).add(1)).xyz,
      active: (p) => world.plates.element(p.mul(3).add(1)).w.greaterThan(0),
      years: world.uniforms.years,
    });
    const sources = createHotspotSources({
      count: PLATE_SIM_MAX_HOTSPOTS,
      source: world.hotspots.element,
      lit: world.uniforms.hotspotCount,
      time: world.uniforms.time,
    });
    try {
      world.uniforms.years.value = 0.125;
      rotation.run(renderer);
      // Initial storage creation leaves ranges pending in three.js. Consume no
      // stale reset range on the subsequent spin/load-only upload.
      world.plates.attribute.clearUpdateRanges();
      for (let i = 1; i < 16; i++) {
        plate.load = [i, -i, i / 2];
        uploadPlates(world, plates);
        rotation.run(renderer);
      }
      const data = new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute));
      const expected = [0, 0, Math.sin(0.01), Math.cos(0.01)];
      const poseError = Math.hypot(...expected.map((v, i) => data[i] - v));
      const loadPreserved = [15, -15, 7.5].every((v, i) => data[8 + i] === v);
      const markerPreserved =
        !world.provenance ||
        data
          .subarray(world.provenance.offset, world.provenance.offset + world.slotCount * 4)
          .every((v) => v === 0.375);
      results.push({
        name: `GPU pose survives force uploads, tracked=${tracked}`,
        poseError,
        loadPreserved,
        markerPreserved,
        pass: poseError < 1e-6 && loadPreserved && markerPreserved,
      });
      for (const time of [0, 1, 25, 100, 625, 1000])
        for (const lit of [0, 1, 12]) {
          pulseHotspots(world, lit, time);
          const expectedSources = world.hotspots.data.slice();
          for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) world.hotspots.data[h * 4 + 3] = -9;
          world.uniforms.time.value = time;
          world.uniforms.hotspotCount.value = lit;
          sources.run(renderer);
          const values = new Float32Array(
            await renderer.getArrayBufferAsync(world.plates.attribute),
          );
          const start = PLATE_SIM_MAX_PLATES * 12;
          let strengthError = 0,
            positionsPreserved = true;
          for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
            strengthError = Math.max(
              strengthError,
              Math.abs(values[start + h * 4 + 3] - expectedSources[h * 4 + 3]),
            );
            for (let k = 0; k < 3; k++)
              positionsPreserved &&= values[start + h * 4 + k] === expectedSources[h * 4 + k];
          }
          const posePreserved = data.subarray(0, 4).every((v, i) => values[i] === v);
          results.push({
            name: `Prescribed plume at ${time}Myr, lit=${lit}, tracked=${tracked}`,
            strengthError,
            positionsPreserved,
            posePreserved,
            pass: strengthError < 5e-4 && positionsPreserved && posePreserved,
          });
        }
      // A daughter gets its parent's current pose; existing poses remain GPU-owned.
      plates.push({ ...plate, rotation: Array.from(data.subarray(0, 4)) as Plate["rotation"] });
      uploadPlates(world, plates, 1);
      world.uniforms.years.value = 0;
      rotation.run(renderer);
      const daughterData = new Float32Array(
        await renderer.getArrayBufferAsync(world.plates.attribute),
      );
      const daughterError = Math.hypot(
        ...Array.from(data.subarray(0, 4), (v, i) => daughterData[12 + i] - v),
      );
      const parentError = Math.hypot(
        ...Array.from(data.subarray(0, 4), (v, i) => daughterData[i] - v),
      );
      results.push({
        name: `Daughter initialization preserves parent, tracked=${tracked}`,
        daughterError,
        parentError,
        pass: daughterError < 1e-7 && parentError < 1e-7,
      });
    } finally {
      rotation.dispose();
      sources.dispose();
    }
  }
  return { cases: results, pass: results.every((r) => r.pass) };
}
