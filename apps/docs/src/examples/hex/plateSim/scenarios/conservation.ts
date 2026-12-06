import type { WebGPURenderer } from "three/webgpu";
import { createPlateSim, DEFAULT_PARAMS } from "../index";
import type { Measurements } from "../types";

/**
 * A movement-only invariant, separate from the Earth feature targets.
 * Non-uniform columns ride on two plates with the same rigid rotation.
 * No erosion, spreading, magma or relative plate motion can change the
 * totals. This catches both dropped arrivals and copied hole patches.
 */
export async function checkConservativeMovement(
  renderer: WebGPURenderer,
  level: number,
  ocean = false,
  converging = false,
  uniformColumns = false,
) {
  const sim = createPlateSim(level, { erosion: 0, sediment: 0, collapse: 0, creep: 0 });
  try {
    sim.setParams({
      ...DEFAULT_PARAMS,
      erosionRate: 0,
      mountainRate: 0,
      arcRate: 0,
      hotspotRate: 0,
      hotspots: 0,
    });
    sim.resetScenario({
      plates: [
        { spin: converging ? [0, 0.006, 0] : [0.003, -0.005, 0.007] },
        { spin: converging ? [0, -0.006, 0] : [0.003, -0.005, 0.007] },
      ],
      paint: ([x, y, z]) => ({
        plate: x < 0 ? 0 : 1,
        crustKm: ocean
          ? 0
          : uniformColumns
            ? 40
            : 40 + 3 * Math.sin(11 * x + 7 * y) + 2 * Math.cos(9 * z),
        age: 80,
        sediment: uniformColumns ? 500 : 500 + 200 * Math.sin(9 * x - 5 * z),
        volcanic: uniformColumns ? 300 : 300 + 150 * Math.cos(7 * y + 4 * z),
      }),
    });
    const before = await sim.measure(renderer);
    while (sim.status().time < 10 - 1e-6) {
      if (10 - sim.status().time <= 1) await sim.advanceTo(renderer, 10);
      else await sim.advance(renderer, 1);
      await sim.reorganise(renderer);
    }
    await sim.advanceTo(renderer, 10);
    if (sim.status().time !== 10 || sim.status().rivers.runs !== 10)
      throw new Error("Conservation run did not complete its exact endpoint and river barriers");
    const after = await sim.measure(renderer);
    const snapshot = await sim.snapshot(renderer);
    let nonnegative = true;
    let uniformError = 0;
    let ageError = 0;
    snapshot.forEachCell((column) => {
      if (!converging) ageError = Math.max(ageError, Math.abs(column.age - 90));
      for (const value of [column.crustKm, column.sediment, column.volcanic]) {
        if (!Number.isFinite(value) || value < -1e-6) nonnegative = false;
      }
      if (uniformColumns && !converging) {
        uniformError = Math.max(
          uniformError,
          Math.abs(column.sediment / 500 - 1),
          Math.abs(column.volcanic / 300 - 1),
        );
      }
    });
    if (sim.status().plates !== 2 || ageError > 0.01)
      throw new Error(
        `Conservation run did not execute: plates=${sim.status().plates}, age error=${ageError}`,
      );
    const fields: (keyof Pick<
      Measurements,
      "crustVolume" | "sedimentVolume" | "volcanicVolume"
    >)[] = ["crustVolume", "sedimentVolume", "volcanicVolume"];
    const checks = fields.map((field) => ({
      field,
      before: before[field],
      after: after[field],
      relativeError: Math.abs(after[field] - before[field]) / Math.max(before[field], 1),
      pass: Math.abs(after[field] - before[field]) / Math.max(before[field], 1) < 1e-4,
    }));
    return {
      level,
      ocean,
      converging,
      uniformColumns,
      ageError,
      uniformError,
      uniformPass: uniformError < 1e-3,
      years: sim.status().time,
      status: sim.status(),
      nonnegative,
      checks,
    };
  } finally {
    sim.dispose();
  }
}
