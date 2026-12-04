import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, atomicAdd, int, max, min, uint, vec4 } from "three/tsl";
import { plumeAt, ventAt } from "../behaviours/hotspots";
import { shapeIsland } from "../behaviours/islands";
import { shapeContinent } from "../behaviours/mountains";
import { readParcel } from "../behaviours/parcel";
import { crustRelief } from "../behaviours/relief";
import { shapeSeaFloor } from "../behaviours/seaFloor";
import { surveySqueeze } from "../behaviours/squeeze";
import { surveySurroundings } from "../behaviours/surroundings";
import { COUNTER_AREA, COUNTER_CONTINENT } from "../constants";
import { CONTINENT, ISLAND, packKind } from "../crust";
import type { World } from "../world";

/**
 * Second pass of a step: let the crust age.
 *
 * Each parcel takes stock of its neighbours, lets squeeze spread, and is then
 * shaped by the behaviour for its kind: continent, island or sea floor. The
 * pass also keeps the per-plate census the plates react to.
 *
 * Reads the in-between state (`[1]`), writes the settled state (`[0]`).
 */
export function createAgeCrust(world: World) {
  return world
    .forEachCell((slot, cell) => {
      const center = hexCenter(cell, int(world.level)).toVar();
      const parcel = readParcel(world, slot);

      const around = surveySurroundings(world, parcel.elevation);
      const squeeze = surveySqueeze(world, parcel);
      world.forEachNeighbour(cell, (found) => {
        const theirSlot = found.toVar();
        const theirCrust = world.crust.read[1].element(theirSlot).toVar();
        around.visit(theirCrust);
        squeeze.visit(theirSlot, theirCrust);
      });
      squeeze.settle();

      // What the plume under this cell gets through this piece of crust.
      const reach = plumeAt(world, center).toVar();
      const plume = reach.mul(ventAt(world, parcel.rest.xyz)).toVar();
      const { grain, uplift } = crustRelief(world, parcel);

      If(parcel.kind.equal(CONTINENT), () => {
        shapeContinent(world, parcel, around, plume, uplift, grain);
      })
        .ElseIf(parcel.kind.equal(ISLAND), () => {
          shapeIsland(world, parcel, around, plume, grain);
        })
        .Else(() => {
          shapeSeaFloor(world, parcel, around, plume, grain);
        });
      // Crust over a plume glows whatever it is.
      parcel.heat.assign(max(parcel.heat, min(reach, 1).mul(0.5), min(plume, 1).mul(0.9)));

      world.rest.write[0].element(slot).assign(parcel.rest);
      world.crust.write[0]
        .element(slot)
        .assign(
          vec4(parcel.elevation, packKind(parcel.kind, parcel.squeeze), parcel.heat, parcel.age),
        );
      world.tag.write[0].element(slot).assign(vec4(parcel.tag.xyz, parcel.volcanism));

      // Census: every cell counts towards its plate's area, and continent
      // towards its continental area.
      const row = world.counterRow(parcel.rest.w);
      atomicAdd(world.counters.node.element(row.add(uint(COUNTER_AREA))), uint(1));
      If(parcel.kind.equal(CONTINENT), () => {
        atomicAdd(world.counters.node.element(row.add(uint(COUNTER_CONTINENT))), uint(1));
      });
    })
    .setName(`plateSimAge${world.level}`);
}
