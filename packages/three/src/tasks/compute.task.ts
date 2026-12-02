import type { TaskRef } from "@hello-terrain/work";
import { task } from "@hello-terrain/work";
import { WebGPURenderer } from "three/webgpu";
import { compileComputePipeline, type ComputePipeline } from "../gpu/compute";
import { innerTileSegments, terrainFieldUpdate } from "./params";
import { leafGpuBufferTask } from "./quadtree.task";
import { terrainFieldStageTask } from "./terrain-field.task";
import {
  runTileBoundsReduction,
  tileBoundsContextTask,
  type TileBoundsContext,
} from "./tile-bounds.task";

/**
 * Default compile + execute tasks — uses terrainFieldStageTask as the leaf.
 * Derived from the same factory as user pipelines to avoid duplicated logic.
 */
export const { compile: compileComputeTask, execute: executeComputeTask } =
  createComputePipelineTasks(terrainFieldStageTask);

type LeafSnapshot = { data: Int32Array; count: number };

function createLeafSnapshot(): LeafSnapshot {
  return { data: new Int32Array(0), count: -1 };
}

function leafSnapshotMatches(
  snapshot: LeafSnapshot,
  data: ArrayLike<number>,
  count: number,
): boolean {
  if (snapshot.count !== count) return false;
  const length = count * 4;
  const previous = snapshot.data;
  for (let i = 0; i < length; i += 1) {
    if (previous[i] !== data[i]) return false;
  }
  return true;
}

function storeLeafSnapshot(snapshot: LeafSnapshot, data: ArrayLike<number>, count: number) {
  const length = count * 4;
  if (snapshot.data.length < length) snapshot.data = new Int32Array(length);
  for (let i = 0; i < length; i += 1) snapshot.data[i] = data[i];
  snapshot.count = count;
}

/**
 * Factory for user-extensible pipelines.
 *
 * Users who add custom compute stages create their own stage tasks using
 * the accumulation pattern (`get()` predecessor, spread, append), then pass
 * their leaf stage to this helper to get compile + execute tasks.
 *
 * When the pipeline has multiple stages, elevation (and any custom upstream
 * stages) run first, tile bounds are reduced, then the final stage (typically
 * terrain-field pack) runs. Keep terrain-field pack as the last stage.
 *
 * @example
 * ```ts
 * const erosionStageTask = task((get, work) => {
 *   const upstream = get(elevationFieldStageTask);
 *   return work((): ComputePipeline => [
 *     ...upstream,
 *     (nodeIndex, globalVertexIndex, uv) => {
 *       // custom erosion logic
 *     },
 *   ]);
 * });
 *
 * const { compile, execute } = createComputePipelineTasks(erosionStageTask);
 * ```
 */
export function createComputePipelineTasks(leafStageTask: TaskRef<ComputePipeline>) {
  const compile = task((get, work) => {
    const pipeline = get(leafStageTask);
    const edgeVertexCount = get(innerTileSegments) + 3;
    const boundsContext = get(tileBoundsContextTask);
    return work(() => ({
      ...compileComputePipeline(pipeline, edgeVertexCount, {
        preferSingleKernelWhenPossible: false,
        midPipelineExecute: (renderer, instanceCount) => {
          runTileBoundsReduction(renderer, boundsContext, instanceCount);
        },
      }),
      // The leaf set the fields were last computed for. It lives with the
      // compiled pipeline, so anything that changes what the pipeline would
      // produce (stages, resolution, storage) starts from a clean slate.
      computedLeaves: createLeafSnapshot(),
    }));
  }).displayName("compileComputeTask");

  const execute = task<{ renderer: WebGPURenderer }>((get, work, { resources }) => {
    const { execute: run, computedLeaves } = get(compile);
    const leafState = get(leafGpuBufferTask);
    const skipUnchanged = get(terrainFieldUpdate) === "leafChange";
    return work(() => {
      const renderer = resources?.renderer;
      if (!renderer) return () => {};
      // The quadtree is re-evaluated whenever the camera moves, but the set
      // of leaves it settles on changes far less often. With
      // `terrainFieldUpdate: "leafChange"` every tile's fields are taken to be
      // a pure function of its leaf, so when the set is unchanged the textures
      // already hold the answer and the whole pipeline can be skipped.
      if (skipUnchanged && leafSnapshotMatches(computedLeaves, leafState.data, leafState.count)) {
        return;
      }
      run(renderer, leafState.count);
      storeLeafSnapshot(computedLeaves, leafState.data, leafState.count);
    });
  })
    .displayName("executeComputeTask")
    .lane("gpu");

  return { compile, execute };
}

/** Bounds are reduced mid-pipeline inside {@link executeComputeTask}. */
export const tileBoundsReductionTask = task<{ renderer: WebGPURenderer }>((get, work) => {
  get(executeComputeTask);
  const boundsContext = get(tileBoundsContextTask);
  return work((): TileBoundsContext => boundsContext);
})
  .displayName("tileBoundsReductionTask")
  .lane("gpu");
