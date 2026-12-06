import { Fn, float, instanceIndex, storage, uint, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { lithostaticForceTN } from "../behaviours/lithostaticForce";

/** Independent pressure integration, descending through each constant-density layer. */
function integratedPressure(columns: number[], elevation: number, depth: number) {
  const layers = [
    [1000, Math.max(-elevation, 0)],
    [2200, columns[1]],
    [2800, columns[2]],
    [2800, columns[0]],
    [3300, Infinity],
  ];
  let remaining = (Math.max(elevation, 0) + depth) * 1000,
    pressure = 0,
    integral = 0;
  for (const [density, thickness] of layers) {
    const d = Math.max(0, Math.min(remaining, thickness * 1000));
    integral += pressure * d + 0.5 * density * 9.81 * d * d;
    pressure += density * 9.81 * d;
    remaining -= d;
  }
  return integral / 1e12;
}

/** Physical layer units, fixed reference plane, Airy compensation and rigid volcanic support. */
export async function checkLithostaticForce(renderer: WebGPURenderer) {
  const cases = [
    { name: "flat reference", columns: [35, 0, 0], height: 0, compensated: true },
    { name: "thickened crust", columns: [70, 0, 0], height: (35 * 500) / 3300, compensated: true },
    {
      name: "loaded plateau",
      columns: [70, 3, 0],
      height: (35 * 500) / 3300 + 1,
      compensated: true,
    },
    { name: "sediment on normal crust", columns: [35, 3, 0], height: 1, compensated: true },
    { name: "rigid volcanic support", columns: [35, 0, 1], height: 1, compensated: false },
    {
      name: "water-loaded thin crust",
      columns: [20, 1, 0],
      height: (-15 * 500 + 1100) / 2300,
      compensated: true,
    },
    {
      name: "small relief",
      columns: [35.0001, 0, 0],
      height: ((Math.fround(35.0001) - 35) * 500) / 3300,
      compensated: true,
    },
    {
      name: "root crosses reference plane",
      columns: [140, 0, 0],
      height: (105 * 500) / 3300,
      compensated: false,
    },
  ];
  const values = new Float32Array(cases.flatMap((x) => [...x.columns, x.height]));
  const input = storage(new StorageBufferAttribute(values, 4), "vec4", cases.length).toReadOnly();
  const attribute = new StorageBufferAttribute(new Float32Array(cases.length * 4), 4);
  const output = storage(attribute, "vec4", cases.length);
  const pass = Fn(() => {
    const slot = uint(instanceIndex),
      row = input.element(slot);
    output
      .element(slot)
      .assign(
        vec4(
          lithostaticForceTN(row.xyz, row.w),
          lithostaticForceTN(row.xyz, row.w, float(150)),
          0,
          0,
        ),
      );
  })()
    .compute(cases.length)
    .setName("plateSimLithostaticForceCheck");
  try {
    renderer.compute(pass as never);
    const result = new Float32Array(await renderer.getArrayBufferAsync(attribute));
    const checks = cases.map((item, i) => {
      const columns = Array.from(values.slice(i * 4, i * 4 + 3)),
        height = values[i * 4 + 3];
      const expected = [100, 150].map(
        (depth) =>
          integratedPressure(columns, height, depth) - integratedPressure([35, 0, 0], 0, depth),
      );
      const actual = [result[i * 4], result[i * 4 + 1]];
      const error = Math.max(...actual.map((v, j) => Math.abs(v - expected[j])));
      const depthDifference = Math.abs(actual[1] - actual[0]);
      return {
        name: item.name,
        columns,
        height,
        expected,
        actual,
        error,
        depthDifference,
        pass:
          error < 2e-4 &&
          (!item.compensated || depthDifference < 2e-4) &&
          (i !== 0 || actual.every((x) => x === 0)),
      };
    });
    // The homogeneous Airy result is independent of the numerical layer integral.
    const airy = (0.5 * 2800 * 9.81 * (1 - 2800 / 3300) * (70000 ** 2 - 35000 ** 2)) / 1e12;
    checks.push({
      name: "analytic Airy plateau",
      columns: [70, 0, 0],
      height: values[7],
      expected: [airy],
      actual: [result[4]],
      error: Math.abs(result[4] - airy),
      depthDifference: 0,
      pass: Math.abs(result[4] - airy) < 2e-4,
    });
    return { cases: checks, pass: checks.every((x) => x.pass) };
  } finally {
    pass.dispose();
  }
}
