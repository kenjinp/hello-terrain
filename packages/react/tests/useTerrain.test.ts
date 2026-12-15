// @vitest-environment jsdom

import { task } from "@hello-terrain/work";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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
