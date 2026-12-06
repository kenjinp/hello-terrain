import { expect, test } from "vitest";
import { createSedimentSpill } from "./sedimentSpill";

test("a dry outlet fills to the rim and sends the remaining rock to the sea", () => {
  const height = new Float64Array([0, 2, -2]);
  const neighbours = new Int32Array(18).fill(-1);
  neighbours[0] = 1;
  neighbours[6] = 0;
  neighbours[7] = 2;
  neighbours[12] = 1;
  let deposited = 0;
  const result = createSedimentSpill(3, 3, neighbours).fill(0, 5, height, (slot, amount) => {
    height[slot] += amount;
    deposited += amount;
  });
  expect([...height]).toEqual([2, 2, -2]);
  expect(result).toEqual({ receiver: 2, excess: 3 });
  expect(deposited + result.excess).toBe(5);
});
