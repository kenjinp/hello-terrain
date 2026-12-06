import { hexCenter as centerCpu, hexNeighbor as neighborCpu } from "@hello-terrain/hex";
import { hexCanonical, hexCenter, hexNeighbor } from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  abs,
  atomicAdd,
  atomicMax,
  floatBitsToUint,
  instanceIndex,
  int,
  ivec2,
  storage,
  uint,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { createPlateGeometry } from "../geometry";

/** Function extraction must preserve folded seams, singular cells and exact
 * floating arithmetic. Compare all slots against the original inline shader,
 * plus independent CPU samples. No physical acceptance threshold is changed. */
export async function checkShaderGeometry(renderer: WebGPURenderer, level = 8) {
  const geometry = createPlateGeometry(level),
    n = 2 ** level,
    width = 2 * n + 1;
  const count = width * width;
  const resultAttribute = new StorageBufferAttribute(new Uint32Array(5), 1);
  const result = storage(resultAttribute, "uint", 5).toAtomic();
  const sampleCount = Math.min(257, count);
  const sampleAttribute = new StorageBufferAttribute(new Float32Array(sampleCount * 8), 4);
  const samples = storage(sampleAttribute, "vec4", sampleCount * 2);
  const different = (a: Node, b: Node) => a.x.notEqual(b.x).or(a.y.notEqual(b.y));
  const sampleSlot = (k: number) => Math.floor((k * (count - 1)) / (sampleCount - 1));
  const cells = new Int32Array(sampleCount * 2);
  for (let k = 0; k < sampleCount; k++) {
    const slot = sampleSlot(k);
    cells.set([(slot % width) - n, Math.floor(slot / width) - n], k * 2);
  }
  const cellAttribute = new StorageBufferAttribute(cells, 2);
  const sampledCells = storage(cellAttribute, "ivec2", sampleCount).toReadOnly();
  const check = Fn(() => {
    const slot = uint(instanceIndex),
      cell = ivec2(int(slot.mod(width)).sub(n), int(slot.div(width)).sub(n));
    const a = geometry.canonical(cell).toVar(),
      b = hexCanonical(cell, int(level)).toVar();
    If(different(a, b), () => atomicAdd(result.element(0), uint(1)));
    const at = geometry.center(cell).toVar(),
      reference = hexCenter(cell, int(level)).toVar();
    If(different(at, reference).or(at.z.notEqual(reference.z)), () =>
      atomicAdd(result.element(1), uint(1)),
    );
    for (const component of ["x", "y", "z"] as const)
      atomicMax(result.element(3), floatBitsToUint(abs(at[component].sub(reference[component]))));
    for (let k = 0; k < 6; k++) {
      const near = geometry.neighbor(cell, int(k)).toVar(),
        old = hexNeighbor(cell, int(level), int(k)).toVar();
      If(different(near, old).or(near.z.notEqual(old.z)), () =>
        atomicAdd(result.element(2), uint(1)),
      );
    }
    atomicAdd(result.element(4), uint(1));
  })()
    .compute(count)
    .setName(`plateSimShaderGeometryCheck${level}`);
  const sample = Fn(() => {
    const k = uint(instanceIndex),
      cell = sampledCells.element(k).toVar();
    samples.element(k.mul(2)).assign(vec4(geometry.center(cell), 0));
    samples.element(k.mul(2).add(1)).assign(vec4(geometry.neighbor(cell, int(k.mod(6))), 0));
  })()
    .compute(sampleCount)
    .setName(`plateSimShaderGeometrySample${level}`);
  try {
    renderer.compute([check, sample] as never);
    const counts = new Uint32Array(await renderer.getArrayBufferAsync(resultAttribute));
    const values = new Float32Array(await renderer.getArrayBufferAsync(sampleAttribute));
    let cpuCenterError = 0,
      cpuNeighborErrors = 0;
    const direction = [0, 0, 0],
      near = [0, 0];
    for (let k = 0; k < sampleCount; k++) {
      const i = cells[k * 2],
        j = cells[k * 2 + 1];
      centerCpu(i, j, level, direction);
      const valid = neighborCpu(i, j, level, k % 6, near);
      for (let axis = 0; axis < 3; axis++)
        cpuCenterError = Math.max(cpuCenterError, Math.abs(values[k * 8 + axis] - direction[axis]));
      if (
        values[k * 8 + 6] !== Number(valid) ||
        (valid && (values[k * 8 + 4] !== near[0] || values[k * 8 + 5] !== near[1]))
      )
        cpuNeighborErrors++;
    }
    return {
      level,
      count,
      sampleCount,
      canonicalMismatches: counts[0],
      centerMismatches: counts[1],
      neighborMismatches: counts[2],
      maximumCenterDifference: new Float32Array(counts.buffer)[3],
      visited: counts[4],
      cpuCenterError,
      cpuNeighborErrors,
      pass:
        counts[0] === 0 &&
        counts[1] === 0 &&
        counts[2] === 0 &&
        counts[4] === count &&
        cpuCenterError < 2e-6 &&
        cpuNeighborErrors === 0,
    };
  } finally {
    check.dispose();
    sample.dispose();
  }
}
