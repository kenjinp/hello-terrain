import { If, float, storage, uint } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { bareRockElevationKm, SEDIMENT_SOLID_FRACTION } from "../behaviours/rockColumns";
import { createRiverEvolution } from "../systems/riverEvolution";

/** Full GPU material chain; units, metadata, positivity and solid provenance. */
export async function checkRiverEvolution(renderer: WebGPURenderer) {
  const fixtures = [
    {
      name: "zero erosion preserves every column",
      columns: [
        [35, 0.2, 0],
        [40, 0.1, 0.5],
        [45, 0.3, 0],
      ],
      rate: 0,
    },
    {
      name: "bedrock incision supplies conservative bulk sediment",
      columns: [
        [35, 0, 0],
        [40, 0, 0],
        [45, 0, 0],
        [50, 0, 0],
      ],
      rate: 20,
    },
    {
      name: "loose cover and lava are removed before basement",
      columns: [
        [35, 0, 0],
        [40, 0.1, 0.2],
        [45, 0.3, 0.5],
        [50, 0.5, 1],
      ],
      rate: 20,
    },
    {
      name: "no outlet retains an isolated land basin",
      columns: [
        [40, 0.2, 0],
        [42, 0.1, 0],
        [44, 0.3, 0],
      ],
      rate: 20,
    },
    {
      name: "submerged sediment remains an outlet reservoir",
      columns: [
        [0, 0.1, 0],
        [0, 0.2, 0],
        [0, 0.3, 0],
      ],
      rate: 20,
    },
    {
      name: "a dry sill retains sediment in its closed lowland",
      columns: [
        [35, 0, 0],
        [61.4, 0, 0],
        [41.6, 0.2, 0],
      ],
      rate: 0.1,
    },
  ];
  const cases = [];
  for (const fixture of fixtures) {
    const count = fixture.columns.length;
    const initial = new Float32Array(count * 8);
    fixture.columns.forEach((c, i) => {
      initial.set(
        [...c, -5.6, c[0] * 0.1, c[1] * SEDIMENT_SOLID_FRACTION * 0.2, c[2] * 0.7, 100 + i],
        i * 8,
      );
    });
    const attribute = new StorageBufferAttribute(initial.slice(), 4),
      state = storage(attribute, "vec4", count * 2);
    const river = createRiverEvolution({
      count,
      cellAreaKm2: 100,
      valid: () => float(1).greaterThan(0),
      columns: (slot) => state.element(slot.mul(2)).xyz,
      markers: (slot) => state.element(slot.mul(2).add(1)).xyz,
      bareHeightKm: (slot, columns) =>
        bareRockElevationKm(columns.x, columns.z, state.element(slot.mul(2)).w),
      neighbours(slot, visit) {
        If(slot.greaterThan(0), () => visit(slot.sub(uint(1)), float(10)));
        If(slot.add(uint(1)).lessThan(uint(count)), () => visit(slot.add(uint(1)), float(10)));
      },
      write(slot, columns, markers) {
        state.element(slot.mul(2)).xyz.assign(columns);
        state.element(slot.mul(2).add(1)).xyz.assign(markers);
      },
    });
    try {
      const diagnostics = await river.run(renderer, 1, fixture.rate);
      const actual = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      let before = 0,
        after = 0,
        markedBefore = 0,
        markedAfter = 0,
        minimum = Infinity,
        markerExcess = 0,
        metadataPreserved = true,
        maximumChange = 0;
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          const scale = k === 1 ? SEDIMENT_SOLID_FRACTION : 1;
          before += initial[i * 8 + k] * scale;
          after += actual[i * 8 + k] * scale;
          markedBefore += initial[i * 8 + 4 + k];
          markedAfter += actual[i * 8 + 4 + k];
          minimum = Math.min(minimum, actual[i * 8 + k], actual[i * 8 + 4 + k]);
          markerExcess = Math.max(markerExcess, actual[i * 8 + 4 + k] - actual[i * 8 + k] * scale);
          maximumChange = Math.max(maximumChange, Math.abs(actual[i * 8 + k] - initial[i * 8 + k]));
        }
        metadataPreserved &&=
          actual[i * 8 + 3] === initial[i * 8 + 3] && actual[i * 8 + 7] === initial[i * 8 + 7];
      }
      const inventoryError = Math.abs(after - before) / Math.max(before, 1),
        markerError = Math.abs(markedAfter - markedBefore) / Math.max(markedBefore, 1);
      const unchanged =
        fixture.rate === 0 ||
        fixture.name.startsWith("no outlet") ||
        fixture.name.startsWith("submerged");
      const activity = unchanged
        ? maximumChange < 2e-6
        : fixture.rate >= 20
          ? maximumChange > 0.01
          : true;
      const sillRetained =
        !fixture.name.startsWith("a dry sill") || Math.abs(actual[17] - initial[17]) < 2e-6;
      const pass =
        inventoryError < 2e-6 &&
        markerError < 2e-6 &&
        minimum >= 0 &&
        markerExcess < 2e-6 &&
        metadataPreserved &&
        activity &&
        sillRetained;
      cases.push({
        name: fixture.name,
        diagnostics,
        before,
        after,
        inventoryError,
        markerError,
        minimum,
        markerExcess,
        metadataPreserved,
        activity,
        sillRetained,
        maximumChange,
        columns: Array.from(actual),
        pass,
      });
    } catch (error) {
      cases.push({ name: fixture.name, error: String(error), pass: false });
    } finally {
      river.dispose();
    }
  }
  return { cases, pass: cases.every((c) => c.pass) };
}
