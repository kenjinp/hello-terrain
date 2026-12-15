// @vitest-environment jsdom

import { TerrainMesh } from "@hello-terrain/three";
import { render, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { expect, it, vi } from "vitest";
import { Terrain, useTerrain } from "../src/index";

const invalidate = vi.fn();
vi.mock("@react-three/fiber", () => ({ useFrame: vi.fn(), useThree: () => invalidate }));

it("forwards the mounted mesh to a ref and the supplied handle until detach", () => {
  const ref = createRef<TerrainMesh>();
  const hook = renderHook(() => useTerrain());
  const terrain = hook.result.current;
  expect(terrain.mesh).toBeNull();
  const view = render(
    <Terrain ref={ref} terrain={terrain}>
      {() => null}
    </Terrain>,
  );
  expect(ref.current).toBeInstanceOf(TerrainMesh);
  expect(terrain.mesh).toBe(ref.current);
  const dispose = vi.spyOn(ref.current!.geometry, "dispose");
  view.unmount();
  expect(ref.current).toBeNull();
  expect(terrain.mesh).toBeNull();
  expect(dispose).toHaveBeenCalledOnce();
  hook.unmount();
});

it("forwards a callback ref with an internal handle", () => {
  const ref = vi.fn();
  const view = render(<Terrain ref={ref}>{() => null}</Terrain>);
  expect(ref).toHaveBeenCalledWith(expect.any(TerrainMesh));
  view.unmount();
  expect(ref).toHaveBeenLastCalledWith(null);
});
