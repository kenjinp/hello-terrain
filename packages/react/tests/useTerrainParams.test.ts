// @vitest-environment jsdom

import { elevationFn, elevationScale, quadtreeUpdate, terrainGraph } from "@hello-terrain/three";
import { task } from "@hello-terrain/work";
import type { WebGPURenderer } from "three/webgpu";
import type { TerrainOptions } from "../src/types";
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { useTerrainParams } from "../src/useTerrainParams";

it("writes only changed params and resets a removed prop once", () => {
  const graph = terrainGraph();
  const writes: string[] = [];
  graph.on((event) => {
    if (event.type === "param:set") writes.push(event.paramId);
  });
  const elevation = elevationFn.get();
  const { rerender, unmount } = renderHook(
    (scale: number | undefined) =>
      useTerrainParams(graph, {
        origin: { x: 1, y: 2, z: 3 },
        maxNodes: 128,
        innerTileSegments: 13,
        elevation,
        elevationScale: scale,
      }),
    { initialProps: 2 },
  );
  expect(writes).toHaveLength(5);
  writes.length = 0;
  rerender(3);
  expect(writes).toEqual([elevationScale.id]);
  rerender(3);
  expect(writes).toHaveLength(1);
  rerender(undefined);
  rerender(undefined);
  expect(writes).toEqual([elevationScale.id, elevationScale.id]);
  unmount();
  graph.dispose();
});

it("changes LOD criteria without losing the camera or retaining old thresholds", async () => {
  const read = task((get, work) => {
    const update = get(quadtreeUpdate);
    return work(() => update);
  });
  const cameraOrigin = { x: 20, y: 3, z: 4 };
  const graph = terrainGraph().add(read).set(quadtreeUpdate, { cameraOrigin });
  const sample = async () => {
    await graph.run({ targets: [read], resources: { renderer: {} as WebGPURenderer } });
    return graph.get(read);
  };
  const { rerender, unmount } = renderHook(
    (lod: TerrainOptions["lod"]) => useTerrainParams(graph, { lod }),
    { initialProps: { mode: "distance", distanceFactor: 1.65 } as TerrainOptions["lod"] },
  );
  expect(await sample()).toEqual({ cameraOrigin, mode: "distance", distanceFactor: 1.65 });
  const screen = { mode: "screen", projectionFactor: 500, targetPixels: 32 } as const;
  rerender(screen);
  expect(await sample()).toEqual({ cameraOrigin, ...screen });
  const writes: string[] = [];
  graph.on("param:set", (e) => writes.push(e.paramId));
  rerender({ ...screen });
  expect(writes).toEqual([]);
  rerender(undefined);
  expect(await sample()).toEqual({ ...quadtreeUpdate.get(), cameraOrigin });
  unmount();
  graph.dispose();
});
