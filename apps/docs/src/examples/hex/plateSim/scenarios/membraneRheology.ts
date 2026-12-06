import { Fn, Loop, float, instanceIndex, storage, uint, vec2, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import {
  createMembraneRheology,
  type MembraneRheologyConfig,
} from "../behaviours/membraneRheology";

/** Independent time integration of the original overstress ODE, plus analytic
 * no-yield/fully-weakened limits, incompressibility, work and time subdivision. */
export async function checkMembraneRheology(renderer: WebGPURenderer) {
  const config: MembraneRheologyConfig = {
    viscosityPaS: 1e23,
    plasticViscosityPaS: 1e21,
    cohesionPa: 20e6,
    weakenedCohesionPa: 5e6,
    frictionDegrees: 30,
    weakenedFrictionDegrees: 7.5,
    weakeningStart: 0.5,
    weakeningEnd: 1.5,
  };
  const settings = [];
  for (const pressure of [0, 100e6])
    for (const stress of [
      [0, 0],
      [10e6, 0],
      [200e6, 50e6],
      [-200e6, -50e6],
      [200e6, -200e6],
    ])
      for (const initial of [0, 0.75, 2])
        for (const duration of [0, 1e-5, 0.2, 4])
          settings.push({ pressure, stress, initial, duration });
  const cases = [];
  for (const weakening of [true, false]) {
    const selected = weakening
      ? config
      : {
          ...config,
          weakenedCohesionPa: config.cohesionPa,
          weakenedFrictionDegrees: config.frictionDegrees,
        };
    const model = createMembraneRheology(selected);
    const inputs = new Float32Array(settings.length * 8);
    for (const [i, s] of settings.entries())
      inputs.set([...s.stress, s.pressure, s.initial, s.duration, 0, 0, 0], i * 8);
    const input = storage(
      new StorageBufferAttribute(inputs, 4),
      "vec4",
      settings.length * 2,
    ).toReadOnly();
    const attribute = new StorageBufferAttribute(new Float32Array(settings.length * 20), 4);
    const output = storage(attribute, "vec4", settings.length * 5);
    const compute = Fn(() => {
      const i = uint(instanceIndex),
        s = input.element(i.mul(2)),
        dt = input.element(i.mul(2).add(1)).x;
      // 50 km is only a unit conversion: the input file stores stress in Pa.
      const result = model(s.xy.mul(50000), float(50), s.z, vec2(s.w, 0), dt);
      output.element(i.mul(5)).assign(vec4(result.strainIncrement, result.plasticStrain.x));
      output
        .element(i.mul(5).add(1))
        .assign(
          vec4(
            result.plasticIncrement,
            result.dissipationJPerM3,
            result.yieldPa,
            result.plasticStrain.y,
          ),
        );
      const divided = vec2(s.w, 0).toVar(),
        strain = vec4(0).toVar();
      Loop(32, () => {
        const part = model(s.xy.mul(50000), float(50), s.z, divided, dt.div(32));
        strain.xyz.addAssign(part.strainIncrement);
        divided.assign(part.plasticStrain);
      });
      output.element(i.mul(5).add(2)).assign(vec4(strain.xyz, divided.x));
      // Scaling N and thickness together must leave stress and evolution unchanged.
      const scaled = model(s.xy.mul(100000), float(100), s.z, vec2(s.w, 0), dt);
      output.element(i.mul(5).add(3)).assign(vec4(scaled.strainIncrement, scaled.plasticStrain.x));
      output.element(i.mul(5).add(4)).assign(vec4(divided.y, scaled.plasticStrain.y, 0, 0));
    })()
      .compute(settings.length)
      .setName("plateSimMembraneRheologyCheck");
    try {
      renderer.compute(compute as never);
      const first = Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute)));
      renderer.compute(compute as never);
      const repeat =
        JSON.stringify(first) ===
        JSON.stringify(Array.from(new Float32Array(await renderer.getArrayBufferAsync(attribute))));
      const seconds = 365.25 * 24 * 60 * 60 * 1e6;
      const yieldStress = (cohesion: number, friction: number, pressure: number) => {
        const p = (friction * Math.PI) / 180;
        return (
          (6 * (cohesion * Math.cos(p) + pressure * Math.sin(p))) /
          (Math.sqrt(3) * (3 + Math.sin(p)))
        );
      };
      let maximumError = 0,
        maximumSubdivisionError = 0,
        maximumTraceError = 0,
        maximumWorkError = 0,
        maximumScaleError = 0;
      let irreversible = true,
        zeroExact = true;
      const failures = [];
      for (const [i, s] of settings.entries()) {
        const a = s.stress[0],
          b = s.stress[1],
          mean = (a + b) / 3,
          dev = [a - mean, b - mean, -mean];
        const tau = Math.sqrt(dev.reduce((v, x) => v + x * x, 0) / 2);
        const strong = yieldStress(selected.cohesionPa, selected.frictionDegrees, s.pressure);
        const weak = yieldStress(
          selected.weakenedCohesionPa,
          selected.weakenedFrictionDegrees,
          s.pressure,
        );
        const rate = (strain: number) =>
          (Math.max(
            0,
            tau -
              (strong -
                (strong - weak) *
                  Math.max(
                    0,
                    Math.min(
                      1,
                      (strain - selected.weakeningStart) /
                        (selected.weakeningEnd - selected.weakeningStart),
                    ),
                  )),
          ) *
            seconds) /
          (2 * selected.plasticViscosityPaS);
        // Independent fourth-order ODE integration: no logarithm/exponential
        // formula shared with production. Small fixed steps resolve breakpoints.
        let increment = 0;
        const steps = 32768,
          dt = s.duration / steps;
        for (let k = 0; k < steps; k++) {
          const plastic = s.initial + increment;
          const k1 = rate(plastic),
            k2 = rate(plastic + (dt * k1) / 2),
            k3 = rate(plastic + (dt * k2) / 2),
            k4 = rate(plastic + dt * k3);
          increment += (dt * (k1 + 2 * k2 + 2 * k3 + k4)) / 6;
        }
        const plastic = s.initial + increment;
        const total = increment + ((tau * seconds) / (2 * selected.viscosityPaS)) * s.duration;
        const expected = [...dev.map((x) => (tau > 0 ? (total * x) / tau : 0)), plastic];
        const actual = first.slice(i * 20, i * 20 + 4),
          divided = first.slice(i * 20 + 8, i * 20 + 12);
        const scaled = first.slice(i * 20 + 12, i * 20 + 16);
        actual[3] += first[i * 20 + 7];
        divided[3] += first[i * 20 + 16];
        scaled[3] += first[i * 20 + 17];
        const scale = Math.max(1, ...expected.map(Math.abs));
        const error = Math.max(...actual.map((v, k) => Math.abs(v - expected[k]))) / scale;
        const subdivision = Math.max(...actual.map((v, k) => Math.abs(v - divided[k]))) / scale;
        const trace = Math.abs(actual[0] + actual[1] + actual[2]) / scale;
        const work = 2 * tau * total;
        const workError = Math.abs(first[i * 20 + 5] - work) / Math.max(1, Math.abs(work));
        maximumError = Math.max(maximumError, error);
        maximumSubdivisionError = Math.max(maximumSubdivisionError, subdivision);
        maximumTraceError = Math.max(maximumTraceError, trace);
        maximumWorkError = Math.max(maximumWorkError, workError);
        maximumScaleError = Math.max(
          maximumScaleError,
          ...actual.map((v, k) => Math.abs(v - scaled[k]) / scale),
        );
        irreversible &&= actual[3] >= s.initial && first[i * 20 + 4] >= 0 && first[i * 20 + 5] >= 0;
        if (s.duration === 0)
          zeroExact &&=
            actual[0] === 0 && actual[1] === 0 && actual[2] === 0 && actual[3] === s.initial;
        if (error > 2e-5 || subdivision > 2e-5 || trace > 2e-6 || workError > 2e-4)
          failures.push({
            input: s,
            actual,
            expected,
            divided,
            error,
            subdivision,
            trace,
            workError,
          });
      }
      cases.push({
        weakening,
        count: settings.length,
        maximumError,
        maximumSubdivisionError,
        maximumTraceError,
        maximumWorkError,
        maximumScaleError,
        irreversible,
        zeroExact,
        repeat,
        failures,
        pass:
          failures.length === 0 && maximumScaleError === 0 && irreversible && zeroExact && repeat,
      });
    } finally {
      compute.dispose();
    }
  }
  return { config, cases, pass: cases.every((c) => c.pass) };
}
