import assert from "node:assert/strict";
import { test } from "vitest";
import { accretedStrip, lengthOf, runs, type Sample } from "./geometry";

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

test("accretion measures the welded strip before the advected original edge", () => {
  const section = [
    { x: -175, crustKm: 0, continent: false },
    { x: -150, crustKm: 5, continent: false },
    { x: -125, crustKm: 20, continent: true },
    { x: -100, crustKm: 25, continent: true },
    { x: -75, crustKm: 30, continent: true },
    { x: -50, crustKm: 35, continent: true },
  ] as Sample[];
  assert.deepEqual(accretedStrip(section, -150, -50, 50), { widthKm: 100, rootKm: 25 });
});

test("an old continental root cannot masquerade as welded islands", () => {
  const section = [
    { x: -100, crustKm: 2 },
    { x: -75, crustKm: 4 },
    { x: -50, crustKm: 35 },
    { x: 0, crustKm: 40 },
  ] as Sample[];
  assert.deepEqual(accretedStrip(section, -100, -50, 25), { widthKm: 50, rootKm: 4 });
  const absent = accretedStrip(section, -50, -50, 25);
  assert.equal(absent.widthKm, 0);
  assert.ok(Number.isNaN(absent.rootKm));
});
