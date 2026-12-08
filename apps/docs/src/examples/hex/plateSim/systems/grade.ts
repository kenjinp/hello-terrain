import { If, float, min, storage, uniform, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { LAND_METRES, RIVER_GRADE } from "../constants";
import { elevationOf } from "../crust";
import type { World } from "../world";

/** The grade of land no river has been traced to yet: too high for anything to stand above. */
const UNREACHED = 8;

/**
 * Grade: how low rivers can cut the land at each place.
 *
 * A river cannot cut below the sea it runs to, and it needs a slope to run
 * down. So the lowest a place can be worn is the sea's level at the coast
 * and a little more for every km inland (`RIVER_GRADE`): the long, gentle
 * profile of a river that has finished cutting. Land above that level
 * erodes; land at it is a plain and stays (`behaviours/surroundings.ts`).
 *
 * It is worked out a cell at a time: sea is 0, and land is one cell's rise
 * above the lowest of its neighbours. Each step carries that one cell
 * further inland, which is far faster than coasts move. The result is kept
 * beside the faults (`world.fault`, second number), where the ageing pass
 * can read it without another buffer.
 */
export function createGrade(world: World) {
  const levels = () =>
    storage(
      new StorageBufferAttribute(new Float32Array(world.slotCount), 1),
      "float",
      world.slotCount,
    );
  const first = levels();
  const second = levels();
  const rise = (RIVER_GRADE * world.cellKm) / LAND_METRES;
  /** 1 on the first step of a new planet, when nothing has been traced yet. */
  const fresh = uniform(1);

  const tracing = (from: ReturnType<typeof levels>, to: ReturnType<typeof levels>) =>
    world.forEachCell((slot, cell) => {
      const height = elevationOf(
        world.rest.read[0].element(slot),
        world.crust.read[0].element(slot),
        world.tag.read[0].element(slot),
        world.fault.node.element(slot).z,
      );
      const lowest = float(UNREACHED).toVar();
      world.forEachNeighbour(cell, (neighbour) => {
        lowest.assign(min(lowest, from.element(neighbour)));
      });
      const grade = float(0).toVar();
      If(height.greaterThan(0), () => {
        grade.assign(min(lowest.add(rise), UNREACHED));
        If(fresh.greaterThan(0.5), () => {
          grade.assign(UNREACHED);
        });
      });
      to.element(slot).assign(grade);
      const kept = world.fault.node.element(slot);
      kept.assign(vec4(kept.x, grade, kept.zw));
    });
  const there = tracing(first, second).setName(`plateSimGradeThere${world.level}`);
  const back = tracing(second, first).setName(`plateSimGradeBack${world.level}`);
  const state = { runs: 0 };
  return {
    run(renderer: WebGPURenderer) {
      renderer.compute((state.runs % 2 === 0 ? there : back) as never);
      state.runs++;
      fresh.value = 0;
    },
    /** A new planet: forget every river. */
    reset() {
      fresh.value = 1;
    },
    dispose() {
      there.dispose();
      back.dispose();
    },
  };
}

export type Grade = ReturnType<typeof createGrade>;
