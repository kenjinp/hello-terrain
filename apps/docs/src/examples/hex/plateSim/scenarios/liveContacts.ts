import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import type { WebGPURenderer } from "three/webgpu";
import { COUNTER_CONTACTS, CRUST_KM_PER_HEIGHT, PLATE_SIM_MAX_PLATES } from "../constants";
import { packDirectionCpu } from "../crust";
import { materialWordCpu } from "../material";
import { uploadPlates } from "../plates/motion";
import { createStepRuntime } from "../systems/stepRuntime";
import { createMoveCrust } from "../systems/moveCrust";
import { createWorld } from "../world";
import { hemisphereContactGeometry } from "./contactGeometry";

/** Live builders on stationary and converging hemispheres, with an independent
 * polygon integral for the stationary contact (including every folded seam). */
export async function checkLiveContacts(
  renderer: WebGPURenderer,
  level = 8,
  time?: (run: () => void) => Promise<unknown>,
) {
  const cases = [];
  const reference = hemisphereContactGeometry(level);
  for (const stationary of [true, false])
    for (const tracked of [false, true]) {
      const world = createWorld(
        level,
        { erosion: 0, sediment: 0, collapse: 0, creep: 0 },
        tracked,
        true,
      );
      const duration = 0.75,
        canonical = [0, 0],
        center = [0, 0, 0];
      for (let slot = 0; slot < world.slotCount; slot++) {
        const i = (slot % world.width) - world.n,
          j = Math.floor(slot / world.width) - world.n;
        hexCanonical(i, j, level, canonical);
        if (i !== canonical[0] || j !== canonical[1]) continue;
        hexCenter(i, j, level, center);
        const owner = center[0] >= 0 ? 1 : 2,
          c = Math.fround(40 / CRUST_KM_PER_HEIGHT);
        world.rest.data.set(
          [...packDirectionCpu(...(center as [number, number, number])), 0, owner],
          slot * 4,
        );
        world.crust.data.set([c, 0, materialWordCpu(owner, 0), 80], slot * 4);
        if (world.provenance) world.provenance.data[slot * 4] = c / 2;
      }
      uploadPlates(
        world,
        [1, -1].map((sign) => ({
          active: true,
          rotation: [0, 0, 0, 1] as [number, number, number, number],
          spin: [0, 0, stationary ? 0 : 0.01 * sign] as [number, number, number],
          flow: [0, 0, stationary ? 0 : 0.01 * sign] as [number, number, number],
          flowTarget: [0, 0, stationary ? 0 : 0.01 * sign] as [number, number, number],
          load: [0, 0, 0] as [number, number, number],
          strain: 0,
          anchor: [sign, 0, 0] as [number, number, number],
        })),
        "all",
      );
      world.clock.data[8] = 1;
      for (const key of ["erosionRate", "hotspotRate", "arcRate", "mountainRate"] as const)
        world.uniforms[key].value = 0;
      const runtime = createStepRuntime(world);
      const batches = Math.ceil(duration / (world.maxStepYears / 2)) + 8;
      const execute = () => {
        world.plates.attribute.clearUpdateRanges();
        world.plates.attribute.needsUpdate = true;
        for (const pair of [world.rest, world.crust, world.tag])
          pair.attributes[0].needsUpdate = true;
        world.counters.data.fill(0);
        world.counters.attribute.needsUpdate = true;
        runtime.resetAuxiliaryState(renderer);
        runtime.request(renderer, duration);
        runtime.tick(renderer, batches);
      };
      const read = async () => ({
        field: Array.from(
          new Float32Array(await renderer.getArrayBufferAsync(runtime.contacts.attribute)),
        ),
        census: Array.from(
          new Float32Array(await renderer.getArrayBufferAsync(runtime.census.attribute)),
        ),
        source: Array.from(
          new Float32Array(await renderer.getArrayBufferAsync(world.plates.attribute)),
        ),
        raw: Array.from(
          new Uint32Array(await renderer.getArrayBufferAsync(world.counters.attribute)),
        ),
      });
      try {
        execute();
        const first = await read();
        const timing = time ? await time(execute) : (execute(), undefined);
        const result = await read();
        const clock = result.source.slice(world.clock.offset, world.clock.offset + 16);
        const tensor = result.field.slice(0, 6);
        const trace = tensor[0] + tensor[3] + tensor[5];
        // Tensor moments integrate physical time. The independent reference
        // integrates the actual spherical shared edges, not overlap counts.
        const contactLength = trace / duration;
        const geometryError = Math.max(
          ...tensor.map(
            (value, i) => Math.abs(value / duration - reference.tensor[i]) / reference.lengthKm,
          ),
        );
        const pairs = (PLATE_SIM_MAX_PLATES * (PLATE_SIM_MAX_PLATES - 1)) / 2;
        const contactDuration = result.field[pairs * 8];
        const unusedZero = result.field.slice(8, pairs * 8).every((x) => x === 0);
        const cleared = result.raw.slice(COUNTER_CONTACTS).every((x) => x === 0);
        const repeat = JSON.stringify(first) === JSON.stringify(result);
        let minimumQuadratic = Infinity;
        for (let i = 0; i < 32; i++) {
          const x = Math.sin(i),
            y = Math.cos(i * 1.7),
            z = Math.sin(i * 0.7);
          minimumQuadratic = Math.min(
            minimumQuadratic,
            tensor[0] * x * x +
              2 * tensor[1] * x * y +
              2 * tensor[2] * x * z +
              tensor[3] * y * y +
              2 * tensor[4] * y * z +
              tensor[5] * z * z,
          );
        }
        const moveTimings: unknown[] = [];
        const moveRepetitions = 64;
        if (time && !tracked && !stationary) {
          // Repeated frozen movement input isolates the additional collision
          // atomics; it is not an advancing or interactive performance claim.
          const move = createMoveCrust(world);
          try {
            renderer.compute(move as never);
            await renderer.getArrayBufferAsync(world.counters.attribute);
            for (let repetition = 0; repetition < 3; repetition++)
              moveTimings.push(
                await time(() => {
                  for (let i = 0; i < moveRepetitions; i++) renderer.compute(move as never);
                }),
              );
          } finally {
            move.dispose();
          }
        }
        cases.push({
          tracked,
          stationary,
          batches,
          timing,
          clock,
          tensor,
          contactLength,
          geometryError: stationary ? geometryError : null,
          contactDuration,
          unusedZero,
          cleared,
          repeat,
          minimumQuadratic,
          moveRepetitions,
          moveTimings,
          pass:
            clock[0] + clock[1] === duration &&
            clock[7] === 0 &&
            contactLength > 0 &&
            (!stationary || geometryError < 0.002) &&
            Math.abs(contactDuration - duration) < 2e-7 &&
            unusedZero &&
            cleared &&
            repeat &&
            minimumQuadratic >= -1e-6 * trace,
        });
      } finally {
        runtime.dispose();
      }
    }
  const provenanceAgreement =
    JSON.stringify(cases[0].tensor) === JSON.stringify(cases[1].tensor) &&
    JSON.stringify(cases[2].tensor) === JSON.stringify(cases[3].tensor);
  return {
    level,
    reference,
    cases,
    provenanceAgreement,
    pass: provenanceAgreement && cases.every((x) => x.pass),
  };
}
