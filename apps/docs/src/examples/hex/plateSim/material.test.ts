import assert from "node:assert/strict";
import { test } from "vitest";
import { PLATE_SIM_MAX_PLATES } from "./constants";
import { materialHeatCpu, materialPlateCpu, materialWordCpu } from "./material";

test("Float32 storage preserves every continental origin and decodes heat independently", () => {
  for (let plate = 0; plate <= PLATE_SIM_MAX_PLATES; plate++) {
    for (const heat of [0, 0.0001, 0.25, 0.59999, 0.60001, 0.99999, 1]) {
      const stored = Math.fround(materialWordCpu(plate, heat));
      assert.equal(materialPlateCpu(stored), plate);
      assert.ok(Math.abs(materialHeatCpu(stored) - heat) < 1e-5);
      assert.equal(materialHeatCpu(stored) > 0.6, heat > 0.6);
    }
  }
});
