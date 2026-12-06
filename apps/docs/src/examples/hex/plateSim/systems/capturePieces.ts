import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, int } from "three/tsl";
import { packRest, turnBack } from "../crust";
import type { World } from "../world";

/**
 * Hand parcels to another plate: every cell marked in `world.capture` gives
 * its parcel to the plate named there, at the rest position that leaves it
 * exactly where it is. Its crust, sediment and everything else stay as they
 * were. Run when the plates find pieces that have come adrift
 * (`plates/pieces.ts`).
 */
export function createCapturePieces(world: World) {
  const rest = world.rest.write[0];
  return world
    .forEachCell((slot, cell) => {
      const to = world.capture.node.element(slot).toVar();
      If(to.greaterThan(0.5), () => {
        const center = hexCenter(cell, int(world.level));
        const parcel = rest.element(slot).toVar();
        rest
          .element(slot)
          .assign(packRest(turnBack(world.plateRotation(to), center), parcel.z, to));
      });
    })
    .setName(`plateSimCapture${world.level}`);
}
