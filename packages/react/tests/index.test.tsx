// @vitest-environment jsdom

import { rootSize, terrainTasks } from "@hello-terrain/three";
import { task } from "@hello-terrain/work";
import type { useFrame } from "@react-three/fiber";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { StrictMode, useEffect, useLayoutEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Terrain, TerrainProvider, useTerrain, useTerrainContext } from "../src/index";

type Frame = NonNullable<Parameters<typeof useFrame>[0]>;
const frames = new Set<Frame>();
const invalidate = vi.fn();
vi.mock("@react-three/fiber", () => ({
  useThree: () => invalidate,
  useFrame(callback: Frame) {
    useLayoutEffect(() => {
      frames.add(callback);
      return () => {
        frames.delete(callback);
      };
    }, [callback]);
  },
}));

afterEach(cleanup);

async function frame() {
  // The runner validates the WebGPU backend. Leave GPU dispatch inert
  // while the actual graph discovers, computes and publishes its outputs.
  const state = {
    gl: { backend: {}, compute: () => {} },
    camera: { position: { x: 1, y: 2, z: 3 } },
  } as unknown as Parameters<Frame>[0];
  await act(async () => {
    for (const callback of frames) callback(state, 0);
  });
}

it("provides the real handle through context", () => {
  const { result } = renderHook(() => useTerrain());
  const consumer = renderHook(() => useTerrainContext(), {
    wrapper: ({ children }) => <TerrainProvider value={result.current}>{children}</TerrainProvider>,
  });
  expect(consumer.result.current).toBe(result.current);
});

it("throws when context is missing", () => {
  expect(() => renderHook(() => useTerrainContext())).toThrow(
    "useTerrainContext must be used within a TerrainProvider",
  );
});

it("withholds children until the graph produces their position node and syncs the mesh", async () => {
  const child = vi.fn(() => null);
  const { result } = renderHook(() => useTerrain({ maxNodes: 32 }));
  const view = render(<Terrain terrain={result.current}>{child}</Terrain>);
  expect(child).not.toHaveBeenCalled();
  await frame();
  const { graph, mesh, ready } = result.current;
  expect(ready).toBe(true);
  view.rerender(<Terrain terrain={result.current}>{child}</Terrain>);
  const positionNode = graph.get(terrainTasks.positionNode);
  expect(positionNode).toBeTruthy();
  expect(child).toHaveBeenCalledWith({ positionNode });
  await frame();
  expect(mesh!.count).toBe(graph.get(terrainTasks.quadtreeUpdate).count);
  expect(mesh!.terrainRaycast).toBe(result.current.runtime.raycast);
});

it("survives StrictMode effect replay and disposes the graph once on unmount", async () => {
  const mount = vi.fn();
  const { result, unmount } = renderHook(
    () => {
      useEffect(() => {
        mount();
      }, []);
      return useTerrain({ maxNodes: 32 });
    },
    { wrapper: StrictMode },
  );
  const { graph } = result.current;
  const dispose = vi.spyOn(graph, "dispose");
  expect(mount).toHaveBeenCalledTimes(2);
  await frame();
  expect(result.current.ready).toBe(true);
  expect(result.current.graph).toBe(graph);
  expect(dispose).not.toHaveBeenCalled();
  await act(async () => unmount());
  expect(dispose).toHaveBeenCalledOnce();
  expect(graph.inspect().nodes).toEqual([]);
  expect(frames.size).toBe(0);
});

it("keeps two handles in one tree independent through rerenders", async () => {
  const readSize = task((get, work) => {
    const size = get(rootSize);
    return work(() => size);
  });
  const { result, rerender } = renderHook(
    (size) =>
      [
        useTerrain({ rootSize: size, tasks: [readSize], maxNodes: 32 }),
        useTerrain({ rootSize: 256, tasks: [readSize], maxNodes: 32 }),
      ] as const,
    { initialProps: 128 },
  );
  const [a, b] = result.current;
  await frame();
  expect(a.graph.get(readSize)).toBe(128);
  expect(b.graph.get(readSize)).toBe(256);
  expect(a.runtime.query).not.toBe(b.runtime.query);
  const writes: string[] = [];
  for (const { graph } of [a, b]) graph.on("param:set", (e) => writes.push(e.paramId));
  rerender(512);
  await frame();
  expect(result.current[0].graph).toBe(a.graph);
  expect(result.current[1].graph).toBe(b.graph);
  expect(writes).toEqual([rootSize.id]);
  expect(a.graph.get(readSize)).toBe(512);
  expect(b.graph.get(readSize)).toBe(256);
});

it("reports the first cause when a failing sibling cancels the run", async () => {
  const cause = new Error("first failure");
  const throwingTask = (error: Error) =>
    task((_, work) =>
      work(async () => {
        throw error;
      }),
    );
  const first = throwingTask(cause);
  const second = throwingTask(new Error("sibling failure"));
  const onError = vi.fn();
  const { result } = renderHook(() => useTerrain({ tasks: [first, second], onError }));
  await frame();
  expect(result.current.error).toBe(cause);
  expect(onError).toHaveBeenCalledExactlyOnceWith(cause, { task: first.id });
});
