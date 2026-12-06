import { Fn, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createMantleFlow, type MantleFlowConfig } from "../behaviours/mantleFlow";

/** Cartesian finite differences of actual GPU velocity/pressure check the
 * original Stokes equations. Boundary tests check velocity or shear, not the
 * implementation's polynomial coefficients. No scenario target is involved.
 */
export async function checkMantleFlow(renderer: WebGPURenderer) {
  type Vector = [number, number, number];
  type Sample = { point: Vector; diagonal: Vector; off: Vector };
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  const norm = (a: number[]) => Math.hypot(...a);
  const normalize = (a: number[]): Vector => a.map((x) => x / norm(a)) as Vector;
  const scale = (a: number[], k: number) => a.map((x) => x * k);
  const subtract = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
  const tangent = (v: number[], r: number[]) => subtract(v, scale(r, dot(v, r)));
  const secondsPerMyr = 365.25 * 24 * 60 * 60 * 1e6;
  const referenceSpeed = 50; // km/Myr per kg/m³, only an error normalization.
  const diagonal: Vector = [-0.5, -0.5, 1],
    off: Vector = [0.2, -0.1, 0.3];
  const directions: Vector[] = [
    [1, 0.3, 0.5],
    [-0.4, 0.8, 0.2],
    [0.3, -0.1, 0.9],
  ].map(normalize);
  const base: MantleFlowConfig = {
    innerRadiusKm: 3480,
    outerRadiusKm: 6171,
    viscosityPaS: 1e21,
    gravityMPerSecond2: 9.81,
    innerBoundary: "free-slip",
    outerBoundary: "free-slip",
  };
  const evaluate = async (config: MantleFlowConfig, samples: Sample[]) => {
    const model = createMantleFlow(config);
    const input = storage(
      new StorageBufferAttribute(
        new Float32Array(samples.flatMap((s) => [...s.point, 0, ...s.diagonal, 0, ...s.off, 0])),
        4,
      ),
      "vec4",
      samples.length * 3,
    ).toReadOnly();
    const attribute = new StorageBufferAttribute(new Float32Array(samples.length * 4), 4);
    const output = storage(attribute, "vec4", samples.length);
    const pass = Fn(() => {
      const slot = uint(instanceIndex),
        position = input.element(slot.mul(3)).xyz;
      const density = {
        diagonal: input.element(slot.mul(3).add(1)).xyz,
        offDiagonal: input.element(slot.mul(3).add(2)).xyz,
      };
      output
        .element(slot)
        .assign(vec4(model.velocity(position, density), model.pressure(position, density)));
    })()
      .compute(samples.length)
      .setName("plateSimMantleFlowCheck");
    try {
      renderer.compute(pass as never);
      const values = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      return samples.map((_, i) => Array.from(values.slice(i * 4, i * 4 + 4)));
    } finally {
      pass.dispose();
    }
  };
  const cases = [];
  for (const innerBoundary of ["free-slip", "no-slip"] as const)
    for (const outerBoundary of ["free-slip", "no-slip"] as const) {
      const config = { ...base, innerBoundary, outerBoundary };
      const samples: Sample[] = [],
        equations: { index: number; h: number; point: Vector }[] = [];
      const boundaries: {
        index: number;
        radius: number;
        direction: Vector;
        kind: string;
        h: number;
      }[] = [];
      const add = (point: Vector) => samples.push({ point, diagonal, off });
      for (const radius of [0.65, 0.8, 0.95])
        for (const direction of directions)
          for (const relativeStep of [0.01, 0.005]) {
            const point = scale(direction, radius * config.outerRadiusKm) as Vector;
            const h = relativeStep * config.outerRadiusKm,
              index = samples.length;
            add(point);
            for (let axis = 0; axis < 3; axis++)
              for (const sign of [-2, -1, 1, 2]) {
                const next = [...point] as Vector;
                next[axis] += sign * h;
                add(next);
              }
            equations.push({ index, h, point });
          }
      for (const [radius, kind] of [
        [config.innerRadiusKm, innerBoundary],
        [config.outerRadiusKm, outerBoundary],
      ] as const)
        for (const direction of directions) {
          const h = 0.002 * config.outerRadiusKm,
            index = samples.length;
          for (const offset of [0, -h, h]) add(scale(direction, radius + offset) as Vector);
          boundaries.push({ index, radius, kind, direction, h });
        }
      const values = await evaluate(config, samples);
      const residuals = equations.map(({ index, h, point }) => {
        const center = values[index],
          laplacian = [0, 0, 0],
          gradient = [0, 0, 0];
        let divergence = 0;
        for (let axis = 0; axis < 3; axis++) {
          const farMinus = values[index + 1 + axis * 4],
            minus = values[index + 2 + axis * 4],
            plus = values[index + 3 + axis * 4],
            farPlus = values[index + 4 + axis * 4];
          // Fourth-order Cartesian differences reduce the truncation error
          // of the steep radial profile near a no-slip inner boundary.
          const first = (k: number) =>
            (farMinus[k] - 8 * minus[k] + 8 * plus[k] - farPlus[k]) / (12 * h);
          gradient[axis] = first(3) / 1000;
          divergence += first(axis);
          for (let k = 0; k < 3; k++)
            laplacian[k] +=
              ((-farMinus[k] + 16 * minus[k] - 30 * center[k] + 16 * plus[k] - farPlus[k]) * 1000) /
              secondsPerMyr /
              (12 * (h * 1000) ** 2);
        }
        const r = normalize(point),
          density =
            dot(
              diagonal,
              r.map((x) => x * x),
            ) +
            2 * (off[0] * r[0] * r[1] + off[1] * r[0] * r[2] + off[2] * r[1] * r[2]);
        const force = gradient.map(
          (x, k) =>
            x - config.viscosityPaS * laplacian[k] + config.gravityMPerSecond2 * density * r[k],
        );
        return {
          relativeStep: h / config.outerRadiusKm,
          momentumError: norm(force) / config.gravityMPerSecond2,
          divergenceError: (Math.abs(divergence) * config.outerRadiusKm) / referenceSpeed,
        };
      });
      const boundaryErrors = boundaries.map(({ index, radius, kind, direction, h }) => {
        const velocity = values[index].slice(0, 3);
        const derivative = scale(
          subtract(values[index + 2].slice(0, 3), values[index + 1].slice(0, 3)),
          1 / (2 * h),
        );
        return {
          kind,
          normalError: Math.abs(dot(velocity, direction)) / referenceSpeed,
          slipError:
            kind === "no-slip"
              ? norm(velocity) / referenceSpeed
              : (norm(tangent(subtract(derivative, scale(velocity, 1 / radius)), direction)) *
                  config.outerRadiusKm) /
                referenceSpeed,
        };
      });
      cases.push({
        name: `${innerBoundary} inner / ${outerBoundary} outer`,
        residuals,
        boundaryErrors,
        pass:
          residuals.every((r) => r.momentumError < 0.003 && r.divergenceError < 0.003) &&
          boundaryErrors.every((b) => b.normalError < 1e-5 && b.slipError < 0.003),
      });
    }
  const point = scale(directions[0], base.outerRadiusKm * 0.8) as Vector;
  const rotate = (a: Vector): Vector => [a[2], a[0], a[1]];
  const original: Sample = { point, diagonal, off };
  const values = await evaluate(base, [
    original,
    { point, diagonal: [1, 1, 1], off: [0, 0, 0] },
    { point, diagonal: scale(diagonal, 3) as Vector, off: scale(off, 3) as Vector },
    { point: rotate(point), diagonal: rotate(diagonal), off: [off[1], off[2], off[0]] },
  ]);
  const velocity = values[0].slice(0, 3);
  const viscosity = (
    await evaluate({ ...base, viscosityPaS: base.viscosityPaS * 2 }, [original])
  )[0];
  const gravity = (
    await evaluate({ ...base, gravityMPerSecond2: base.gravityMPerSecond2 * 2 }, [original])
  )[0];
  const size = (
    await evaluate(
      { ...base, innerRadiusKm: base.innerRadiusKm * 2, outerRadiusKm: base.outerRadiusKm * 2 },
      [{ ...original, point: scale(point, 2) as Vector }],
    )
  )[0];
  const error = (a: number[], b: number[]) =>
    Math.max(
      norm(subtract(a.slice(0, 3), b.slice(0, 3))) / Math.max(1, norm(b.slice(0, 3))),
      Math.abs(a[3] - b[3]) / Math.max(1, Math.abs(b[3])),
    );
  const scaling = {
    hydrostatic: norm(values[1]),
    linearity: error(values[2], scale(values[0], 3)),
    rotation: error(values[3], [...rotate(velocity as Vector), values[0][3]]),
    viscosity: error(viscosity, [...scale(velocity, 0.5), values[0][3]]),
    gravity: error(gravity, scale(values[0], 2)),
    radius: error(size, [...scale(velocity, 4), values[0][3] * 2]),
  };
  cases.push({
    name: "hydrostatic, rotation and physical parameter scaling",
    scaling,
    pass: Object.values(scaling).every((x) => x < 2e-5),
  });
  return { cases, pass: cases.every((x) => x.pass) };
}
