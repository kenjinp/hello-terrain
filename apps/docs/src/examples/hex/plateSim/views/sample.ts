import { hexLocateUV, octEncode } from "@hello-terrain/hex/tsl";
import { If, float, int, select, uint, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { isLand, squeezeOf } from "../crust";
import type { World } from "../world";

/** What the simulation holds at one point on the sphere, ready for colouring. */
export type Sample = {
  direction: Node;
  /** Elevation, heat and age: blended between nearby cells when jitter is on. */
  elevation: Node;
  heat: Node;
  age: Node;
  /** The cell the point belongs to. Never blended. */
  slot: Node;
  plate: Node;
  land: Node;
  /** That cell's packed kind + squeeze, and its squeeze alone. */
  packedKind: Node;
  squeeze: Node;
  /** The two nearest jittered cells: used to find plate boundaries. */
  nearest: { slot: Node; weight: Node; site: Node };
  second: { slot: Node; weight: Node; site: Node };
};

/**
 * Look the simulation up at a direction.
 *
 * With jitter on, cells are drawn around centres nudged by their hash and
 * the smooth quantities are blended between them, so the hex lattice does
 * not show (see `hexJitter.ts`). With it off, the true cell is used as is.
 */
export function sampleWorld(world: World, direction: Node): Sample {
  const { jitter } = world.uniforms;
  const crustRead = world.crust.read[0];
  const nearest = { slot: uint(0).toVar(), weight: float(-1).toVar(), site: vec3(0).toVar() };
  const second = { slot: uint(0).toVar(), weight: float(-1).toVar(), site: vec3(0).toVar() };
  const total = float(1e-20).toVar();
  const blended = vec4(0).toVar();
  for (const candidate of world.jitterNodes.jitteredCells(direction)) {
    If(candidate.weight.greaterThan(nearest.weight), () => {
      second.weight.assign(nearest.weight);
      second.slot.assign(nearest.slot);
      second.site.assign(nearest.site);
      nearest.weight.assign(candidate.weight);
      nearest.slot.assign(candidate.slot);
      nearest.site.assign(candidate.site);
    }).ElseIf(candidate.weight.greaterThan(second.weight), () => {
      second.weight.assign(candidate.weight);
      second.slot.assign(candidate.slot);
      second.site.assign(candidate.site);
    });
    total.addAssign(candidate.weight);
    blended.addAssign(crustRead.element(candidate.slot).mul(candidate.weight));
  }
  blended.divAssign(total);

  const trueSlot = world.slotOfCell(hexLocateUV(octEncode(direction), int(world.level))).toVar();
  const slot = select(jitter.greaterThan(0.5), nearest.slot, trueSlot).toVar();
  const crust = select(jitter.greaterThan(0.5), blended, crustRead.element(slot)).toVar();
  const packedKind = crustRead.element(slot).y;
  return {
    direction,
    elevation: crust.x,
    heat: crust.z,
    age: crust.w,
    slot,
    plate: world.rest.read[0].element(slot).w.toVar(),
    land: isLand(packedKind),
    packedKind,
    squeeze: squeezeOf(packedKind),
    nearest,
    second,
  };
}
