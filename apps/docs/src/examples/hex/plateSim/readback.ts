import type { WebGPURenderer } from "three/webgpu";
import type { World } from "./world";

/** River solves and resets can be newer than the last GPU upload. Copy the
 * authoritative settled records so snapshots remain stable across later steps. */
export async function readSettledColumns(buffer: World["rest"], renderer: WebGPURenderer) {
  return buffer.cpuCurrent
    ? buffer.data.slice()
    : new Float32Array(await renderer.getArrayBufferAsync(buffer.attributes[0]));
}
