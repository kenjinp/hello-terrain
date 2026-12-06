import { Fn, uint, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  membraneFaceFlux,
  membraneVelocity,
  type MembraneRate,
} from "../behaviours/membraneMotion";
import type { MaterialMotion } from "../behaviours/transport";
import { PLATE_SIM_MAX_PLATES } from "../constants";
import type { World } from "../world";
import { createMembranePose } from "./membranePose";

/** Internal bridge to the existing conservative material mover. The world
 * must explicitly allocate its optional motion rows. The first two rows hold
 * the five deformation amplitudes in sphericalMembraneBasis order; pose
 * publication fills the last three with material-coordinate increments.
 *
 * This does not connect the legacy live force/scheduler to membrane mechanics.
 * A caller must publish consistent eight-mode motion, bound its GPU interval,
 * run pose before move, and gate movement on !pose.failed. The adapter replaces
 * legacy shortening/rift-lag velocity; it never adds them to membrane motion. */
export function createMembraneMaterial(world: World) {
  const field = world.membraneMotion;
  if (!field)
    throw new Error("World must allocate membrane motion before composing material transport");
  // Emit paired face arithmetic once, rather than expanding it for both
  // directions of every unrolled neighbor. All arguments are values; no
  // additional storage, shared state or ordering dependency is introduced.
  const faceFlux = Fn(([before, after, spin, e0, e1, e2]: Node[]) =>
    membraneFaceFlux(before, after, spin, [e0, e1, e2]),
  ).setLayout({
    name: "plateSimMembraneFaceFlux",
    type: "vec2",
    inputs: ["before", "after", "spin", "e0", "e1", "e2"].map((name) => ({ name, type: "vec3" })),
  });
  const rate = (plate: Node): MembraneRate => {
    const first = field.element(plate, 0).toVar(),
      last = field.element(plate, 1).x.toVar(),
      a = 1 / Math.sqrt(2),
      b = 1 / Math.sqrt(6);
    return [
      vec3(first.x.mul(a).add(first.y.mul(b)), first.z.mul(a), first.w.mul(a)),
      vec3(first.z.mul(a), first.x.mul(-a).add(first.y.mul(b)), last.mul(a)),
      vec3(first.w.mul(a), last.mul(a), first.y.mul(-2 * b)),
    ];
  };
  const pose = createMembranePose({
    count: PLATE_SIM_MAX_PLATES,
    years: world.years,
    rotation: (p) => world.plates.element(p.mul(3)),
    spin: (p) => world.plates.element(p.mul(3).add(1)).xyz,
    active: (p) => world.plates.element(p.mul(3).add(1)).w.greaterThan(0),
    rate,
    write(p, rotation, increment) {
      world.plates.element(p.mul(3)).assign(rotation);
      for (let k = 0; k < 3; k++) field.element(p, k + 2).assign(vec4(increment[k], 0));
    },
  });
  const motion: MaterialMotion = {
    restIncrement(plate, position) {
      const p = uint(plate.sub(1));
      return vec3(
        field.element(p, 2).xyz.dot(position),
        field.element(p, 3).xyz.dot(position),
        field.element(p, 4).xyz.dot(position),
      );
    },
    velocity: (plate, position) =>
      membraneVelocity(position, world.plateSpin(plate), rate(uint(plate.sub(1)))),
    outwardFaceFlux(plate, before, after) {
      const e = rate(uint(plate.sub(1)));
      return faceFlux(before, after, world.plateSpin(plate), ...e);
    },
  };
  return { pose, motion, rate, bytes: field.bytes + pose.bytes, dispose: () => pose.dispose() };
}
