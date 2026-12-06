import { expect, test } from "vitest";
import { SEA_LEVEL_CRUST } from "../constants";
import { elevationCpu } from "../crust";
import { createDrainage } from "./drainage";
import { createRivers } from "./rivers";

test.each([5, 6])("a filled inland pond spreads its load below the rim at level %i", (level) => {
  const graph = createDrainage(level);
  const slots = (2 * 2 ** level + 1) ** 2;
  const rest = new Float32Array(slots * 4);
  const crust = new Float32Array(slots * 4);
  const tag = new Float32Array(slots * 4);
  const pond = graph.cells[Math.floor(graph.cells.length / 3)];
  let before = 0;
  for (const slot of graph.cells) {
    rest[slot * 4 + 3] = 1;
    crust[slot * 4] = SEA_LEVEL_CRUST + (slot === pond ? -0.02 : 0.1);
    crust[slot * 4 + 3] = 100;
    before += crust[slot * 4];
  }
  createRivers(level).erode(rest, crust, tag, 1, 0.004);
  let after = 0;
  let highest = -Infinity;
  for (const slot of graph.cells) {
    const k = slot * 4;
    after += crust[k] + rest[k + 2] + tag[k + 3];
    highest = Math.max(
      highest,
      elevationCpu(crust[k], crust[k + 3], rest[k + 2], tag[k + 3]) * 6500,
    );
    expect(rest[k + 2]).toBeGreaterThanOrEqual(0);
  }
  // Routing may fill the pond and spread sediment over its banks, but cannot
  // build a new mountain on a flat continent from its own eroded material.
  expect(highest).toBeLessThan(651);
  expect(Math.abs(after - before) / before).toBeLessThan(1e-7);
});
