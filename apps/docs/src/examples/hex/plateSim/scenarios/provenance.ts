import type { WebGPURenderer } from "three/webgpu";
import { CRUST_KM_PER_HEIGHT, LAND_METRES } from "../constants";
import { createPlateSim, DEFAULT_PARAMS } from "../index";
import type { Column, ScenarioSetup } from "../types";

/** Passive tracers must conserve source rock and leave the physical solve identical. */
export async function checkVolcanicProvenance(renderer: WebGPURenderer, level = 5) {
  const results = [];
  for (const kind of ["transport", "exchange", "conversion", "magma"] as const) {
    const exchange = kind === "exchange";
    const spreads = exchange ? {} : { erosion: 0, sediment: 0, collapse: 0, creep: 0 };
    const sims = [
      createPlateSim(level, spreads),
      createPlateSim(level, spreads, { trackInitialVolcanic: true }),
    ];
    const setup: ScenarioSetup = {
      plates: [{ spin: [0.003, -0.005, 0.007] }, { spin: [0.003, -0.005, 0.007] }],
      paint: ([x, y, z]) => ({
        plate: x < 0 ? 0 : 1,
        age: 80,
        crustKm: kind === "conversion" || kind === "magma" ? 0 : 40 + 3 * Math.sin(11 * x + 7 * y),
        sediment: kind === "conversion" ? 9000 : 500 + 200 * Math.sin(9 * x - 5 * z),
        volcanic: kind === "conversion" ? 6000 : 1000 + 300 * Math.cos(7 * y + 4 * z),
      }),
      hotspots: kind === "magma" ? [[0, 0, 1]] : [],
    };
    if (kind === "conversion" || kind === "magma")
      setup.plates.forEach((p) => (p.spin = [0, 0, 0]));
    try {
      for (const sim of sims) {
        sim.setParams({
          ...DEFAULT_PARAMS,
          hotspots: 0,
          hotspotRate: kind === "magma" ? 1 : 0,
          arcRate: 0,
          mountainRate: 0,
          erosionRate: exchange || kind === "conversion" ? 0.004 : 0,
        });
        sim.resetScenario(setup);
      }
      let initial = 0;
      (await sims[1].snapshot(renderer)).forEachCell((c) => (initial += c.volcanic / LAND_METRES));
      for (const sim of sims) {
        while (sim.status().time < 3 - 1e-6)
          await sim.advance(renderer, Math.min(1, 3 - sim.status().time));
        await sim.reorganise(renderer);
      }
      const [plain, traced] = await Promise.all(sims.map((sim) => sim.snapshot(renderer)));
      let physicalDifference = 0;
      let total = 0;
      let converted = 0;
      let sediment = 0;
      let maximumExcess = 0;
      let minimum = Infinity;
      const fields: (keyof Pick<
        Column,
        "plate" | "elevation" | "crustKm" | "sediment" | "volcanic" | "age" | "squeeze" | "heat"
      >)[] = ["plate", "elevation", "crustKm", "sediment", "volcanic", "age", "squeeze", "heat"];
      traced.forEachCell((column, direction) => {
        const other = plain.at(direction);
        for (const field of fields)
          physicalDifference = Math.max(physicalDifference, Math.abs(column[field] - other[field]));
        const origin = column.initialVolcanic;
        if (!origin) throw new Error("Provenance readback missing");
        const values = [origin.continental, origin.sediment, origin.volcanic];
        const columns = [
          column.crustKm / CRUST_KM_PER_HEIGHT,
          column.sediment / LAND_METRES,
          column.volcanic / LAND_METRES,
        ];
        values.forEach((value, k) => {
          total += value;
          minimum = Math.min(minimum, value);
          maximumExcess = Math.max(maximumExcess, value - columns[k]);
        });
        converted += origin.continental;
        sediment += origin.sediment;
      });
      const relativeError = Math.abs(total / initial - 1);
      const pass =
        physicalDifference === 0 &&
        relativeError < 1e-5 &&
        minimum >= -1e-6 &&
        maximumExcess < 1e-6 &&
        (kind !== "conversion" || converted > 0) &&
        (kind !== "exchange" || sediment > 0);
      results.push({
        kind,
        initial,
        total,
        converted,
        sediment,
        relativeError,
        physicalDifference,
        minimum,
        maximumExcess,
        pass,
      });
    } finally {
      sims.forEach((sim) => sim.dispose());
    }
  }
  return { level, results, pass: results.every((result) => result.pass) };
}

/** A snapshot taken immediately after the last CPU river solve must agree
 * with the GPU probe, which uploads pending attributes before reading them. */
export async function checkRiverReadback(renderer: WebGPURenderer, level = 5) {
  const sim = createPlateSim(level);
  try {
    sim.setJitter(false);
    sim.setParams({ ...DEFAULT_PARAMS, arcRate: 0, hotspotRate: 0, hotspots: 0, mountainRate: 0 });
    sim.resetScenario({
      plates: [{ spin: [0, 0, 0] }, { spin: [0, 0, 0] }],
      paint: ([x, y]) => ({ plate: x < 0 ? 0 : 1, crustKm: 35 + 25 * Math.max(y, 0), age: 80 }),
    });
    while (sim.status().time < 1 - 1e-6)
      await sim.advance(renderer, Math.min(1, 1 - sim.status().time));
    const snapshot = await sim.snapshot(renderer);
    let peak = -Infinity;
    let direction: [number, number, number] = [0, 1, 0];
    snapshot.forEachCell((column, at) => {
      if (column.elevation > peak) {
        peak = column.elevation;
        direction = [...at];
      }
    });
    const column = snapshot.at(direction);
    const inspected = await sim.inspect(renderer, sim.pick(direction));
    // Inspect's displayed elevation subtracts the plains offset. Compare
    // physical crust and sediment on this emerged peak instead.
    const difference = Math.max(
      Math.abs(column.crustKm - inspected.crustKm),
      Math.abs(column.sediment - inspected.sedimentMetres),
    );
    return {
      level,
      years: sim.status().time,
      riverRuns: sim.status().rivers.runs,
      column,
      inspected,
      difference,
      pass: sim.status().rivers.runs === 1 && difference < 1e-6,
    };
  } finally {
    sim.dispose();
  }
}
