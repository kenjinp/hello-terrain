import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

function read(path) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

it("ships client entry points and public three types", () => {
  const pkg = JSON.parse(read("../package.json"));
  const entry = pkg.exports["."];
  for (const path of [entry.import, entry.require]) {
    expect(read("../" + path).split("\n")[0]).toBe('"use client";');
  }
  expect(read("../" + entry.types)).not.toContain("three/src/");
  expect(pkg.peerDependencies).not.toHaveProperty("react-dom");
  expect(pkg.peerDependencies.three).toBe(">=0.183 <0.200");
});
