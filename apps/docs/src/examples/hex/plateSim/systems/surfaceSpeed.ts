import { hexCanonical, hexCellsEqual, hexCenter, hexNeighbor } from "@hello-terrain/hex/tsl";
import {
  Fn,
  If,
  Loop,
  cross,
  float,
  int,
  ivec2,
  max,
  min,
  round,
  select,
  storage,
  uint,
} from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_MAX_PLATES, PLATE_SIM_MAX_RATE } from "../constants";
import type { World } from "../world";
import { createMaximumBound } from "./maximumBound";

/** Conservative rigid surface-speed bound over occupied cells.
 * |w×r| <= |w×center| + |w|*|r-center|, also <= |w|.
 * A canonical dual vertex is a normalized positive sum of local centers. If
 * its neighbors lie in a cap of radius < pi/2, that cap is geodesically convex.
 * The maximum neighbor chord therefore bounds every face vertex. max(reach,
 * neighborChord) additionally covers representative parcel positions. At coarse
 * geometry outside that convex range, the bound falls back to |w|.
 *
 * The GPU first checks active angular speeds. At or below the reference rate,
 * their global bound already allows the existing step; no cell scan is needed.
 * Faster plates use occupied geometry, computed once on GPU, and ownership/spin
 * reduced before each physical step. No observation/readback chooses work. */
export function createSurfaceSpeed(world: World) {
  const attribute = new StorageBufferAttribute(new Float32Array([0, -1, 0, 0]), 4),
    control = storage(attribute, "vec4", 1),
    state = control.element(0);
  const sequence = world.clock.readElement(uint(2)).z;
  const pending = world.clock
    .readElement(uint(1))
    .w.equal(0)
    .and(world.clock.readElement(uint(0)).z.greaterThan(0))
    .and(sequence.notEqual(state.y));
  const prepare = Fn(() => {
    If(pending, () => {
      state.zw.assign(0);
      Loop(PLATE_SIM_MAX_PLATES, ({ i }) => {
        const motion = world.plates.element(uint(i).mul(3).add(1)).toVar();
        If(motion.w.greaterThan(0), () => {
          If(motion.xyz.equal(motion.xyz).all().and(motion.xyz.abs().lessThan(1e30).all()), () => {
            state.z.assign(max(state.z, motion.xyz.length()));
          }).Else(() => {
            state.w.assign(1);
          });
        });
      });
    });
  })()
    .compute(1)
    .setName("plateSimSurfaceSpeedPrepare");
  const spatial = state.z.greaterThan(PLATE_SIM_MAX_RATE).and(state.w.equal(0));
  const cell = (slot: ReturnType<typeof uint>) =>
    ivec2(int(slot.mod(world.width)).sub(world.n), int(slot.div(world.width)).sub(world.n));
  const geometry = createMaximumBound(
    world.slotCount,
    pending.and(spatial).and(state.x.equal(0)),
    (slot) => {
      const at = cell(slot),
        distance = float(0).toVar();
      If(hexCellsEqual(hexCanonical(at, int(world.level)), at), () => {
        const center = hexCenter(at, int(world.level)).toVar();
        for (let k = 0; k < 6; k++) {
          const neighbor = hexNeighbor(at, int(world.level), int(k)).toVar();
          If(neighbor.z.equal(1), () =>
            distance.assign(
              max(distance, hexCenter(neighbor.xy, int(world.level)).sub(center).length()),
            ),
          );
        }
      });
      return distance;
    },
    "plateSimSurfaceGeometry",
  );
  const geometryReady = Fn(() => {
    If(pending.and(spatial).and(state.x.equal(0)).and(geometry.failed.not()), () =>
      state.x.assign(1),
    );
  })()
    .compute(1)
    .setName("plateSimSurfaceGeometryReady");
  const enabled = pending.and(spatial).and(state.x.equal(1));
  const radius = select(
    geometry.maximum.lessThan(Math.SQRT2),
    max(geometry.maximum, world.reach),
    float(2),
  );
  const speed = createMaximumBound(
    world.slotCount,
    enabled,
    (slot) => {
      const owner = world.rest.read[0].element(slot).w.toVar(),
        result = float(0).toVar();
      If(
        owner
          .notEqual(owner)
          .or(owner.lessThan(0))
          .or(owner.greaterThan(PLATE_SIM_MAX_PLATES))
          .or(owner.notEqual(round(owner))),
        () => {
          result.assign(-1);
        },
      ).ElseIf(owner.greaterThan(0), () => {
        const spin = world.plateSpin(owner).toVar(),
          center = hexCenter(cell(slot), int(world.level)).toVar(),
          omega = spin.length().toVar();
        // NaNs must reach the reduction's failure test; min/max are permitted
        // to mask NaNs, so validate spin explicitly before applying the bound.
        If(spin.equal(spin).all().and(spin.abs().lessThan(1e30).all()), () => {
          result.assign(min(omega, cross(spin, center).length().add(omega.mul(radius))));
        }).Else(() => {
          result.assign(-1);
        });
      });
      return result;
    },
    "plateSimSurfaceSpeed",
  );
  const failed = state.w.notEqual(0).or(spatial.and(geometry.failed.or(speed.failed)));
  const publish = Fn(() => {
    If(pending.and(failed.not()), () => {
      world.clock.element(uint(3)).w.assign(select(spatial, speed.maximum, state.z));
      state.y.assign(sequence);
    });
  })()
    .compute(1)
    .setName("plateSimSurfaceSpeedPublish");
  const reset = Fn(() => {
    state.y.assign(-1);
    state.zw.assign(0);
    world.clock.element(uint(3)).w.assign(0);
  })()
    .compute(1)
    .setName("plateSimSurfaceSpeedReset");
  return {
    attribute,
    geometryAttribute: geometry.attribute,
    speedAttribute: speed.attribute,
    passes: [prepare, ...geometry.passes, geometryReady, ...speed.passes, publish],
    failed,
    maximum: world.clock.readElement(uint(3)).w,
    radius,
    bytes: attribute.array.byteLength + geometry.bytes + speed.bytes,
    reset: (renderer: WebGPURenderer) => renderer.compute(reset as never),
    dispose() {
      geometry.dispose();
      speed.dispose();
      for (const p of [prepare, geometryReady, publish, reset]) p.dispose();
    },
  };
}
