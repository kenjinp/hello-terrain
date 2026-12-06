import type { WebGPURenderer } from "three/webgpu";
import { createRivers } from "../behaviours/rivers";
import { EROSION_SPREAD } from "../constants";
import type { World } from "../world";

/** CPU drainage uses readback of the existing records, adding no GPU binding. */
export function createRiverErosion(world: World) {
  let rivers: ReturnType<typeof createRivers> | undefined;
  const timings = {
    runs: 0,
    readbackMilliseconds: 0,
    routeMilliseconds: 0,
    cpuMilliseconds: 0,
    bytes: 0,
  };
  return {
    status: () => ({ ...timings }),
    reset() {
      timings.runs = 0;
      timings.readbackMilliseconds = 0;
      timings.routeMilliseconds = 0;
      timings.cpuMilliseconds = 0;
    },
    async run(renderer: WebGPURenderer, years: number, rate: number, current: () => boolean) {
      const erodibility = (rate * world.spreads.erosion) / EROSION_SPREAD;
      if (erodibility <= 0) return;
      const began = performance.now();
      const buffers = [world.rest, world.crust, world.tag];
      const [columns, sources] = await Promise.all([
        Promise.all(
          buffers.map(
            async (buffer) =>
              new Float32Array(await renderer.getArrayBufferAsync(buffer.attributes[0])),
          ),
        ),
        world.provenance ? renderer.getArrayBufferAsync(world.provenance.attribute) : undefined,
      ]);
      const provenance =
        sources && world.provenance
          ? new Float32Array(sources, world.provenance.offset * 4, world.slotCount * 4)
          : undefined;
      if (!current()) return;
      const readbackDone = performance.now();
      rivers ??= createRivers(world.level);
      const result = rivers.erode(
        columns[0],
        columns[1],
        columns[2],
        years,
        erodibility,
        provenance,
      );
      for (const [k, buffer] of buffers.entries()) {
        buffer.data.set(columns[k]);
        buffer.cpuCurrent = true;
        buffer.attributes[0].needsUpdate = true;
      }
      if (world.provenance && provenance) {
        world.provenance.data.set(provenance);
        world.provenance.cpuCurrent = true;
        world.provenance.attribute.addUpdateRange(world.provenance.offset, provenance.length);
        world.provenance.attribute.needsUpdate = true;
      }
      timings.runs++;
      timings.readbackMilliseconds += readbackDone - began;
      timings.routeMilliseconds += result.routeMilliseconds;
      timings.cpuMilliseconds += performance.now() - readbackDone;
      timings.bytes = rivers.bytes;
    },
  };
}
