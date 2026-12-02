import { graph, task } from "@hello-terrain/work";
import { describe, expect, it } from "vitest";
import { maxLevel, quadtreeUpdate, rootSize } from "./params";
import { leafGpuBufferTask } from "./quadtree.task";

function moveCamera(g: ReturnType<typeof graph>, x: number, y: number, z: number) {
  // The same in-place update the React runner performs on every camera move.
  g.set(quadtreeUpdate, (prev) => {
    prev.cameraOrigin.x = x;
    prev.cameraOrigin.y = y;
    prev.cameraOrigin.z = z;
    return prev;
  });
}

describe("leafGpuBufferTask", () => {
  it("only reports a change downstream when the leaf set changes", async () => {
    const g = graph();
    g.set(rootSize, 1024);
    g.set(maxLevel, 8);

    let downstreamRuns = 0;
    const downstream = task((get, work) => {
      const leaves = get(leafGpuBufferTask);
      return work(() => {
        downstreamRuns += 1;
        return leaves.count;
      });
    }).displayName("downstream");
    g.add(downstream);

    moveCamera(g, 100, 5, 100);
    await g.run({ targets: [downstream] });
    const first = g.get(leafGpuBufferTask);
    expect(first.count).toBeGreaterThan(1);
    expect(downstreamRuns).toBe(1);

    // A step too small to change any tile's level of detail.
    moveCamera(g, 100.01, 5, 100);
    await g.run({ targets: [downstream] });
    expect(g.get(leafGpuBufferTask)).toBe(first);
    expect(downstreamRuns).toBe(1);

    // Far enough that different tiles are refined.
    moveCamera(g, -400, 5, 380);
    await g.run({ targets: [downstream] });
    expect(g.get(leafGpuBufferTask)).not.toBe(first);
    expect(downstreamRuns).toBe(2);
  });
});
