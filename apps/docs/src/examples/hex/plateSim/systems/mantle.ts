import { hexCellCount } from "@hello-terrain/hex";
import {
  hexCanonical,
  hexCellsEqual,
  hexCenter,
  hexLocate,
  hexNeighbor,
  hexTriadUV,
  octEncode,
} from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  atomicAdd,
  atomicLoad,
  atomicStore,
  dot,
  exp,
  float,
  floor,
  instanceIndex,
  int,
  ivec2,
  max,
  min,
  storage,
  uint,
  uniform,
} from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import type { Node } from "three/webgpu";
import { PLANET_RADIUS_KM } from "../constants";
import { CAUSE_UNDER_CONTINENT, CAUSE_UNDER_SEA_FLOOR, isContinent } from "../crust";
import type { World } from "../world";

/** The mantle is kept on a grid this coarse: cells about 350 km across. */
const MANTLE_LEVEL = 5;
/** How often the mantle is brought up to date, in million years. */
const EVERY_MYR = 0.5;
/** Heat of mantle that nothing is warming or cooling. */
const NEUTRAL = 0.5;
/** How long the mantle under a place takes to come to the heat its lid gives it, in million years. */
const RESPONSE_MYR = 100;
/** How fast heat spreads sideways as the mantle stirs, in square km per million years. */
const STIRRING = 20000;
/** What a whole cell of each kind of lid adds to the heat the mantle settles at. */
const UNDER_CONTINENT = 0.5;
const UNDER_SLAB = -2;
const UNDER_YOUNG_FLOOR = -0.3;
/** Sea floor younger than this is still venting the heat it came up with, in million years. */
const YOUNG_MYR = 20;
/** What is counted for each mantle cell: surface cells over it, then those that are continent, over a slab, young floor. */
const TALLIES = 4;

/**
 * Mantle: the heat under the plates, fixed in space while they ride over it.
 *
 * The mantle loses its heat through the lid above it, and what the lid is
 * decides how much. A continent is a blanket: mantle under one warms. Young
 * sea floor is thin and vents heat. Where a plate sinks, a cold slab goes
 * down into it. Left alone the mantle stirs, which spreads heat sideways
 * over a thousand km or so in a hundred million years.
 *
 * So one number is kept for each cell of a coarse grid: the heat there,
 * 0.5 where nothing is acting on it. Each update the surface is counted
 * into the mantle cells beneath it (`count`), and the heat moves towards
 * what that lid gives, and towards its neighbours (`warm`).
 *
 * Mantle flows at the surface from hot to cold: it rises under the warm
 * places and sinks under the cold ones. Nothing reads the flow yet. The
 * field is only drawn (`views/palettes.ts`), to see whether it gathers into
 * a few broad upwellings and downwellings that plates could ride.
 */
