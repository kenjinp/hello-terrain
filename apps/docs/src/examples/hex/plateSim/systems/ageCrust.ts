import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, atomicAdd, floor, int, max, min, uint, vec4 } from "three/tsl";
import { plumeAt, ventAt } from "../behaviours/hotspots";
import { shapeContinent } from "../behaviours/mountains";
import { readParcel } from "../behaviours/parcel";
import { growArc } from "../behaviours/arcs";
import { burySediment } from "../behaviours/burial";
import { carryToSea } from "../behaviours/rivers";
import { crustRelief } from "../behaviours/relief";
import { shapeSeaFloor } from "../behaviours/seaFloor";
import { surveySqueeze } from "../behaviours/squeeze";
import { surveySurroundings } from "../behaviours/surroundings";
import { COUNTER_AREA, COUNTER_CONTINENT, COUNTER_SEA_AGE, SEA_AGE_UNIT } from "../constants";
import { CAUSE_SINKING, isContinent } from "../crust";
import type { World } from "../world";

/**
 * Second pass of a step: let the crust age.
 *
 * Each parcel takes stock of its neighbours, lets squeeze spread, and is then
 * shaped by the behaviour for what it is: continent or sea floor. The
 * pass also keeps the per-plate census the plates react to.
 *
 * Reads the in-between state (`[1]`), writes the settled state (`[0]`).
 */
export function createAgeCrust(world: World) {
  return world
    .forEachCell((slot, cell) => {
      const center = hexCenter(cell, int(world.level)).toVar();
      const here = world.fault.node.element(slot).toVar();
      const parcel = readParcel(world, slot, here.z);

      const around = surveySurroundings(world, parcel, here.x, here.y);
      const squeeze = surveySqueeze(world, parcel);
      world.forEachNeighbour(cell, (found) => {
        const theirSlot = found.toVar();
        const theirRest = world.rest.read[1].element(theirSlot).toVar();
        const theirCrust = world.crust.read[1].element(theirSlot).toVar();
        const theirTag = world.tag.read[1].element(theirSlot).toVar();
        around.visit(theirRest, theirCrust, theirTag, world.fault.node.element(theirSlot));
        squeeze.visit(theirRest, theirCrust, theirTag);
      });
      squeeze.settle();
      // Erosion and sediment: bedrock worn off, sediment arriving and leaving.
      // What erosion takes comes off the sediment first, and off the
      // bedrock only where that has run out.
      // What is taken is carried off to the coasts by rivers (`rivers.ts`).
      parcel.sediment.assign(max(parcel.sediment.add(around.silting), 0));
      // A trench is no place for a delta: what reaches it goes down with the floor.
      const coastal = around.shores
        .greaterThan(0.5)
        .and(floor(parcel.tag.x).notEqual(CAUSE_SINKING));
      const taken = carryToSea(world, parcel, around.eroded, coastal);
      const fromSediment = min(parcel.sediment, taken).toVar();
      parcel.sediment.subAssign(fromSediment);
      parcel.continental.assign(max(parcel.continental.sub(taken.sub(fromSediment)), 0));
      burySediment(world, parcel);

      // What the plume under this cell gets through this piece of crust.
      const reach = plumeAt(world, center).toVar();
      const plume = reach.mul(ventAt(world, parcel.position)).toVar();
      const { grain, uplift } = crustRelief(world, parcel);

      growArc(world, parcel, here.w);
      If(parcel.continent.greaterThan(0.5), () => {
        shapeContinent(world, parcel, around, plume, uplift, grain);
      }).Else(() => {
        shapeSeaFloor(world, parcel, around, plume, grain);
      });
      // Crust over a plume glows whatever it is.
      parcel.heat.assign(max(parcel.heat, min(reach, 1).mul(0.5), min(plume, 1).mul(0.9)));

      world.rest.write[0]
        .element(slot)
        .assign(vec4(parcel.packedPosition, parcel.sediment, parcel.plate));
      const settled = vec4(parcel.continental, parcel.squeeze, parcel.heat, parcel.age).toVar();
      world.crust.write[0].element(slot).assign(settled);
      world.tag.write[0].element(slot).assign(vec4(parcel.tag.xyz, parcel.volcanism));

      // Census: every cell counts towards its plate's area, and continent
      // towards its continental area.
      const row = world.counterRow(parcel.plate);
      atomicAdd(world.counters.node.element(row.add(uint(COUNTER_AREA))), uint(1));
      If(isContinent(settled), () => {
        atomicAdd(world.counters.node.element(row.add(uint(COUNTER_CONTINENT))), uint(1));
      }).Else(() => {
        // For which plate rides over which (`plates/buoyancy.ts`).
        atomicAdd(
          world.counters.node.element(row.add(uint(COUNTER_SEA_AGE))),
          uint(min(settled.w, 300).div(SEA_AGE_UNIT)),
        );
      });
    })
    .setName(`plateSimAge${world.level}`);
}
