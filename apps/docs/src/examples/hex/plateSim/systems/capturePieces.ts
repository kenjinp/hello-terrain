import { hexCenter } from "@hello-terrain/hex/tsl";
import {
  If,
  atomicAdd,
  atomicLoad,
  atomicMax,
  atomicMin,
  atomicStore,
  float,
  int,
  min,
  storage,
  uint,
} from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_MAX_PLATES } from "../constants";
import { packRest, turnBack } from "../crust";
import type { World } from "../world";

/** A piece cut off from its plate is captured if it is smaller than this share of the planet. */
const LARGEST_PIECE = 0.02;
/** How many rings of cells a piece adrift loses each time: what is left goes the next time. */
const RINGS = 16;

/**
 * Pieces: a plate is one piece of lithosphere.
 *
 * Rifts, collisions and ragged trenches leave bits of a plate cut off from
 * the rest of it, inside another plate. Here such a bit would go on turning
 * with the plate it came from, sailing through its new surroundings as an
 * island of its own. On Earth nothing drives a fragment like that: it has
 * no ridge and no slab, it is welded to the plate around it within a few
 * million years, and from then on it rides with that plate. Terranes,
 * microcontinents and captured slivers of sea floor are all this.
 *
 * So, every so often, the cells of each plate are sorted into connected
 * pieces. Every piece but a plate's largest, if it is small, is handed ring
 * by ring to the plates it touches. A parcel handed over keeps its crust
 * and sediment and does not move: it is given the rest position on its new
 * plate that leaves it where it is.
 *
 * All of it runs on the GPU, in five small passes, and nothing is read back:
 *
 * 1. `start`: every cell names itself as its piece.
 * 2. `join`, many times: a cell takes the lowest name among itself and its
 *    neighbours on the same plate, then follows that name to the name it
 *    has taken in turn, and passes the result on to the cell it used to
 *    name. Names spread across a plate in a few dozen rounds this way, not
 *    the thousand a cell-by-cell spread would need.
 * 3. `count`: each piece's cells are counted under its name. A cell whose
 *    neighbour on the same plate still has another name raises a flag: the
 *    names have not settled, and nothing is captured this time.
 * 4. `largest`: each plate notes the size of its largest piece.
 * 5. `capture`, once per ring: a cell of a small piece that is not its
 *    plate's largest joins a neighbour that is settled on another plate.
 */
export function createCapturePieces(world: World) {
  const rest = world.rest.write[0];
  const cells = (count: number) =>
    storage(new StorageBufferAttribute(new Uint32Array(count), 1), "uint", count).toAtomic();
  const names = cells(world.slotCount);
  const sizes = cells(world.slotCount);
  // Per plate, the size of its largest piece. Entry 0 is the flag.
  const largest = cells(PLATE_SIM_MAX_PLATES + 1);
  const unsettled = largest.element(uint(0));
  const small = uint(Math.floor(world.cellCount * LARGEST_PIECE));
  const nameOf = (slot: unknown) => atomicLoad(names.element(slot as never));

  const start = world.forEachCell((slot) => {
    atomicStore(names.element(slot), slot);
    atomicStore(sizes.element(slot), uint(0));
    atomicStore(largest.element(uint(rest.element(slot).w)), uint(0));
    atomicStore(unsettled, uint(0));
  });

  const join = world.forEachCell((slot, cell) => {
    const mine = rest.element(slot).w.toVar();
    If(mine.greaterThan(0.5), () => {
      const was = nameOf(slot).toVar();
      const least = was.toVar();
      world.forEachNeighbour(cell, (neighbour) => {
        If(rest.element(neighbour).w.equal(mine), () => {
          least.assign(min(least, nameOf(neighbour)));
        });
      });
      least.assign(nameOf(least));
      least.assign(nameOf(least));
      If(least.lessThan(was), () => {
        atomicMin(names.element(slot), least);
        atomicMin(names.element(was), least);
      });
    });
  });

  const count = world.forEachCell((slot, cell) => {
    const mine = rest.element(slot).w.toVar();
    If(mine.greaterThan(0.5), () => {
      const name = nameOf(slot).toVar();
      atomicAdd(sizes.element(name), uint(1));
      world.forEachNeighbour(cell, (neighbour) => {
        If(rest.element(neighbour).w.equal(mine).and(nameOf(neighbour).notEqual(name)), () => {
          atomicStore(unsettled, uint(1));
        });
      });
    });
  });

  const note = world.forEachCell((slot) => {
    const mine = rest.element(slot).w.toVar();
    If(mine.greaterThan(0.5), () => {
      atomicMax(largest.element(uint(mine)), atomicLoad(sizes.element(nameOf(slot))));
    });
  });

  // Whether a cell of this plate, in the piece of this name, is there to stay.
  const settled = (plate: unknown, name: unknown) => {
    const size = atomicLoad(sizes.element(name as never)).toVar();
    return size
      .greaterThanEqual(atomicLoad(largest.element(uint(plate as never))))
      .or(size.greaterThanEqual(small));
  };
  const capture = world.forEachCell((slot, cell) => {
    const parcel = rest.element(slot).toVar();
    const mine = parcel.w.toVar();
    If(mine.greaterThan(0.5).and(atomicLoad(unsettled).equal(uint(0))), () => {
      If(settled(mine, nameOf(slot)).not(), () => {
        const to = float(0).toVar();
        const toName = uint(0).toVar();
        world.forEachNeighbour(cell, (neighbour) => {
          const theirs = rest.element(neighbour).w.toVar();
          const theirName = nameOf(neighbour).toVar();
          If(
            to
              .lessThan(0.5)
              .and(theirs.greaterThan(0.5))
              .and(theirs.notEqual(mine))
              .and(settled(theirs, theirName)),
            () => {
              to.assign(theirs);
              toName.assign(theirName);
            },
          );
        });
        If(to.greaterThan(0.5), () => {
          const center = hexCenter(cell, int(world.level));
          rest
            .element(slot)
            .assign(packRest(turnBack(world.plateRotation(to), center), parcel.z, to));
          atomicStore(names.element(slot), toName);
        });
      });
    });
  });

  const passes = { start, join, count, note, capture };
  for (const [name, pass] of Object.entries(passes)) {
    pass.setName(`plateSimPieces${name}${world.level}`);
  }
  // Names cross a plate in a number of rounds that grows slowly with its
  // width in cells, which doubles with each level.
  const rounds = 12 + 3 * world.level;
  return {
    run: (renderer: WebGPURenderer) => {
      renderer.compute(start);
      for (let k = 0; k < rounds; k++) renderer.compute(join);
      renderer.compute(count);
      renderer.compute(note);
      for (let k = 0; k < RINGS; k++) renderer.compute(capture);
    },
    dispose: () => {
      for (const pass of Object.values(passes)) pass.dispose();
    },
  };
}

export type CapturePieces = ReturnType<typeof createCapturePieces>;
