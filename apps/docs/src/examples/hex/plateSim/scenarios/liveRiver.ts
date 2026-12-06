import { hexCanonical as canonicalCpu, hexCenter as centerCpu } from "@hello-terrain/hex";
import { hexCanonical, hexCellsEqual, hexCenter, hexNeighbor } from "@hello-terrain/hex/tsl";
import { If, asin, float, int, ivec2, length, min, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { bareRockElevationKm, SEDIMENT_SOLID_FRACTION } from "../behaviours/rockColumns";
import { PLANET_RADIUS_KM, SURFACE_KM_PER_HEIGHT } from "../constants";
import { oceanDepthCpu } from "../crust";
import { createPlateSim, DEFAULT_PARAMS } from "../index";
import { createRiverEvolution } from "../systems/riverEvolution";
import type { Snapshot } from "../types";

/**
 * The public runtime's normalized columns and default erosion control must
 * match the physical-km builder at K=1/Myr. A restart crosses the same nonzero
 * river barrier again, detecting stale completion/sequence state after reset.
 * The reference uses the same physical builder, with independently supplied
 * physical inputs: this checks the adapter and scheduling, not a second law.
 */
export async function checkLiveRiver(renderer: WebGPURenderer, level = 5) {
  const sim = createPlateSim(level, { sediment: 0, collapse: 0, creep: 0 });
  const setup = {
    plates: [{ spin: [0, 0, 0] as [number, number, number] }],
    paint: ([, , z]: [number, number, number]) => ({
      plate: 0,
      age: 200,
      crustKm: Math.max(0, 35 + 26.4 * (z - 0.25)),
    }),
  };
  sim.setParams({ ...DEFAULT_PARAMS, arcRate: 0, hotspotRate: 0, hotspots: 0, mountainRate: 0 });
  sim.resetScenario(setup);
  const n = 2 ** level,
    width = 2 * n + 1,
    count = width * width;
  const cell = (slot: Node) =>
    ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
  const center = (slot: Node) => hexCenter(cell(slot), int(level));
  const initial = await sim.snapshot(renderer);
  const fields = new Float32Array(count * 4);
  // Sampling by the reference grid avoids relying on a separate paint formula's
  // float rounding. The physical snapshot is the adapter's initial contract.
  const position = [0, 0, 0] as [number, number, number],
    canonical = [0, 0];
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      canonicalCpu(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      centerCpu(i, j, level, position);
      const c = initial.at(position),
        slot = i + n + (j + n) * width;
      fields.set([c.crustKm, c.sediment / 1000, c.volcanic / 1000, 1], slot * 4);
    }
  const attribute = new StorageBufferAttribute(fields, 4),
    field = storage(attribute, "vec4", count);
  const reference = createRiverEvolution({
    count,
    cellAreaKm2: initial.cellAreaKm2,
    valid: (slot) => hexCellsEqual(hexCanonical(cell(slot), int(level)), cell(slot)),
    columns: (slot) => field.element(slot).xyz,
    bareHeightKm: (_slot, columns) =>
      bareRockElevationKm(columns.x, columns.z, float(oceanDepthCpu(201) * SURFACE_KM_PER_HEIGHT)),
    neighbours(slot, visit) {
      const at = center(slot).toVar(),
        c = cell(slot).toVar();
      for (let direction = 0; direction < 6; direction++) {
        const near = hexNeighbor(c, int(level), int(direction)).toVar();
        If(near.z.equal(1), () => {
          const next = uint(near.y.add(n))
            .mul(width)
            .add(uint(near.x.add(n)));
          const km = asin(min(length(at.sub(hexCenter(near.xy, int(level)))).mul(0.5), 1)).mul(
            2 * PLANET_RADIUS_KM,
          );
          visit(next, km);
        });
      }
    },
    write(slot, columns) {
      field.element(slot).xyz.assign(columns);
    },
  });
  const capture = (snapshot: Snapshot) => {
    const values: number[] = [];
    snapshot.forEachCell((c) => values.push(c.crustKm, c.sediment / 1000, c.volcanic / 1000));
    return values;
  };
  try {
    reference.request(1, 1);
    reference.tick(renderer, 2 ** level + 512);
    const result = new Float32Array(await renderer.getArrayBufferAsync(attribute));
    const control = Array.from(
      new Float32Array(await renderer.getArrayBufferAsync(reference.controlAttribute)),
    );
    const observations = [];
    let first: number[] | undefined;
    for (let repetition = 0; repetition < 2; repetition++) {
      if (repetition) sim.resetScenario(setup);
      // advance retains its public complete-request contract during migration.
      while (sim.status().time < 1 - 1e-7) await sim.advance(renderer, 1 - sim.status().time);
      const snapshot = await sim.snapshot(renderer);
      let maximumDifferenceKm = 0,
        beforeSolid = 0,
        afterSolid = 0,
        cut = 0;
      for (let j = -n; j <= n; j++)
        for (let i = -n; i <= n; i++) {
          const slot = i + n + (j + n) * width;
          if (!fields[slot * 4 + 3]) continue;
          centerCpu(i, j, level, position);
          const c = snapshot.at(position),
            actual = [c.crustKm, c.sediment / 1000, c.volcanic / 1000];
          const scales = [1, SEDIMENT_SOLID_FRACTION, 1];
          for (let component = 0; component < 3; component++) {
            maximumDifferenceKm = Math.max(
              maximumDifferenceKm,
              Math.abs(actual[component] - result[slot * 4 + component]),
            );
            beforeSolid += fields[slot * 4 + component] * scales[component];
            afterSolid += actual[component] * scales[component];
          }
          cut += fields[slot * 4] - actual[0];
        }
      const values = capture(snapshot);
      let resetDifferenceKm = 0;
      if (first)
        for (let i = 0; i < values.length; i++)
          resetDifferenceKm = Math.max(resetDifferenceKm, Math.abs(values[i] - first[i]));
      first ??= values;
      const inventoryError = Math.abs(afterSolid / beforeSolid - 1);
      const pass =
        control[0] === 8 &&
        sim.status().rivers.runs === 1 &&
        maximumDifferenceKm < 1e-5 &&
        resetDifferenceKm === 0 &&
        inventoryError < 2e-6 &&
        cut > 0;
      observations.push({
        repetition,
        time: snapshot.time,
        runs: sim.status().rivers.runs,
        maximumDifferenceKm,
        resetDifferenceKm,
        inventoryError,
        removedSolidKm3: cut * initial.cellAreaKm2,
        pass,
      });
    }
    return { level, control, observations, pass: observations.every((x) => x.pass) };
  } finally {
    reference.dispose();
    sim.dispose();
  }
}
