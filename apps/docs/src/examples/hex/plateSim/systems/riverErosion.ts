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
      const columns = await Promise.all(
        buffers.map(
          async (buffer) =>
            new Float32Array(await renderer.getArrayBufferAsync(buffer.attributes[0])),
        ),
      );
      if (!current()) return;
      const readbackDone = performance.now();
      rivers ??= createRivers(world.level);
      const result = rivers.erode(columns[0], columns[1], columns[2], years, erodibility);
      for (const [k, buffer] of buffers.entries()) {
        buffer.data.set(columns[k]);
        buffer.attributes[0].needsUpdate = true;
      }
      timings.runs++;
      timings.readbackMilliseconds += readbackDone - began;
      timings.routeMilliseconds += result.routeMilliseconds;
      timings.cpuMilliseconds += performance.now() - readbackDone;
      timings.bytes = rivers.bytes;
    },
  };
}
