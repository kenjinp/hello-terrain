import { Fn, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import {
  bareRockElevationKm,
  erodeRockColumns,
  sedimentLoadedElevation,
  SEDIMENT_SOLID_FRACTION,
} from "../behaviours/rockColumns";

/** Independent mass/height witnesses for the GPU material conversion itself. */
export async function checkRockColumns(renderer: WebGPURenderer) {
  const fixtures = [
    {
      name: "cover, lava, then basement",
      before: [40, 1, 0.5],
      lowering: 1,
      after: [38.9, 0, 0.0],
      load: 3.4,
      achieved: 1,
    },
    {
      name: "loose sediment only",
      before: [40, 3, 2],
      lowering: 0.5,
      after: [40, 1.5, 2],
      load: 1.5,
      achieved: 0.5,
    },
    {
      name: "solid lava becomes porous sediment",
      before: [0, 0, 2],
      lowering: 0.75,
      after: [0, 0, 1.25],
      load: 1.125,
      achieved: 0.75,
    },
    {
      name: "exhaustion bounds the request",
      before: [0.1, 0.1, 0.1],
      lowering: 1,
      after: [0, 0, 0],
      load: 0.4,
      achieved: 0.1 * (5 / 33 + 1 / 3 + 1),
    },
    {
      name: "negative forcing does nothing",
      before: [30, 2, 1],
      lowering: -1,
      after: [30, 2, 1],
      load: 0,
      achieved: 0,
    },
    {
      name: "unrepresentable removal emits no sediment",
      before: [100, 0, 0],
      lowering: 1e-8,
      after: [100, 0, 0],
      load: 0,
      achieved: 0,
    },
  ];
  const count = fixtures.length;
  // The fourth components represent unrelated packed metadata. Applying the
  // behavior must leave them byte-for-byte unchanged.
  const initialColumns = new Float32Array(fixtures.flatMap((f, i) => [...f.before, 1024 + i]));
  const initialMarkers = new Float32Array(
    fixtures.flatMap((f, i) => [
      f.before[0] * 0.2,
      f.before[1] * SEDIMENT_SOLID_FRACTION * 0.4,
      f.before[2] * 0.6,
      2048 + i,
    ]),
  );
  const columnAttribute = new StorageBufferAttribute(initialColumns.slice(), 4);
  const markerAttribute = new StorageBufferAttribute(initialMarkers.slice(), 4);
  const requestAttribute = new StorageBufferAttribute(
    new Float32Array(fixtures.map((f) => f.lowering)),
    1,
  );
  const resultAttribute = new StorageBufferAttribute(new Float32Array(count * 4), 4);
  const columns = storage(columnAttribute, "vec4", count),
    markers = storage(markerAttribute, "vec4", count),
    requests = storage(requestAttribute, "float", count).toReadOnly(),
    results = storage(resultAttribute, "vec4", count);
  const apply = Fn(() => {
    const slot = uint(instanceIndex);
    const result = erodeRockColumns(
      columns.element(slot).xyz,
      requests.element(slot),
      markers.element(slot).xyz,
    );
    columns.element(slot).xyz.assign(result.columns);
    markers.element(slot).xyz.assign(result.markers!);
    results
      .element(slot)
      .assign(
        vec4(
          result.sedimentLoadKm,
          result.markedLoadKm!,
          result.achievedLoweringKm,
          result.unfilledLoweringKm,
        ),
      );
  })()
    .compute(count)
    .setName("plateSimRockColumnsFixture");
  const solid = (a: ArrayLike<number>, offset: number) =>
    a[offset] + a[offset + 1] * (2 / 3) + a[offset + 2];
  const marked = (a: ArrayLike<number>, offset: number) =>
    a[offset] + a[offset + 1] + a[offset + 2];
  try {
    renderer.compute(apply as never);
    const [columnData, markerData, resultData] = await Promise.all([
      renderer.getArrayBufferAsync(columnAttribute),
      renderer.getArrayBufferAsync(markerAttribute),
      renderer.getArrayBufferAsync(resultAttribute),
    ]);
    const after = new Float32Array(columnData),
      afterMarkers = new Float32Array(markerData),
      output = new Float32Array(resultData);
    const cases = fixtures.map((fixture, i) => {
      const offset = i * 4;
      const actual = Array.from(after.subarray(offset, offset + 3));
      const load = output[offset],
        markedLoad = output[offset + 1];
      const solidBefore = solid(initialColumns, offset),
        solidAfter = solid(after, offset) + load * (2 / 3);
      const markedBefore = marked(initialMarkers, offset),
        markedAfter = marked(afterMarkers, offset) + markedLoad;
      const relativeSolidError = Math.abs(solidAfter - solidBefore) / Math.max(solidBefore, 1e-20);
      const relativeMarkerError =
        Math.abs(markedAfter - markedBefore) / Math.max(markedBefore, 1e-20);
      const maximumColumnError = Math.max(...actual.map((v, j) => Math.abs(v - fixture.after[j])));
      const metadataPreserved =
        after[offset + 3] === initialColumns[offset + 3] &&
        afterMarkers[offset + 3] === initialMarkers[offset + 3];
      const bounded =
        actual.every((value, j) => value >= 0 && value <= initialColumns[offset + j]) &&
        [1, 2 / 3, 1].every(
          (fraction, j) =>
            afterMarkers[offset + j] >= 0 &&
            afterMarkers[offset + j] <= actual[j] * fraction + 1e-6,
        ) &&
        markedLoad >= 0 &&
        markedLoad <= load * (2 / 3) + 1e-6;
      return {
        name: fixture.name,
        actual,
        load,
        markedLoad,
        achievedLoweringKm: output[offset + 2],
        unfilledLoweringKm: output[offset + 3],
        relativeSolidError,
        relativeMarkerError,
        maximumColumnError,
        metadataPreserved,
        bounded,
        pass:
          relativeSolidError < 1e-6 &&
          relativeMarkerError < 1e-6 &&
          maximumColumnError < 5e-6 &&
          Math.abs(load - fixture.load) < 5e-6 &&
          Math.abs(output[offset + 2] - fixture.achieved) < 1e-6 &&
          metadataPreserved &&
          bounded,
      };
    });
    // Independent Airy displacement witnesses, including both sides of the
    // same emergence threshold: -1 km requires 23/11 km of submerged sediment.
    const elevationFixtures = [
      { bare: 1, sediment: 0, expected: 1 },
      { bare: 1, sediment: 3, expected: 2 },
      { bare: -1, sediment: 1, expected: -12 / 23 },
      { bare: -1, sediment: 23 / 11, expected: 0 },
      { bare: -1, sediment: 23 / 11 + 3, expected: 1 },
      { bare: 0, sediment: 3, expected: 1 },
    ];
    const elevationAttribute = new StorageBufferAttribute(
      new Float32Array(elevationFixtures.flatMap((f) => [f.bare, f.sediment, 0, 0])),
      4,
    );
    const elevation = storage(elevationAttribute, "vec4", elevationFixtures.length);
    const loadSurface = Fn(() => {
      const row = elevation.element(uint(instanceIndex));
      row.z.assign(sedimentLoadedElevation(row.x, row.y));
    })()
      .compute(elevationFixtures.length)
      .setName("plateSimSedimentLoadingFixture");
    try {
      renderer.compute(loadSurface as never);
      const elevations = new Float32Array(await renderer.getArrayBufferAsync(elevationAttribute));
      const loading = elevationFixtures.map((fixture, i) => ({
        ...fixture,
        actual: elevations[i * 4 + 2],
        pass: Math.abs(elevations[i * 4 + 2] - fixture.expected) < 1e-6,
      }));
      const basement = await checkBareBasement(renderer);
      return {
        cases,
        loading,
        basement,
        pass:
          cases.every((c) => c.pass) &&
          loading.every((c) => c.pass) &&
          basement.every((c) => c.pass),
      };
    } finally {
      loadSurface.dispose();
    }
  } finally {
    apply.dispose();
  }
}

async function checkBareBasement(renderer: WebGPURenderer) {
  const fixtures = [
    {
      name: "zero continent retains ocean cooling basement",
      c: 0,
      v: 0,
      ocean: -5.6,
      flexure: 0,
      expected: -5.6,
    },
    {
      name: "thin continental material cannot create a phantom root",
      c: 1,
      v: 0,
      ocean: -5.6,
      flexure: 0,
      expected: -5.6,
    },
    { name: "normal continent is at sea level", c: 35, v: 0, ocean: -5.6, flexure: 0, expected: 0 },
    {
      name: "thick continent displaces mantle under air",
      c: 55,
      v: 0,
      ocean: -5.6,
      flexure: 0,
      expected: 100 / 33,
    },
    {
      name: "thin continent includes displaced water",
      c: 20,
      v: 0,
      ocean: -5.6,
      flexure: 0,
      expected: -75 / 23,
    },
    {
      name: "rigid volcanic support is in physical km",
      c: 0,
      v: 1,
      ocean: -5.6,
      flexure: 0,
      expected: -4.6,
    },
    {
      name: "elastic bending is added in physical km",
      c: 20,
      v: 1,
      ocean: -5.6,
      flexure: -0.5,
      expected: -75 / 23 + 0.5,
    },
  ];
  const inputAttribute = new StorageBufferAttribute(
    new Float32Array(fixtures.flatMap((f) => [f.c, f.v, f.ocean, f.flexure])),
    4,
  );
  const outputAttribute = new StorageBufferAttribute(new Float32Array(fixtures.length), 1);
  const input = storage(inputAttribute, "vec4", fixtures.length).toReadOnly(),
    output = storage(outputAttribute, "float", fixtures.length);
  const pass = Fn(() => {
    const slot = uint(instanceIndex),
      r = input.element(slot);
    output.element(slot).assign(bareRockElevationKm(r.x, r.y, r.z, r.w));
  })()
    .compute(fixtures.length)
    .setName("plateSimBareBasementFixture");
  try {
    renderer.compute(pass as never);
    const values = new Float32Array(await renderer.getArrayBufferAsync(outputAttribute));
    return fixtures.map((f, i) => ({
      ...f,
      actual: values[i],
      pass: Math.abs(values[i] - f.expected) < 1e-6,
    }));
  } finally {
    pass.dispose();
  }
}
