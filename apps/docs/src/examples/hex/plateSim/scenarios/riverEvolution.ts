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
      river.request(1, fixture.rate);
      river.tick(renderer);
      const firstControl = new Float32Array(
        await renderer.getArrayBufferAsync(river.controlAttribute),
      );
      const firstColumns = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      const incompletePreservesInput =
        firstControl[0] === 8 || firstColumns.every((v, i) => v === initial[i]);
      // Fixed submission budget, not a host convergence loop. GPU gates choose
      // all stages and completion; the fixture observes results only afterward.
      river.tick(renderer, 47);
      const control = new Float32Array(await renderer.getArrayBufferAsync(river.controlAttribute));
      const status = new Uint32Array(await renderer.getArrayBufferAsync(river.statusAttribute));
      const diagnostics = {
        control: Array.from(control),
        status: Array.from(status),
        bytes: river.bytes,
      };
      const actual = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      river.tick(renderer, 8);
      const repeated = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      const extraTicksInert = repeated.every((v, i) => v === actual[i]);
      river.request(1, 0);
      river.tick(renderer, 16);
      const secondControl = new Float32Array(
        await renderer.getArrayBufferAsync(river.controlAttribute),
      );
      const second = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      const secondMaximumChange = second.reduce(
        (maximum, v, i) => Math.max(maximum, Math.abs(v - actual[i])),
        0,
      );
      const nextRequest =
        secondControl[0] === 8 && secondControl[1] === 2 && second.every((v, i) => v === actual[i]);
      river.reset(renderer);
      river.tick(renderer, 8);
      const resetControl = new Float32Array(
        await renderer.getArrayBufferAsync(river.controlAttribute),
      );
      const resetColumns = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      const resetIdle = resetControl[0] === 0 && resetColumns.every((v, i) => v === second[i]);
      let cancelledIncomplete = true;
      if (fixture.name.startsWith("bedrock")) {
        attribute.array.set(initial);
        attribute.needsUpdate = true;
        river.request(1, fixture.rate);
        river.tick(renderer);
        const pending = new Float32Array(
          await renderer.getArrayBufferAsync(river.controlAttribute),
        );
        river.reset(renderer);
        river.tick(renderer, 48);
        const cancelled = new Float32Array(await renderer.getArrayBufferAsync(attribute));
        const idle = new Float32Array(await renderer.getArrayBufferAsync(river.controlAttribute));
        cancelledIncomplete =
          pending[0] !== 8 && idle[0] === 0 && cancelled.every((v, i) => v === initial[i]);
        river.request(1, fixture.rate);
        river.tick(renderer, 48);
        const restarted = new Float32Array(await renderer.getArrayBufferAsync(attribute));
        cancelledIncomplete &&= restarted.every((v, i) => v === actual[i]);
      }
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
        control[0] === 8 &&
        control[3] === 0 &&
        incompletePreservesInput &&
        extraTicksInert &&
        nextRequest &&
        resetIdle &&
        cancelledIncomplete &&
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
        incompletePreservesInput,
        extraTicksInert,
        nextRequest,
        secondControl: Array.from(secondControl),
        secondMaximumChange,
        resetIdle,
        cancelledIncomplete,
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
