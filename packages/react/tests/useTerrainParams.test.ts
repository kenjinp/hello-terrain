// @vitest-environment jsdom

import { elevationFn, elevationScale, terrainGraph } from "@hello-terrain/three";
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
