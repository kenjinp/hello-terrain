import { Fn, clamp, float, fract, instanceIndex, select, sin, uint } from "three/tsl";
import type { Node, WebGPURenderer } from "three/webgpu";

export type HotspotSourceInputs = {
  count: number;
  source: (index: Node) => Node;
  lit: Node;
  time: Node;
};

/**
 * Evaluate the existing prescribed two-period plume forcing on GPU. Positions
 * are fixed inputs; only strength evolves. This is a boundary source, not a
 * mantle-convection or plume-head model. Its empirical periods remain explicit.
 */
export function createHotspotSources(inputs: HotspotSourceInputs) {
  const pass = Fn(() => {
    const index = uint(instanceIndex);
    const h = float(index);
    const a = fract(h.mul(0.618034).add(0.13));
    const b = fract(h.mul(0.414214).add(0.57));
    const surge = sin(
      inputs.time
        .div(a.mul(10).add(8))
        .add(b)
        .mul(Math.PI * 2),
    )
      .mul(0.5)
      .add(0.5);
    const swell = sin(
      inputs.time
        .div(b.mul(50).add(40))
        .add(a)
        .mul(Math.PI * 2),
    )
      .mul(0.5)
      .add(0.5);
    const strength = clamp(surge.mul(0.7).add(swell.mul(0.6)).sub(0.4).div(0.5), 0, 1).mul(1.6);
    inputs.source(index).w.assign(select(index.lessThan(inputs.lit), strength.add(1), float(0)));
  })()
    .compute(inputs.count)
    .setName("plateSimHotspotSources");
  return {
    pass,
    run: (renderer: WebGPURenderer) => renderer.compute(pass as never),
    dispose: () => pass.dispose(),
  };
}
