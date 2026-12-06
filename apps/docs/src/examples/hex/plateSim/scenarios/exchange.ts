import type { WebGPURenderer } from "three/webgpu";
import { PLANET_RADIUS_KM } from "../constants";
import { createPlateSim, DEFAULT_PARAMS } from "../index";

/**
 * A stationary spherical-harmonic diffusion check. All cells are continent,
 * with a smooth thickness perturbation and only creep enabled. Its mass is
 * invariant and its amplitude decays at a known rate. This detects exchange
 * rates silently slowing on finer grids, independently of the Earth targets.
 */
export async function checkConservativeExchange(renderer: WebGPURenderer, level: number) {
  const diffusivity = 30_000;
  const years = 2;
  const harmonic = (z: number) => (35 * z ** 4 - 30 * z * z + 3) / 8;
  const sim = createPlateSim(level, { erosion: 0, sediment: 0, collapse: 0, creep: diffusivity });
  const began = performance.now();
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
      plates: [{ spin: [0, 0, 0] }],
      paint: ([, , z]) => ({ plate: 0, crustKm: 40 + 3 * harmonic(z), age: 80 }),
    });
    const before = await sim.measure(renderer);
    while (sim.status().time < years - 1e-6) {
      await sim.advance(renderer, Math.min(1, years - sim.status().time));
    }
    const after = await sim.measure(renderer);
    const snapshot = await sim.snapshot(renderer);
    let weighted = 0;
    let squared = 0;
    let minimum = Infinity;
    let maximum = -Infinity;
    snapshot.forEachCell((column, [, , z]) => {
      const shape = harmonic(z);
      weighted += (column.crustKm - 40) * shape;
      squared += shape * shape;
      minimum = Math.min(minimum, column.crustKm);
      maximum = Math.max(maximum, column.crustKm);
    });
    const amplitudeKm = weighted / squared;
    const expectedAmplitudeKm = 3 * Math.exp((-20 * diffusivity * years) / PLANET_RADIUS_KM ** 2);
    const relativeMassError = Math.abs(after.crustVolume / before.crustVolume - 1);
    return {
      level,
      years,
      diffusivity,
      seconds: (performance.now() - began) / 1000,
      amplitudeKm,
      expectedAmplitudeKm,
      relativeMassError,
      minimum,
      maximum,
      massPass: relativeMassError < 1e-4,
      bounded: minimum >= 40 - 9 / 7 - 1e-4 && maximum <= 43 + 1e-4,
      amplitudePass: Math.abs(amplitudeKm / expectedAmplitudeKm - 1) < 0.02,
      status: sim.status(),
    };
  } finally {
    sim.dispose();
  }
}
