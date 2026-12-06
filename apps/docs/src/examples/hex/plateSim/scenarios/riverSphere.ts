import { hexCellCount } from "@hello-terrain/hex";
import { hexCanonical, hexCellsEqual, hexCenter, hexNeighbor } from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  asin,
  float,
  instanceIndex,
  int,
  ivec2,
  length,
  max,
  min,
  select,
  storage,
  uint,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import {
  bareRockElevationKm,
  CONTINENT_SURFACE_RESPONSE,
  SEDIMENT_SOLID_FRACTION,
} from "../behaviours/rockColumns";
import { PLANET_RADIUS_KM } from "../constants";
import { createRiverEvolution } from "../systems/riverEvolution";

/**
 * End-to-end physical river solve on the actual spherical topology. The smooth
 * cap is initial data, with varying cover/markers and a fixed cooling basement.
 * Equal physical conditions are used at each level. This is a conservation and
 * integration fixture, not a substitute for the feature/resolution scenarios.
 * Optional timing instrumentation runs outside the solver and cannot select work.
 */
export async function checkRiverSphere(
  renderer: WebGPURenderer,
  level = 7,
  time?: (run: () => void) => Promise<unknown>,
  batches = 2 ** level + 512,
) {
  const n = 2 ** level,
    width = 2 * n + 1,
    count = width * width;
  const cell = (slot: Node) =>
    ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
  const valid = (slot: Node) => hexCellsEqual(hexCanonical(cell(slot), int(level)), cell(slot));
  const center = (slot: Node) => hexCenter(cell(slot), int(level));
  const attribute = new StorageBufferAttribute(new Float32Array(count * 8), 4),
    field = storage(attribute, "vec4", count * 2);
  const row = (slot: Node, offset: number) => field.element(slot.mul(2).add(offset));
  const initialize = Fn(() => {
    const slot = uint(instanceIndex);
    If(valid(slot), () => {
      const point = center(slot).toVar();
      const columns = vec3(
        max(float(35).add(point.z.sub(0.25).mul(4 / CONTINENT_SURFACE_RESPONSE)), 0),
        select(point.z.greaterThan(0.6), float(0), point.x.mul(0.02).add(0.03)),
        select(point.z.greaterThan(0.6), float(0), point.z.add(1).mul(0.05)),
      ).toVar();
      row(slot, 0).assign(vec4(columns, float(slot)));
      row(slot, 1).assign(vec4(columns.mul(vec3(0.1, 0.2 * SEDIMENT_SOLID_FRACTION, 0.7)), -97));
    }).Else(() => {
      row(slot, 0).assign(vec4(0));
      row(slot, 1).assign(vec4(0));
    });
  })()
    .compute(count)
    .setName("plateSimRiverSphereInitialize");
  const river = createRiverEvolution({
    count,
    cellAreaKm2: (4 * Math.PI * PLANET_RADIUS_KM ** 2) / hexCellCount(level),
    valid,
    columns: (slot) => row(slot, 0).xyz,
    markers: (slot) => row(slot, 1).xyz,
    bareHeightKm: (_slot, columns) => bareRockElevationKm(columns.x, columns.z, float(-5.6)),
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
    write(slot, columns, markers) {
      row(slot, 0).xyz.assign(columns);
      row(slot, 1).xyz.assign(markers);
    },
  });
  const summarize = (data: Float32Array, initial?: Float32Array) => {
    let solid = 0,
      marked = 0,
      minimum = Infinity,
      excess = 0,
      metadataErrors = 0,
      cells = 0,
      continental = 0,
      bulkSediment = 0;
    for (let slot = 0; slot < count; slot++) {
      const offset = slot * 8;
      if (data[offset + 7] !== -97) continue;
      cells++;
      continental += data[offset];
      bulkSediment += data[offset + 1];
      for (let component = 0; component < 3; component++) {
        const stock = data[offset + component],
          tracer = data[offset + 4 + component];
        const scale = component === 1 ? SEDIMENT_SOLID_FRACTION : 1;
        solid += stock * scale;
        marked += tracer;
        minimum = Math.min(minimum, stock, tracer);
        excess = Math.max(excess, tracer - stock * scale);
      }
      if (
        initial &&
        (data[offset + 3] !== initial[offset + 3] || data[offset + 7] !== initial[offset + 7])
      )
        metadataErrors++;
    }
    return { solid, marked, continental, bulkSediment, minimum, excess, metadataErrors, cells };
  };
  // Submission budget is independent of observed state. Completion is checked
  // afterward, never inferred from having submitted this many ticks.
  const runs = [];
  try {
    renderer.compute(initialize as never);
    const initial = new Float32Array(await renderer.getArrayBufferAsync(attribute));
    const before = summarize(initial);
    for (let repeat = 0; repeat < 4; repeat++) {
      river.reset(renderer);
      renderer.compute(initialize as never);
      await renderer.getArrayBufferAsync(river.controlAttribute);
      river.request(1, 1);
      const began = performance.now();
      const timing =
        time && repeat > 0 ? await time(() => river.tick(renderer, batches)) : undefined;
      if (!time || repeat === 0) river.tick(renderer, batches);
      const control = Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(river.controlAttribute)),
      );
      const completionMilliseconds = performance.now() - began;
      const status = Array.from(
        new Uint32Array(await renderer.getArrayBufferAsync(river.statusAttribute)),
      );
      const output = await renderer.getArrayBufferAsync(attribute);
      const after = summarize(new Float32Array(output), initial);
      const outputHash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", output)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
      const inventoryError = Math.abs(after.solid / before.solid - 1),
        markerError = Math.abs(after.marked / before.marked - 1);
      const removedSolidKm3 =
        ((before.continental - after.continental) * 4 * Math.PI * PLANET_RADIUS_KM ** 2) /
        hexCellCount(level);
      const pass =
        control[0] === 8 &&
        control[3] === 0 &&
        inventoryError < 2e-6 &&
        markerError < 2e-6 &&
        after.minimum >= 0 &&
        after.excess < 2e-6 &&
        after.metadataErrors === 0 &&
        after.cells === hexCellCount(level) &&
        removedSolidKm3 > 0;
      runs.push({
        repeat,
        control,
        status,
        after,
        outputHash,
        inventoryError,
        markerError,
        removedSolidKm3,
        completionMilliseconds,
        timing,
        pass,
      });
    }
    const incompleteBasins = [];
    if (!runs.every((r) => r.pass)) {
      const controls = new Float32Array(
        await renderer.getArrayBufferAsync(river.diagnosticAttributes.basins),
      );
      for (let slot = 0; slot < count; slot++)
        if (controls[slot * 12 + 3] > 0 && controls[slot * 12 + 2] !== 3)
          incompleteBasins.push({
            slot,
            values: Array.from(controls.subarray(slot * 12, slot * 12 + 12)),
          });
    }
    return {
      level,
      slots: count,
      cells: hexCellCount(level),
      batches,
      solverBytes: river.bytes,
      inputBytes: attribute.array.byteLength,
      before,
      runs,
      incompleteBasins,
      failedSystem:
        incompleteBasins.length && level <= 7
          ? {
              input: Array.from(
                new Float32Array(
                  await renderer.getArrayBufferAsync(river.diagnosticAttributes.input),
                ),
              ),
              solution: Array.from(
                new Float32Array(
                  await renderer.getArrayBufferAsync(river.diagnosticAttributes.solution),
                ),
              ),
            }
          : undefined,
      pass: runs.every((r) => r.pass),
    };
  } finally {
    river.dispose();
    initialize.dispose();
  }
}