export function createMantle(world: World) {
  const level = Math.max(Math.min(world.level - 1, MANTLE_LEVEL), 2);
  const n = 2 ** level;
  const width = 2 * n + 1;
  const slotCount = width * width;
  const cellAngle = Math.sqrt((4 * Math.PI) / hexCellCount(level));
  const cellKm = cellAngle * PLANET_RADIUS_KM;
  const slotOf = (cell: Node) => uint(cell.x.add(n)).add(uint(cell.y.add(n)).mul(uint(width)));
  const heats = () =>
    storage(
      new StorageBufferAttribute(new Float32Array(slotCount).fill(NEUTRAL), 1),
      "float",
      slotCount,
    );
  const settled = heats();
  const between = heats();
  const tally = storage(
    new StorageBufferAttribute(new Uint32Array(slotCount * TALLIES), 1),
    "uint",
    slotCount * TALLIES,
  ).toAtomic();
  /** Million years one `warm` pass covers, and 1 on a new planet's first update. */
  const years = uniform(0);
  const fresh = uniform(1);

  // Every surface cell is counted into the mantle cell under it.
  const count = world
    .forEachCell((slot, cell) => {
      const crust = world.crust.read[0].element(slot).toVar();
      const cause = floor(world.tag.read[0].element(slot).x);
      const under = slotOf(hexLocate(hexCenter(cell, int(world.level)), level))
        .mul(uint(TALLIES))
        .toVar();
      atomicAdd(tally.element(under), uint(1));
      If(isContinent(crust), () => {
        atomicAdd(tally.element(under.add(uint(1))), uint(1));
      }).ElseIf(crust.w.lessThan(YOUNG_MYR), () => {
        atomicAdd(tally.element(under.add(uint(3))), uint(1));
      });
      If(cause.equal(CAUSE_UNDER_CONTINENT).or(cause.equal(CAUSE_UNDER_SEA_FLOOR)), () => {
        atomicAdd(tally.element(under.add(uint(2))), uint(1));
      });
    })
    .setName(`plateSimMantleCount${world.level}`);

  const share = (2 / 3) * (STIRRING / (cellKm * cellKm));
  const warming = (from: ReturnType<typeof heats>, to: ReturnType<typeof heats>, last: boolean) =>
    Fn(() => {
      const slot = uint(instanceIndex).toVar();
      const cell = ivec2(int(slot.mod(uint(width))).sub(n), int(slot.div(uint(width))).sub(n));
      If(hexCellsEqual(hexCanonical(cell, int(level)), cell), () => {
        const heat = from.element(slot).toVar();
        const row = slot.mul(uint(TALLIES)).toVar();
        const cells = max(float(atomicLoad(tally.element(row))), 1).toVar();
        const lid = (k: number, effect: number) =>
          float(atomicLoad(tally.element(row.add(uint(k)))))
            .div(cells)
            .mul(effect);
        const wanted = float(NEUTRAL)
          .add(lid(1, UNDER_CONTINENT))
          .add(lid(2, UNDER_SLAB))
          .add(lid(3, UNDER_YOUNG_FLOOR));
        const stirred = float(0).toVar();
        for (let k = 0; k < 6; k++) {
          const neighbour = hexNeighbor(cell, int(level), int(k)).toVar();
          If(neighbour.z.equal(1), () => {
            stirred.addAssign(from.element(slotOf(neighbour)).sub(heat));
          });
        }
        heat.addAssign(
          wanted
            .sub(heat)
            .mul(min(years.div(RESPONSE_MYR), 1))
            .add(stirred.mul(min(years.mul(share), 0.15))),
        );
        If(fresh.greaterThan(0.5), () => {
          heat.assign(NEUTRAL);
        });
        to.element(slot).assign(heat);
        if (last)
          for (let k = 0; k < TALLIES; k++) atomicStore(tally.element(row.add(uint(k))), uint(0));
      });
    })()
      .compute(slotCount)
      .setName(`plateSimMantleWarm${last ? "Back" : "There"}${world.level}`);
  // Two halves, so the heat ends up back where the map reads it.
  const there = warming(settled, between, false);
  const back = warming(between, settled, true);
  const state = { waited: 0 };

  return {
    /** Let `span` million years pass; the mantle is brought up to date every so often. */
    advance(renderer: WebGPURenderer, span: number) {
      state.waited += span;
      if (state.waited < EVERY_MYR) return;
      years.value = state.waited / 2;
      state.waited = 0;
      renderer.compute(count as never);
      renderer.compute(there as never);
      renderer.compute(back as never);
      fresh.value = 0;
    },
    /** A new planet: the mantle starts even. */
    reset() {
      fresh.value = 1;
      state.waited = EVERY_MYR;
    },
    /** The heat under a direction, blended between the mantle cells around it. For drawing. */
    heatAt(direction: Node): Node {
      const read = settled.toReadOnly();
      const around = hexTriadUV(octEncode(direction), level);
      const total = float(1e-9).toVar();
      const heat = float(0).toVar();
      for (const cell of [around.a, around.b, around.c]) {
        const off = float(1).sub(dot(hexCenter(cell, int(level)), direction));
        // 1 - cos is half the angle squared: weights fall off over one cell.
        const weight = exp(off.mul(-4 / (cellAngle * cellAngle))).toVar();
        total.addAssign(weight);
        heat.addAssign(read.element(slotOf(cell)).mul(weight));
      }
      return heat.div(total);
    },
    dispose() {
      for (const pass of [count, there, back]) pass.dispose();
    },
  };
}

export type Mantle = ReturnType<typeof createMantle>;
