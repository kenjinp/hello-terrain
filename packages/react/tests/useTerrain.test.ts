// @vitest-environment jsdom

import { createCubeSphereTopology } from "@hello-terrain/three";
import { task } from "@hello-terrain/work";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { createSyncTerrainRuntimeTask } from "../src/runtimeTasks";
import { useTerrain } from "../src/useTerrain";

vi.mock("@react-three/fiber", () => ({ useFrame: vi.fn() }));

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
    query: null,
    surfaceQuery: null,
    sphereQuery: null,
    raycast: null,
  });
  unmount();
});
