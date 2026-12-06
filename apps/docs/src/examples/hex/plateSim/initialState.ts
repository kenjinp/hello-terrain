import { materialWordCpu } from "./material";
import { hexCanonical, hexCenter } from "@hello-terrain/hex";
import {
  CRUST_KM_PER_HEIGHT,
  LAND_METRES,
  PLATE_SIM_MAX_HOTSPOTS,
  PLATE_SIM_MAX_PLATES,
  SEA_LEVEL_CRUST,
  MANTLE_DENSITY_ANOMALY_KG_M3,
} from "./constants";
import { packDirectionCpu } from "./crust";
import { newFlow, uploadPlates } from "./plates/motion";
import { createNoise, mulberry32, randomDirection } from "./random";
import type { Clock, Dice, Plate, PlateSimOptions, PlateSimParams, ScenarioSetup } from "./types";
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
    // (rest position, sediment, plate) and (continental crust, squeeze, packed origin + heat, age).
    world.rest.data.set(
      [...packDirectionCpu(center[0], center[1], center[2]), 0, best + 1],
      slot * 4,
    );
    world.crust.data.set(
      land
        ? [SEA_LEVEL_CRUST + 0.12 + detail * 0.02, 0, materialWordCpu(best + 1, 0), 500]
        : [0, 0, 0, 80 + (detail + 0.5) * 80],
      slot * 4,
    );
  });

  for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
    world.hotspots.data.set([...randomDirection(dice), h < params.hotspots ? 2 : 0], h * 4);
  }

  world.tag.data.fill(0);
  // Initial buoyancy is independent of the plate partition and continent map.
  // Rotate a trace-free quadrupole with eigenvalues (-delta, 0, +delta).
  const mantleDice = { next: mulberry32(options.seed * 104729 + 59) };
  const light = randomDirection(mantleDice);
  const reference = Math.abs(light[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const across = [
    light[1] * reference[2] - light[2] * reference[1],
    light[2] * reference[0] - light[0] * reference[2],
    light[0] * reference[1] - light[1] * reference[0],
  ];
  const length = Math.hypot(...across);
  for (let k = 0; k < 3; k++) across[k] /= length;
  const along = [
    light[1] * across[2] - light[2] * across[1],
    light[2] * across[0] - light[0] * across[2],
    light[0] * across[1] - light[1] * across[0],
  ];
  const angle = mantleDice.next() * 2 * Math.PI;
  const dense = across.map((x, k) => x * Math.cos(angle) + along[k] * Math.sin(angle));
  const tensor = (i: number, j: number) =>
    MANTLE_DENSITY_ANOMALY_KG_M3 * (dense[i] * dense[j] - light[i] * light[j]);
  world.uniforms.mantleDensityDiagonal.value.set(tensor(0, 0), tensor(1, 1), tensor(2, 2));
  world.uniforms.mantleDensityOffDiagonal.value.set(tensor(0, 1), tensor(0, 2), tensor(1, 2));
  clock.landShare = options.land;
  clock.dynamics = { forces: true, mantle: true, rifting: true };
  startClock(world, plates, clock, dice);
}

/** Everything a new planet starts from zero, however it was laid out. */
function startClock(world: World, plates: Plate[], clock: Clock, dice: Dice) {
  world.uniforms.forcesEnabled.value = clock.dynamics.forces;
  world.uniforms.mantleEnabled.value = clock.dynamics.mantle;
  world.counters.data.fill(0);
  world.clock.data.fill(0);
  world.clock.data[8] = 1;
  world.clock.attribute.addUpdateRange(world.clock.offset, world.clock.data.length);
  clock.lastCounters.fill(0);
  clock.time = 0;
  clock.steps = 0;
  clock.exchangeSteps = 0;
  clock.lastExchangeSubsteps = 0;
  clock.stepsAtLastRead = 0;
  clock.lastBalance = 0;
  clock.owed = 0;
  clock.repaying = 0;
  world.uniforms.repay.value = 0;
  clock.nextSplit = 60 + dice.next() * 80;

  for (const buffer of [world.rest, world.crust, world.tag]) buffer.cpuCurrent = true;
  world.rest.attributes[0].needsUpdate = true;
  world.crust.attributes[0].needsUpdate = true;
  world.tag.attributes[0].needsUpdate = true;
  world.hotspots.attribute.addUpdateRange(PLATE_SIM_MAX_PLATES * 12, world.hotspots.data.length);
  world.hotspots.attribute.needsUpdate = true;
  world.counters.attribute.needsUpdate = true;
  uploadPlates(world, plates, "all");
  if (world.provenance) {
    const trace = world.provenance;
    trace.cpuCurrent = true;
    trace.data.fill(0);
    for (let slot = 0; slot < world.slotCount; slot++)
      trace.data[slot * 4 + 2] = world.tag.data[slot * 4 + 3];
    trace.attribute.addUpdateRange(trace.offset, trace.data.length);
    trace.attribute.needsUpdate = true;
  }
}

/**
 * Lay out a planet by hand, to look at one thing in isolation: the scenario
 * says which plate and what crust is at every cell, how each plate turns,
 * and where the hotspots are. Returns how many hotspots it lit.
 */
export function layOutScenario(
  world: World,
  setup: ScenarioSetup,
  plates: Plate[],
  clock: Clock,
  dice: Dice,
): number {
  const { level, n, width, slotCount } = world;
  world.uniforms.mantleDensityDiagonal.value.set(
    -MANTLE_DENSITY_ANOMALY_KG_M3,
    0,
    MANTLE_DENSITY_ANOMALY_KG_M3,
  );
  world.uniforms.mantleDensityOffDiagonal.value.set(0, 0, 0);
  dice.next = mulberry32(1);
  plates.length = 0;
  for (const { spin } of setup.plates) {
    plates.push({
      active: true,
      rotation: [0, 0, 0, 1],
      anchor: [0, 0, 1],
      spin: [...spin],
      load: [0, 0, 0],
      // With forces on, a plate is driven towards the spin it was given.
      flow: [...spin],
      flowTarget: [...spin],
      strain: 0,
    });
  }
  world.rest.data.fill(0);
  world.crust.data.fill(0);
  world.tag.data.fill(0);
  const center: [number, number, number] = [0, 0, 0];
  const cell = [0, 0];
  let land = 0;
  let cells = 0;
  for (let slot = 0; slot < slotCount; slot++) {
    const i = (slot % width) - n;
    const j = Math.floor(slot / width) - n;
    hexCanonical(i, j, level, cell);
    if (cell[0] !== i || cell[1] !== j) continue;
    hexCenter(i, j, level, center);
    const column = setup.paint(center);
    const continental =
      column.crustKm !== undefined
        ? column.crustKm / CRUST_KM_PER_HEIGHT
        : column.height === undefined
          ? 0
          : SEA_LEVEL_CRUST + column.height / LAND_METRES;
    world.rest.data.set(
      [
        ...packDirectionCpu(center[0], center[1], center[2]),
        (column.sediment ?? 0) / LAND_METRES,
        Math.min(Math.max(Math.floor(column.plate), 0), plates.length - 1) + 1,
      ],
      slot * 4,
    );
    world.crust.data.set(
      [
        continental,
        0,
        materialWordCpu(continental > 0 ? world.rest.data[slot * 4 + 3] : 0, 0),
        column.age ?? (continental > 0 ? 500 : 100),
      ],
      slot * 4,
    );
    world.tag.data[slot * 4 + 3] = (column.volcanic ?? 0) / LAND_METRES;
    cells++;
    if (continental > 0) land++;
  }
  const hotspots = setup.hotspots ?? [];
  for (let h = 0; h < PLATE_SIM_MAX_HOTSPOTS; h++) {
    const at = hotspots[h] ?? [0, 0, 1];
    world.hotspots.data.set([at[0], at[1], at[2], h < hotspots.length ? 2 : 0], h * 4);
  }
  clock.landShare = land / Math.max(cells, 1);
  clock.dynamics = { forces: false, mantle: false, rifting: false, ...setup.dynamics };
  startClock(world, plates, clock, dice);
  return Math.min(hotspots.length, PLATE_SIM_MAX_HOTSPOTS);
}
