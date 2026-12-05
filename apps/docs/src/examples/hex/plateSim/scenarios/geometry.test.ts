import assert from "node:assert/strict";
import { test } from "vitest";
import { lengthOf, runs, type Sample } from "./geometry";

test("a margin has the same physical width walked shoreward or seaward", () => {
  const section = [0, 25, 50, 75, 100, 125, 150].map((x) => ({
    x,
    north: 0,
    crustKm: x >= 50 && x <= 100 ? 25 : 35,
  })) as Sample[];
  const stretched = (sample: Sample) => sample.crustKm < 30;
  assert.equal(lengthOf(runs(section, stretched), 25), 75);
  assert.equal(lengthOf(runs([...section].reverse(), stretched), 25), 75);
});

test("disconnected runs and a single sample count only their covered lengths", () => {
  assert.equal(
    lengthOf(
      [
        [125, 75],
        [25, 25],
      ],
      25,
    ),
    100,
  );
  assert.equal(lengthOf([], 25), 0);
});
