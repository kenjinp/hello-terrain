import { hexCanonical, hexCenter, hexNeighbor } from "@hello-terrain/hex";
import { Fn, uniform, uint, vec3 } from "three/tsl";
import type { Node, WebGPURenderer } from "three/webgpu";
import { createMembraneMaterial } from "../systems/membraneMaterial";
import { createMembraneTimeStep } from "../systems/membraneTimeStep";
import { createWorld } from "../world";

/** Independent double-precision polygon perimeter observer plus GPU rate,
 * lifecycle and pose-domain checks. No readback selects simulation intervals. */
export async function checkMembraneTimeStep(
  renderer: WebGPURenderer,
  level = 8,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const world = createWorld(level, {}, false, true, true),
    material = createMembraneMaterial(world),
    enabled = uniform(true),
    invalidSymmetry = uniform(false),
    isotropic = uniform(0);
  const rate = (p: Node) => {
    const e = material.rate(p);
    return [
      e[0].add(vec3(isotropic, invalidSymmetry.select(0.1, 0), 0)),
      e[1].add(vec3(0, isotropic, 0)),
      e[2].add(vec3(0, 0, isotropic)),
    ] as [Node, Node, Node];
  };
  const bound = createMembraneTimeStep(world, rate, enabled);
  const choose = Fn(() => {
    world.clock.element(uint(1)).x.assign(bound.maximum);
  })()
    .compute(1)
    .setName("plateSimMembraneTimeStepChooseCheck");
  const run = () => renderer.compute(bound.passes as never),
    read = async () => {
      const values = new Float32Array(await renderer.getArrayBufferAsync(bound.attribute)),
        geometry = new Float32Array(await renderer.getArrayBufferAsync(bound.geometryAttribute));
      return {
        maximum: values[0],
        failed: values[1] !== 0,
        ready: values[2],
        perimeter: geometry[0],
      };
    };
  const configure = (scale = 1) => {
    world.plates.data.fill(0);
    world.membraneMotion!.data.fill(0);
    for (let p = 0; p < 48; p++) {
      world.plates.data[p * 12 + 3] = 1;
      world.plates.data[p * 12 + 7] = 1;
      world.plates.data.set(
        [0.01, -0.015, 0.02].map((v) => (v * scale * (p + 1)) / 48),
        p * 12 + 4,
      );
      world.membraneMotion!.data.set(
        [0.03, -0.012, 0.015, 0.006, -0.009].map((v) => v * scale),
        p * 20,
      );
    }
    world.plates.attribute.needsUpdate = true;
  };
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    cold: unknown[] = [];
  try {
    configure();
    if (timed) cold.push(await timed(run));
    else run();
    const initial = await read();
    // Sort CPU neighbors by tangent azimuth, then intersect adjacent wedges.
    // Unlike GPU face recovery, this never searches by dot-score or slot ID.
    const canonical = [0, 0],
      center = [0, 0, 0],
      neighbor = [0, 0];
    const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0),
      cross = (a: number[], b: number[]) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ],
      unit = (v: number[]) => {
        const n = Math.hypot(...v);
        return v.map((x) => x / n);
      };
    let maximum = 0,
      cells = 0;
    for (let slot = 0; slot < world.slotCount; slot++) {
      const i = (slot % world.width) - world.n,
        j = Math.floor(slot / world.width) - world.n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      cells++;
      hexCenter(i, j, level, center);
      const x = unit(cross(center, Math.abs(center[2]) < 0.8 ? [0, 0, 1] : [0, 1, 0])),
        y = cross(center, x),
        neighbors: { at: number[]; angle: number }[] = [];
      for (let k = 0; k < 6; k++)
        if (hexNeighbor(i, j, level, k, neighbor)) {
          const at = [0, 0, 0];
          hexCenter(neighbor[0], neighbor[1], level, at);
          neighbors.push({ at, angle: Math.atan2(dot(at, y), dot(at, x)) });
        }
      neighbors.sort((a, b) => a.angle - b.angle);
      const vertices = neighbors.map((v, k) =>
        unit(center.map((c, a) => c + v.at[a] + neighbors[(k + 1) % neighbors.length].at[a])),
      );
      const perimeter = vertices.reduce(
        (s, v, k) => s + Math.hypot(...v.map((c, a) => c - vertices[(k + 1) % vertices.length][a])),
        0,
      );
      maximum = Math.max(maximum, (perimeter * world.cellCount) / (4 * Math.PI));
    }
    const perimeterError = Math.abs(initial.perimeter / maximum - 1),
      speed = Math.hypot(0.01, -0.015, 0.02) + Math.hypot(0.03, -0.012, 0.015, 0.006, -0.009),
      matrixNorm = Math.sqrt(
        2 * (0.01 ** 2 + 0.015 ** 2 + 0.02 ** 2) +
          0.03 ** 2 +
          0.012 ** 2 +
          0.015 ** 2 +
          0.006 ** 2 +
          0.009 ** 2,
      ),
      expected = Math.min(0.5 / (initial.perimeter * speed), 0.25 / matrixNorm) / (1 + 2 ** -20);
    cases.push({
      name: "actual dual perimeter and eight-mode stability interval",
      ...initial,
      cells,
      referencePerimeter: maximum,
      perimeterError,
      intervalError: Math.abs(initial.maximum / expected - 1),
      outflowBound: initial.maximum * initial.perimeter * speed,
      pass:
        !initial.failed &&
        initial.ready === 1 &&
        cells === world.cellCount &&
        perimeterError < 2e-4 &&
        Math.abs(initial.maximum / expected - 1) < 1e-6 &&
        initial.maximum * initial.perimeter * speed <= 0.5,
    });
    renderer.compute([choose, ...material.pose.passes] as never);
    const poseError = new Uint32Array(
      await renderer.getArrayBufferAsync(material.pose.controlAttribute),
    )[0];
    cases.push({
      name: "GPU-selected maximum interval is inside every pose domain",
      pass: poseError === 0,
    });
    for (const scale of [1e-8, 1e3]) {
      configure(scale);
      run();
      const result = await read();
      cases.push({
        name: `inverse interval scaling at rate multiplier ${scale}`,
        maximum: result.maximum,
        pass:
          !result.failed &&
          Math.abs((result.maximum * scale) / initial.maximum - 1) < 1e-6 &&
          result.perimeter === initial.perimeter,
      });
    }
    configure();
    run();
    const repeat = await read();
    cases.push({
      name: "exact repeated bound and cached geometry",
      pass:
        repeat.maximum === initial.maximum &&
        repeat.perimeter === initial.perimeter &&
        !repeat.failed,
    });
    enabled.value = false;
    configure(2);
    run();
    const idle = await read();
    cases.push({
      name: "inactive request retains completed bound",
      pass: JSON.stringify(idle) === JSON.stringify(repeat),
    });
    enabled.value = true;
    for (const value of [NaN, Infinity]) {
      configure();
      world.membraneMotion!.data[0] = value;
      world.plates.attribute.needsUpdate = true;
      run();
      const result = await read();
      cases.push({
        name: `invalid active strain ${value} cannot publish time`,
        pass: result.failed && result.maximum === 0,
      });
    }
    configure();
    invalidSymmetry.value = true;
    run();
    const asymmetric = await read();
    cases.push({
      name: "nonsymmetric active rate cannot publish time",
      pass: asymmetric.failed && asymmetric.maximum === 0,
    });
    invalidSymmetry.value = false;
    configure();
    world.plates.data[7] = 0;
    world.membraneMotion!.data[0] = NaN;
    world.plates.attribute.needsUpdate = true;
    run();
    const inactive = await read();
    cases.push({
      name: "inactive invalid slot does not affect occupied rates",
      pass: !inactive.failed && inactive.maximum === initial.maximum,
    });
    configure(0);
    isotropic.value = 8;
    run();
    const zero = await read();
    cases.push({
      name: "zero deviatoric motion accepts any ordinary request",
      pass: !zero.failed && zero.maximum > 1e20,
    });
    isotropic.value = 0;
    configure();
    run();
    const recovered = await read();
    cases.push({
      name: "valid rates recover after rejected inputs",
      pass: !recovered.failed && recovered.maximum === initial.maximum,
    });
    const timings: unknown[] = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) run();
          }),
        );
    return { level, cases, cold, timings, bytes: bound.bytes, pass: cases.every((c) => c.pass) };
  } finally {
    bound.dispose();
    material.dispose();
    choose.dispose();
  }
}
