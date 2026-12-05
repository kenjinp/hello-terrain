import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import { PLATE_SIM_MAX_HOTSPOTS, PLATE_SIM_MAX_PLATES, SEA_LEVEL_CRUST } from "./constants";
import { packDirectionCpu } from "./crust";
import { newFlow, uploadPlates } from "./plates/motion";
import { createNoise, mulberry32, randomDirection } from "./random";
import type { Clock, Dice, Plate, PlateSimOptions, PlateSimParams } from "./types";
import type { World } from "./world";

/**
 * Lay out a new planet: plates, continents and hotspots.
 *
 * - Plates: each cell joins the plate whose anchor is nearest, measured from
 *   a noise-bent position so that borders wander.
 * - Continents: the highest part of a noise field, however much is asked
 *   for. The field only decides where they are: they start as crust of
 *   even thickness, low and nearly flat, so every range seen later is one
 *   the plates built.
 * - Sea floor starts with no continental crust, 80 to 160 million years old.
 * - Hotspots: all twelve are placed; `params.hotspots` says how many are lit.
 */
export function layOutPlanet(
  world: World,
  options: PlateSimOptions,
  params: PlateSimParams,
  plates: Plate[],
  clock: Clock,
  dice: Dice,
) {
  const { level, n, width, slotCount } = world;
  dice.next = mulberry32(options.seed * 7919 + 101);
  const noise = createNoise(options.seed * 31 + 7);

  const count = Math.max(2, Math.min(PLATE_SIM_MAX_PLATES - 8, Math.floor(options.plates)));
  plates.length = 0;
  for (let p = 0; p < count; p++) {
    plates.push({
      active: true,
      rotation: [0, 0, 0, 1],
      anchor: randomDirection(dice),
      ...newFlow(dice),
    });
  }

  // The grid's square of slots holds a few duplicates of edge cells; only
  // the real ones are filled in.
  const center = [0, 0, 0];
  const cell = [0, 0];
  const forEachCell = (visit: (slot: number) => void) => {
    for (let slot = 0; slot < slotCount; slot++) {
      const i = (slot % width) - n;
      const j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, cell);
      if (cell[0] !== i || cell[1] !== j) continue;
      hexCenter(i, j, level, center);
      visit(slot);
    }
  };

  // Where the shore falls: the height that leaves the asked-for share above it.
  const heights = new Float32Array(slotCount);
  const sample: number[] = [];
  forEachCell((slot) => {
    const height = noise(center[0], center[1], center[2], 1.1, 5);
    heights[slot] = height;
    if (slot % 7 === 0) sample.push(height);
  });
  sample.sort((a, b) => a - b);
  const shore = sample[Math.floor(sample.length * (1 - Math.max(0, Math.min(1, options.land))))];

  world.rest.data.fill(0);
  world.crust.data.fill(0);
  forEachCell((slot) => {
    const bx = center[0] + noise(center[0] + 31, center[1], center[2], 2.5, 3) * 0.35;
    const by = center[1] + noise(center[0], center[1] + 31, center[2], 2.5, 3) * 0.35;
    const bz = center[2] + noise(center[0], center[1], center[2] + 31, 2.5, 3) * 0.35;
    let best = 0;
    let bestDot = -Infinity;
    for (let p = 0; p < count; p++) {
      const a = plates[p].anchor;
      const d = a[0] * bx + a[1] * by + a[2] * bz;
      if (d > bestDot) {
        bestDot = d;
        best = p;
      }
    }
    const land = heights[slot] > shore;
    const detail = noise(center[0], center[1], center[2], 6, 3);
    // (rest position, sediment, plate) and (continental crust, squeeze, heat, age).
    world.rest.data.set(
      [...packDirectionCpu(center[0], center[1], center[2]), 0, best + 1],
      slot * 4,
    );
    world.crust.data.set(
      land
        ? [SEA_LEVEL_CRUST + 0.12 + detail * 0.02, 0, 0, 500]
        : [0, 0, 0, 80 + (detail + 0.5) * 80],
      slot * 4,
    );
  });

  for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
    world.hotspots.data.set([...randomDirection(dice), h < params.hotspots ? 2 : 0], h * 4);
  }

  world.counters.data.fill(0);
  world.tag.data.fill(0);
  clock.lastCounters.fill(0);
  clock.time = 0;
  clock.steps = 0;
  clock.stepsAtLastRead = 0;
  clock.lastBalance = 0;
  clock.owed = 0;
  clock.repaying = 0;
  world.uniforms.repay.value = 0;
  clock.landShare = options.land;
  clock.nextSplit = 60 + dice.next() * 80;
  clock.nextTurn = 30 + dice.next() * 40;

  world.rest.attributes[0].needsUpdate = true;
  world.crust.attributes[0].needsUpdate = true;
  world.tag.attributes[0].needsUpdate = true;
  world.hotspots.attribute.needsUpdate = true;
  world.counters.attribute.needsUpdate = true;
  uploadPlates(world, plates);
}
