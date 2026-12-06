import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import { MANTLE_DENSITY_ANOMALY_KG_M3, PLANET_RADIUS_KM } from "../constants";
import { packDirectionCpu } from "../crust";
import { uploadPlates } from "../plates/motion";
import { createStepRuntime } from "../systems/stepRuntime";
import type { Plate } from "../types";
import { createWorld } from "../world";

/** Actual movement/aging/mantle/force composition. Observations are test assertions;
 * no readback chooses work, convergence, the next dt or the published motion. */
export async function checkLiveMantle(renderer: WebGPURenderer, level = 8) {
  const cases = [];
  for (const mode of ["active", "mantle-disabled", "forces-disabled"] as const) {
    const world = createWorld(
      level,
      { erosion: 0, sediment: 0, collapse: 0, creep: 0 },
      false,
      true,
    );
    const canonical = [0, 0],
      center = [0, 0, 0];
    const cells: { slot: number; center: number[] }[] = [];
    for (let slot = 0; slot < world.slotCount; slot++) {
      const i = (slot % world.width) - world.n,
        j = Math.floor(slot / world.width) - world.n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      hexCenter(i, j, level, center);
      const owner = (center[0] >= 0 ? 0 : 1) + (center[1] >= 0 ? 0 : 2);
      world.rest.data.set(
        [...packDirectionCpu(...(center as [number, number, number])), 0, owner + 1],
        slot * 4,
      );
      world.crust.data.set([0, 0, 0, 80], slot * 4);
      cells.push({ slot, center: [...center] });
    }
    const plates: Plate[] = Array.from({ length: 4 }, () => ({
      active: true,
      rotation: [0, 0, 0, 1],
      spin: [0, 0, 0],
      load: [0, 0, 0],
      flow: [0, 0, 0.001],
      flowTarget: [0, 0, 0.001],
      strain: 0,
      anchor: [1, 0, 0],
    }));
    world.uniforms.forcesEnabled.value = mode !== "forces-disabled";
    world.uniforms.mantleEnabled.value = mode !== "mantle-disabled";
    for (const key of [
      "erosionRate",
      "hotspotRate",
      "arcRate",
      "mountainRate",
      "slabPull",
    ] as const)
      world.uniforms[key].value = 0;
    const runtime = createStepRuntime(world);
    const duration = Math.fround(world.maxStepYears / 4);
    const density = MANTLE_DENSITY_ANOMALY_KG_M3;
    const read = async () => {
      const source = new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute));
      const flow = Array.from(
        new Float32Array(await renderer.getArrayBufferAsync(world.plateFlow.attribute)),
      );
      const rest = new Float32Array(await renderer.getArrayBufferAsync(world.rest.attributes[0]));
      // Independent double-precision surface specialization of the shell solution.
      // -P'(1)*g*R²/eta = 3.363177759694178 km/Myr per kg/m³ at eta=1e22 Pa s.
      const totals = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
      const matrices = Array.from({ length: 4 }, () => Array.from({ length: 3 }, () => [0, 0, 0]));
      const q = 2 / world.cellCount,
        longitudinal = 1 - q + (q * q) / 3,
        transverse = (1 - longitudinal) / 2;
      for (const {
        slot,
        center: [x, y, z],
      } of cells) {
        const owner = Math.round(rest[slot * 4 + 3]) - 1;
        if (owner < 0 || owner >= 4) continue;
        const drive = [y * z, -2 * x * z, x * y];
        for (let k = 0; k < 3; k++)
          totals[owner][k] += (drive[k] * 2 * 3.363177759694178 * density) / PLANET_RADIUS_KM;
        totals[owner][3]++;
        const position = [x, y, z];
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++)
            matrices[owner][i][j] +=
              (i === j ? 1 - transverse : 0) -
              (longitudinal - transverse) * position[i] * position[j];
      }
      // Independent dense elimination of the shape-integrated Couette balance.
      // Equivalent scalar flow remains an input torque convention, not the
      // plate's angular speed when the basal resistance is anisotropic.
      const expectedMotion = matrices.map((matrix, p) => {
        const rows = matrix.map((row, k) => [...row, totals[p][k]]);
        for (let k = 0; k < 3; k++) {
          let pivot = k;
          for (let i = k + 1; i < 3; i++)
            if (Math.abs(rows[i][k]) > Math.abs(rows[pivot][k])) pivot = i;
          [rows[k], rows[pivot]] = [rows[pivot], rows[k]];
          for (let i = k + 1; i < 3; i++) {
            const factor = rows[i][k] / rows[k][k];
            for (let j = k + 1; j < 4; j++) rows[i][j] -= factor * rows[k][j];
          }
        }
        const result = [0, 0, 0];
        for (let i = 2; i >= 0; i--) {
          let rhs = rows[i][3];
          for (let j = i + 1; j < 3; j++) rhs -= rows[i][j] * result[j];
          result[i] = rhs / rows[i][i];
        }
        return result;
      });
      return {
        clock: Array.from(source.slice(world.clock.offset, world.clock.offset + 16)),
        motion: Array.from(source.slice(0, 48)),
        flow,
        expected: totals.map((row) => row.slice(0, 3).map((x) => x / ((row[3] * 2) / 3))),
        expectedMotion,
      };
    };
    const run = () => {
      runtime.request(renderer, duration);
      runtime.tick(renderer, 32);
    };
    try {
      const repetitions = [];
      for (let repetition = 0; repetition < 2; repetition++) {
        world.clock.data.fill(0);
        world.clock.data[8] = 1;
        world.clock.attribute.addUpdateRange(world.clock.offset, 16);
        for (const pair of [world.rest, world.crust, world.tag])
          pair.attributes[0].needsUpdate = true;
        world.counters.data.fill(0);
        world.counters.attribute.needsUpdate = true;
        for (const plate of plates) plate.flow = [0, 0, 0.001];
        uploadPlates(world, plates, "all");
        runtime.resetAuxiliaryState(renderer);
        // Invalid forcing must be harmless when either enable flag is off.
        const amplitude = mode === "active" ? density : 1e9;
        world.uniforms.mantleDensityDiagonal.value.set(-amplitude, 0, amplitude);
        world.uniforms.mantleDensityOffDiagonal.value.set(0, 0, 0);
        run();
        const first = await read();
        const error = Math.max(
          ...first.expected.flatMap((row, p) =>
            row.map((v, k) =>
              Math.abs(
                first.flow[p * 4 + k] - (mode === "active" ? v : k === 2 ? Math.fround(0.001) : 0),
              ),
            ),
          ),
        );
        const motionError = Math.max(
          ...[0, 1, 2, 3].flatMap((p) =>
            [0, 1, 2].map((k) =>
              Math.abs(
                first.motion[p * 12 + 4 + k] -
                  (mode === "forces-disabled"
                    ? 0
                    : mode === "active"
                      ? first.expectedMotion[p][k]
                      : first.flow[p * 4 + k]),
              ),
            ),
          ),
        );
        repetitions.push(first);
        cases.push({
          mode,
          repetition,
          stage: "initial live projection",
          error,
          motionError,
          clock: first.clock,
          flow: first.flow.slice(0, 16),
          pass:
            error < 1e-7 &&
            motionError < 1e-7 &&
            first.clock[0] + first.clock[1] === duration &&
            first.clock[7] === 0 &&
            first.clock[14] === 0,
        });
        if (mode !== "active") continue;
        // Legacy host bookkeeping must not overwrite the derived flow.
        for (const plate of plates) plate.flow = [99, 99, 99];
        uploadPlates(world, plates, undefined, false);
        const uploaded = await read();
        cases.push({
          mode,
          repetition,
          stage: "host input upload preserves GPU flow",
          pass: JSON.stringify(first.flow) === JSON.stringify(uploaded.flow),
        });
        // The next physical step samples changed buoyancy and current ownership.
        world.uniforms.mantleDensityDiagonal.value.set(density, 0, -density);
        run();
        const reversed = await read();
        const reverseError = Math.max(
          ...reversed.expected.flatMap((row, p) =>
            row.map((v, k) => Math.abs(reversed.flow[p * 4 + k] + v)),
          ),
        );
        const reverseMotionError = Math.max(
          ...reversed.expectedMotion.flatMap((row, p) =>
            row.map((v, k) => Math.abs(reversed.motion[p * 12 + 4 + k] + v)),
          ),
        );
        cases.push({
          mode,
          repetition,
          stage: "changed forcing evolves on GPU",
          error: reverseError,
          motionError: reverseMotionError,
          pass:
            reverseError < 1e-7 &&
            reverseMotionError < 1e-7 &&
            reversed.clock[14] === 0 &&
            reversed.clock[10] === 2,
        });
        // Invalid contributions cannot publish partial flow or permit another move.
        world.uniforms.mantleDensityDiagonal.value.set(-1e9, 0, 1e9);
        runtime.request(renderer, duration * 4);
        runtime.tick(renderer, 32);
        const failed = await read();
        runtime.tick(renderer, 32);
        const idle = await read();
        const sameMotion = [0, 1, 2, 3].every((p) =>
          [4, 5, 6, 7, 8, 9, 10, 11].every(
            (k) => failed.motion[p * 12 + k] === reversed.motion[p * 12 + k],
          ),
        );
        cases.push({
          mode,
          repetition,
          stage: "failed projection retains motion and backlog",
          clock: failed.clock,
          pass:
            failed.clock[7] === 5 &&
            failed.clock[14] === 4 &&
            failed.clock[2] + failed.clock[3] > 0 &&
            failed.clock[10] === 3 &&
            sameMotion &&
            JSON.stringify(failed.flow) === JSON.stringify(reversed.flow) &&
            JSON.stringify(failed) === JSON.stringify(idle),
        });
      }
      cases.push({
        mode,
        stage: "reset repeatability",
        pass: JSON.stringify(repetitions[0]) === JSON.stringify(repetitions[1]),
      });
    } finally {
      runtime.dispose();
    }
  }
  return { level, cases, pass: cases.every((c) => c.pass) };
}
