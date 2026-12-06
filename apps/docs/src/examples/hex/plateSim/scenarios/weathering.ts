import { SEDIMENT_SOLID_FRACTION } from "../behaviours/rockColumns";
import type { WebGPURenderer } from "three/webgpu";
import { createPlateSim, DEFAULT_PARAMS } from "../index";

/** Weathering changes volcanic rock into sediment without losing its column. */
export async function checkConservativeWeathering(renderer: WebGPURenderer, level = 6) {
  const sim = createPlateSim(level, { erosion: 0, sediment: 0, collapse: 0, creep: 0 });
  try {
    sim.setParams({
      ...DEFAULT_PARAMS,
      arcRate: 0,
      hotspotRate: 0,
      hotspots: 0,
      erosionRate: 0.004,
      mountainRate: 0,
    });
    sim.resetScenario({
      plates: [{ spin: [0, 0, 0] }, { spin: [0, 0, 0] }],
      paint: ([x]) => ({
        plate: x < 0 ? 0 : 1,
        age: 80,
        crustKm: 0,
        sediment: 0,
        volcanic: 6000,
      }),
    });
    const sum = async () => {
      let volcanic = 0;
      let sediment = 0;
      let crust = 0;
      let ageError = 0;
      const snapshot = await sim.snapshot(renderer);
      snapshot.forEachCell((column) => {
        volcanic += column.volcanic;
        sediment += column.sediment;
        crust += column.crustKm;
        ageError = Math.max(ageError, Math.abs(column.age - 80 - snapshot.time));
      });
      return { volcanic, sediment, crust, ageError };
    };
    const before = await sum();
    while (sim.status().time < 5 - 1e-6) {
      await sim.advance(renderer, Math.min(1, 5 - sim.status().time));
      await sim.reorganise(renderer);
    }
    const after = await sum();
    const relativeError =
      Math.abs(
        after.volcanic +
          after.sediment * SEDIMENT_SOLID_FRACTION -
          before.volcanic -
          before.sediment * SEDIMENT_SOLID_FRACTION,
      ) / before.volcanic;
    return {
      level,
      years: sim.status().time,
      before,
      after,
      relativeError,
      pass:
        relativeError < 1e-4 &&
        after.crust === 0 &&
        after.ageError < 0.01 &&
        sim.status().plates === 2,
    };
  } finally {
    sim.dispose();
  }
}
