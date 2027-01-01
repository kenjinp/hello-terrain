import { task } from "@hello-terrain/work";
import { createLeafStorage } from "../gpu/leafStorage";
import type { LeafSet, TileElevationRangeFn, UpdateParams } from "../quadtree";
import { createFlatTopology, createState, update } from "../quadtree";
import type { QuadtreeConfigState } from "./graph.types";
import { elevationScale, maxLevel, maxNodes, origin, quadtreeUpdate, rootSize, topology } from "./params";
import { terrainQueryTask } from "./terrain-query.task";

/**
 * Derives the terrain topology from `rootSize` and `origin`.
 * Automatically recomputes when either param changes, keeping the
 * quadtree refinement in sync with the GPU-side tile positioning.
 */
export const topologyTask = task((get, work) => {
  const customTopology = get(topology);
  const rootSizeVal = get(rootSize);
  const originVal = get(origin);

  return work(() => {
    if (customTopology) return customTopology;
    return createFlatTopology({ rootSize: rootSizeVal, origin: originVal });
  });
}).displayName("topologyTask");

export const quadtreeConfigTask = task((get, work) => {
  const topologyVal = get(topologyTask);
  const maxNodesVal = get(maxNodes);
  const maxLevelVal = get(maxLevel);

  return work((): QuadtreeConfigState => {
    const state = createState({ maxNodes: maxNodesVal, maxLevel: maxLevelVal }, topologyVal);
    return {
      state,
      topology: topologyVal,
    };
  });
}).displayName("quadtreeConfigTask");

export const quadtreeUpdateTask = task((get, work) => {
  const quadtreeConfig = get(quadtreeConfigTask);
  const quadtreeUpdateConfig = get(quadtreeUpdate);
  const { cache } = get(terrainQueryTask);
  const elevationScaleValue = get(elevationScale);

  let outLeaves: LeafSet | undefined = undefined;
  const elevationRangeScratch = { min: 0, max: 0 };

  // Build the provider once: `cache` and `elevationScaleValue` are stable for
  // this task instance and only change when their deps do (rebuilding the task).
  // Surface-relative LOD comes from per-tile elevation bounds — `tileBounds`
  // places each tile's bounding sphere at its own readback elevation range,
  // so no global camera offset is needed.
  const tileElevationRange: TileElevationRangeFn = (tile, out) => {
    if (!cache.getTileElevationRange(tile.space, tile.level, tile.x, tile.y, elevationRangeScratch)) {
      return false;
    }
    out.min = elevationRangeScratch.min * elevationScaleValue;
    out.max = elevationRangeScratch.max * elevationScaleValue;
    return true;
  };

  // Task-local params: never write onto the `quadtreeUpdate` value itself. That
  // object belongs to the graph binding (or the module-scope default when the
  // consumer never called `graph.set`), so mutating it would leak this graph's
  // `cache` closure into every other terrain instance.
  const updateParams: UpdateParams = { ...quadtreeUpdateConfig, tileElevationRange };

  return work(() => {
    outLeaves = update(quadtreeConfig.state, quadtreeConfig.topology, updateParams, outLeaves);
    return outLeaves;
  });
})
  .displayName("quadtreeUpdateTask")
  // Returns the quadtree's own leaf set, refined in place: the same object
  // every run, whatever happened to its contents.
  .equals(false);

/**
 * Creates the GPU storage buffer objects. Recreated when maxNodes changes.
 *
 * positionNodeTask depends on this (not leafGpuBufferTask) so
 * the shader is only rebuilt when the buffer is resized, not on every
 * quadtree update.
 */
export const leafStorageTask = task((get, work) => {
  const maxNodesVal = get(maxNodes);
  return work(() => createLeafStorage(maxNodesVal));
}).displayName("leafStorageTask");

type LeafGpuBuffer = {
  count: number;
  data: ReturnType<typeof createLeafStorage>["data"];
  attribute: ReturnType<typeof createLeafStorage>["attribute"];
  node: ReturnType<typeof createLeafStorage>["node"];
};

/**
 * Copies the quadtree's leaves into GPU storage.
 *
 * The quadtree is re-evaluated whenever the camera moves, but the leaves it
 * settles on change far less often. When they are the same as the ones
 * already in the buffer this returns its previous value, so nothing that
 * depends on the leaves (the field compute pipeline above all) is re-run.
 */
export const leafGpuBufferTask = task((get, work) => {
  const leafSet = get(quadtreeUpdateTask);
  const leafStorage = get(leafStorageTask);
  return work((prev?: LeafGpuBuffer): LeafGpuBuffer => {
    const data = leafStorage.data;
    const bufferCapacity = data.length / 4;
    const leafCount = Math.min(leafSet.count, bufferCapacity);
    let changed = !prev || prev.data !== data || prev.count !== leafCount;
    for (let i = 0; i < leafCount; i += 1) {
      const offset = i * 4;
      const level = leafSet.level[i] ?? 0;
      const x = leafSet.x[i] ?? 0;
      const y = leafSet.y[i] ?? 0;
      // Slot 3 carries the surface space/face index (0 for flat surfaces,
      // 0..5 for cube-sphere faces). Consumed by the sphere position assembly.
      const space = leafSet.space[i] ?? 0;
      if (
        !changed &&
        (data[offset] !== level ||
          data[offset + 1] !== x ||
          data[offset + 2] !== y ||
          data[offset + 3] !== space)
      ) {
        changed = true;
      }
      data[offset] = level;
      data[offset + 1] = x;
      data[offset + 2] = y;
      data[offset + 3] = space;
    }
    if (!changed && prev) return prev;
    leafStorage.attribute.needsUpdate = true;
    leafStorage.node.needsUpdate = true;
    return {
      count: leafCount,
      data: leafStorage.data,
      attribute: leafStorage.attribute,
      node: leafStorage.node,
    };
  });
}).displayName("leafGpuBufferTask");
