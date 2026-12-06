import { hexCanonical, hexCenter, hexNeighbor } from "@hello-terrain/hex/tsl";
import { Fn, int } from "three/tsl";
import type { Node } from "three/webgpu";

/** Per-world pure shader functions. Emit folded-grid geometry once in each
 * shader instead of duplicating it at every unrolled neighbour call site.
 * The library's algorithms and arithmetic are unchanged; there is no cache of
 * evolving data, new GPU buffer, or shared mutable instance state. */
export function createPlateGeometry(level: number) {
  const canonical = Fn(([cell]: [Node]) => hexCanonical(cell, int(level))).setLayout({
    name: `plateSimCanonical${level}`,
    type: "ivec2",
    inputs: [{ name: "cell", type: "ivec2" }],
  });
  const center = Fn(([cell]: [Node]) => hexCenter(cell, int(level))).setLayout({
    name: `plateSimCenter${level}`,
    type: "vec3",
    inputs: [{ name: "cell", type: "ivec2" }],
  });
  const neighbor = Fn(([cell, direction]: [Node, Node]) =>
    hexNeighbor(cell, int(level), direction),
  ).setLayout({
    name: `plateSimNeighbor${level}`,
    type: "ivec3",
    inputs: [
      { name: "cell", type: "ivec2" },
      { name: "direction", type: "int" },
    ],
  });
  return { canonical, center, neighbor };
}
