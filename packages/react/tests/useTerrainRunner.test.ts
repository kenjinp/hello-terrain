// @vitest-environment jsdom

import { quadtreeUpdate, terrainGraph, terrainTasks } from "@hello-terrain/three";
import { task } from "@hello-terrain/work";
import { useFrame } from "@react-three/fiber";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useTerrainRunner } from "../src/useTerrainRunner";

vi.mock("@react-three/fiber", () => ({ useFrame: vi.fn() }));

function frame(x: number) {
  const callback = vi.mocked(useFrame).mock.calls.at(-1)![0]!;
  callback({
    gl: { backend: {} },
    camera: { position: { x, y: 0, z: 0 } },
  } as unknown as Parameters<typeof callback>[0], 0);
}

it("isolates camera positions and keeps the LOD cache callback off the update param", async () => {
  const readUpdate = task((get, work) => {
    const update = get(quadtreeUpdate);
    return work(() => update);
  });
  const targets = [terrainTasks.quadtreeUpdate, readUpdate];
  function mountRunner(x: number) {
    const graph = terrainGraph().add(readUpdate);
    const run = vi.spyOn(graph, "run");
    const { unmount } = renderHook(() => useTerrainRunner({ graph, targets }));
    frame(x);
    return { graph, unmount, report: run.mock.results[0]!.value };
  }

  const a = mountRunner(111);
  const b = mountRunner(222);
  expect((await a.report).status).toBe("ok");
  expect((await b.report).status).toBe("ok");
  const first = a.graph.get(readUpdate);
  const second = b.graph.get(readUpdate);
  expect(first.cameraOrigin.x).toBe(111);
  expect(second.cameraOrigin.x).toBe(222);
  expect(quadtreeUpdate.get().cameraOrigin.x).toBe(0);
  expect(first.tileElevationRange).toBeUndefined();
  expect(second.tileElevationRange).toBeUndefined();
  expect(quadtreeUpdate.get().tileElevationRange).toBeUndefined();
  for (const runner of [a, b]) {
    runner.unmount();
    runner.graph.dispose();
  }
});
