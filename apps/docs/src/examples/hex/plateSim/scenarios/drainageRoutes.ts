import { If, float, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createDrainageRoutes } from "../systems/drainageRoutes";

/** Isolated minimax, flat-routing and closed-boundary checks on the GPU builder. */
export async function checkDrainageRoutes(renderer: WebGPURenderer) {
  const cases: {
    name: string;
    height: number[];
    outlets: number[];
    filled: number[];
    receiver: number[];
    edges?: number[][];
  }[] = [
    {
      name: "steepest physical gradient",
      height: [10, 8, 6, 0],
      outlets: [0, 0, 0, 1],
      filled: [10, 8, 6, 0],
      receiver: [2, 3, 3, -1],
      edges: [
        [0, 1, 1],
        [0, 2, 1],
        [1, 3, 1],
        [2, 3, 1],
      ],
    },
    {
      name: "edge length changes gradient",
      height: [10, 8, 6, 0],
      outlets: [0, 0, 0, 1],
      filled: [10, 8, 6, 0],
      receiver: [1, 3, 3, -1],
      edges: [
        [0, 1, 0.25],
        [0, 2, 2],
        [1, 3, 1],
        [2, 3, 1],
      ],
    },
    {
      name: "downhill chain",
      height: [6, 5, 4, 3, 2, 1, 0],
      outlets: [0, 0, 0, 0, 0, 0, 1],
      filled: [6, 5, 4, 3, 2, 1, 0],
      receiver: [1, 2, 3, 4, 5, 6, -1],
    },
    {
      name: "depression spills over rim",
      height: [0, 5, 1, 2, 3],
      outlets: [1, 0, 0, 0, 0],
      filled: [0, 5, 5, 5, 5],
      receiver: [-1, 0, 1, 2, 3],
    },
    {
      name: "flat drains to nearest coast",
      height: [0, 3, 3, 3, 3, 0],
      outlets: [1, 0, 0, 0, 0, 1],
      filled: [0, 3, 3, 3, 3, 0],
      receiver: [-1, 0, 1, 4, 5, -1],
    },
    {
      name: "no outlet remains closed",
      height: [1, 2, 1],
      outlets: [0, 0, 0],
      filled: [1e30, 1e30, 1e30],
      receiver: [-1, -1, -1],
    },
  ];
  const results = [];
  for (const fixture of cases) {
    const count = fixture.height.length;
    const heightAttribute = new StorageBufferAttribute(new Float32Array(fixture.height), 1);
    const outletAttribute = new StorageBufferAttribute(new Uint32Array(fixture.outlets), 1);
    const height = storage(heightAttribute, "float", count).toReadOnly();
    const outlet = storage(outletAttribute, "uint", count).toReadOnly();
    const system = createDrainageRoutes({
      count,
      height: (slot) => height.element(slot),
      outlet: (slot) => outlet.element(slot).greaterThan(0),
      neighbours(slot, visit) {
        if (fixture.edges) {
          for (const [a, b, length] of fixture.edges) {
            If(slot.equal(a), () => visit(uint(b), float(length)));
            If(slot.equal(b), () => visit(uint(a), float(length)));
          }
        } else {
          If(slot.greaterThan(0), () => visit(slot.sub(1), float(1)));
          If(slot.lessThan(count - 1), () => visit(slot.add(1), float(1)));
        }
      },
    });
    try {
      system.initialize(renderer);
      for (let i = 0; i < count + 2; i++) system.step(renderer);
      const state = new Float32Array(await renderer.getArrayBufferAsync(system.currentAttribute()));
      const control = new Uint32Array(await renderer.getArrayBufferAsync(system.controlAttribute));
      const filled = fixture.height.map((_, i) => state[i * 4]);
      const receiver = fixture.height.map((_, i) => state[i * 4 + 2]);
      const reachable = fixture.height.map((_, i) => state[i * 4 + 3]);
      const maximumRelativeError = Math.max(
        ...filled.map(
          (v, i) => Math.abs(v - fixture.filled[i]) / Math.max(1, Math.abs(fixture.filled[i])),
        ),
      );
      const exactReceivers = receiver.every((v, i) => v === fixture.receiver[i]);
      const expectedReachable = fixture.outlets.some(Boolean) ? 1 : 0;
      const allReachabilityCorrect = reachable.every((v) => v === expectedReachable);
      let acyclic = true;
      for (let slot = 0; slot < count; slot++) {
        let current = slot;
        for (let n = 0; n <= count && current >= 0; n++) {
          if (n === count) acyclic = false;
          current = receiver[current];
        }
      }
      results.push({
        name: fixture.name,
        filled,
        receiver,
        reachable,
        maximumRelativeError,
        exactReceivers,
        acyclic,
        iterations: control[1],
        changed: control[0],
        bytes: system.bytes,
        pass:
          maximumRelativeError < 1e-6 &&
          exactReceivers &&
          allReachabilityCorrect &&
          acyclic &&
          control[0] === 0 &&
          control[1] <= count,
      });
    } finally {
      system.dispose();
    }
  }
  return { cases: results, pass: results.every((r) => r.pass) };
}
