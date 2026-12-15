// @vitest-environment jsdom

import { createCubeSphereTopology } from "@hello-terrain/three";
import { task } from "@hello-terrain/work";
import { useFrame } from "@react-three/fiber";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { createSyncTerrainRuntimeTask } from "../src/runtimeTasks";
import { useTerrain } from "../src/useTerrain";

const invalidateCanvas = vi.fn();
vi.mock("@react-three/fiber", () => ({ useFrame: vi.fn(), useThree: () => invalidateCanvas }));

it("retains the graph for inline task arrays and applies real task changes", () => {
  const extra = task((_, work) => work(() => 42));
  const { result, rerender, unmount } = renderHook(
    (enabled) => useTerrain({ tasks: enabled ? [extra] : [] }),
    { initialProps: true },
  );
  const graph = result.current.graph;
  expect(graph.inspect().nodes.some((node) => node.id === extra.id)).toBe(true);
  rerender(true);
  expect(result.current.graph).toBe(graph);
  rerender(false);
  expect(result.current.graph.inspect().nodes.some((node) => node.id === extra.id)).toBe(false);
  unmount();
});

it("clears every runtime query when replacing a sphere graph", async () => {
  const topology = createCubeSphereTopology({ radius: 1000 });
  const extra = task((_, work) => work(() => 42));
  const { result, rerender, unmount } = renderHook(
    (enabled) => useTerrain({ topology, tasks: enabled ? [extra] : [] }),
    { initialProps: true },
  );
  const { graph, runtime } = result.current;
  const sync = createSyncTerrainRuntimeTask(runtime);
  const report = await graph.add(sync).run({
    targets: [sync],
    resources: { renderer: {} as WebGPURenderer },
  });
  expect(report.status).toBe("ok");
  expect(runtime.surfaceQuery).toBeTruthy();
  expect(runtime.sphereQuery).toBeTruthy();
  expect(runtime.raycast).toBeTruthy();
  rerender(false);
  expect(result.current.graph).not.toBe(graph);
  expect(result.current.runtime).toEqual({
    mesh: null,
    query: null,
    surfaceQuery: null,
    sphereQuery: null,
    raycast: null,
  });
  unmount();
});

it("surfaces the original task failure once and retries after a param change", async () => {
  const cause = new Error("bad terrain");
  const onError = vi.fn();
  let broken = true;
  const extra = task((_, work) =>
    work(() => {
      if (broken) throw cause;
      return 42;
    }),
  );
  const { result, rerender, unmount } = renderHook(
    (rootSize) => useTerrain({ tasks: [extra], onError, rootSize, cameraHysteresis: 0 }),
    { initialProps: 128 },
  );
  const run = vi.spyOn(result.current.graph, "run");
  const frame = () =>
    act(async () => {
      const callback = vi.mocked(useFrame).mock.calls.at(-1)![0]!;
      callback(
        {
          gl: { backend: {}, compute: vi.fn() },
          camera: { position: { x: 1, y: 0, z: 0 } },
        } as unknown as Parameters<typeof callback>[0],
        0,
      );
      await run.mock.results.at(-1)!.value;
    });
  await frame();
  expect(onError).toHaveBeenCalledWith(cause, { task: extra.id });
  expect(result.current.error).toBe(cause);
  rerender(128);
  await frame();
  expect(run).toHaveBeenCalledTimes(1);
  broken = false;
  rerender(256);
  await frame();
  expect(run).toHaveBeenCalledTimes(2);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(result.current.error).toBeNull();
  unmount();
});
