// @vitest-environment jsdom

import { quadtreeUpdate, terrainGraph, terrainTasks } from "@hello-terrain/three";
import { task } from "@hello-terrain/work";
import { useFrame } from "@react-three/fiber";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useTerrainRunner } from "../src/useTerrainRunner";

const invalidateCanvas = vi.fn();
vi.mock("@react-three/fiber", () => ({ useFrame: vi.fn(), useThree: () => invalidateCanvas }));

function frame(x: number) {
  const callback = vi.mocked(useFrame).mock.calls.at(-1)![0]!;
  callback(
    {
      gl: { backend: {} },
      camera: { position: { x, y: 0, z: 0 } },
    } as unknown as Parameters<typeof callback>[0],
    0,
  );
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

it("refreshes inline camera callbacks without aborting or overlapping a run", async () => {
  const readX = task((get, work) => {
    const { cameraOrigin } = get(quadtreeUpdate);
    return work(() => cameraOrigin.x);
  });
  const graph = terrainGraph().add(readX);
  const targets = [readX];
  const run = vi.spyOn(graph, "run");
  const { rerender, unmount } = renderHook(
    (x) => useTerrainRunner({ graph, targets, getCameraOrigin: () => ({ x, y: 0, z: 0 }) }),
    { initialProps: 1 },
  );
  frame(0);
  rerender(2);
  expect(run.mock.calls[0]![0].signal?.aborted).toBe(false);
  frame(0);
  expect(run).toHaveBeenCalledTimes(1);
  await run.mock.results[0]!.value;
  expect(graph.get(readX)).toBe(1);
  frame(0);
  await run.mock.results[1]!.value;
  expect(graph.get(readX)).toBe(2);
  unmount();
  graph.dispose();
});

it("ignores an in-flight failure when the runner was stopped externally", async () => {
  const onError = vi.fn();
  const extra = task((_, work) =>
    work(async () => {
      await Promise.resolve();
      throw new Error("too late");
    }),
  );
  const graph = terrainGraph().add(extra);
  const targets = [extra];
  const { result, unmount } = renderHook(() => useTerrainRunner({ graph, targets, onError }));
  frame(0);
  await result.current.stopCurrentRun();
  expect(onError).not.toHaveBeenCalled();
  unmount();
  graph.dispose();
});

it("schedules demand frames at the requested priority and coalesces invalidations", async () => {
  const graph = terrainGraph();
  const targets = [terrainTasks.quadtreeUpdate];
  const run = vi.spyOn(graph, "run");
  const { result, unmount } = renderHook(() =>
    useTerrainRunner({ graph, targets, priority: -1, frameloop: "demand" }),
  );
  expect(vi.mocked(useFrame).mock.calls.at(-1)![1]).toBe(-1);
  expect(invalidateCanvas).toHaveBeenCalled();
  frame(1);
  invalidateCanvas.mockClear();
  await run.mock.results[0]!.value;
  expect(invalidateCanvas).toHaveBeenCalledOnce();
  frame(2);
  expect(run).toHaveBeenCalledOnce();
  invalidateCanvas.mockClear();
  result.current.invalidate();
  result.current.invalidate();
  expect(invalidateCanvas).toHaveBeenCalled();
  frame(2);
  await run.mock.results[1]!.value;
  frame(2);
  expect(run).toHaveBeenCalledTimes(2);
  graph.reset(quadtreeUpdate);
  frame(3);
  await run.mock.results[2]!.value;
  unmount();
  graph.dispose();
});
