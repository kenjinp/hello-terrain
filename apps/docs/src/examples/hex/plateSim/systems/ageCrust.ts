import { riftThermalAge } from "../behaviours/riftHeating";
import { claimContinentalMaterial, materialWord } from "../material";
import { hexCenter } from "@hello-terrain/hex/tsl";
import { If, atomicAdd, int, ivec2, max, min, uint, vec4 } from "three/tsl";
import { plumeAt, ventAt } from "../behaviours/hotspots";
import { applyErosion } from "../behaviours/exchange";
import { shapeContinent } from "../behaviours/mountains";
import { readParcel } from "../behaviours/parcel";
import { crustRelief } from "../behaviours/relief";
import { shapeSeaFloor } from "../behaviours/seaFloor";
import { surveyExtension } from "../behaviours/extension";
import { surveyTrench } from "../behaviours/trench";
import { surveySqueeze } from "../behaviours/squeeze";
import { surveySurroundings } from "../behaviours/surroundings";
import { COUNTER_AREA, COUNTER_CONTINENT } from "../constants";
import { isContinent } from "../crust";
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
      const parcel = readParcel(world, slot);

      const around = surveySurroundings(world, parcel);
      const squeeze = surveySqueeze(world, parcel);
      const trench = surveyTrench(parcel, center);
      const extension = surveyExtension(world, parcel, center);
      world.forEachNeighbour(cell, (found) => {
        const theirSlot = found.toVar();
        const theirRest = world.rest.read[1].element(theirSlot).toVar();
        const theirCrust = world.crust.read[1].element(theirSlot).toVar();
        const theirTag = world.tag.read[1].element(theirSlot).toVar();
        around.visit(theirRest, theirCrust, theirTag, world.provenance?.element(1, theirSlot).xyz);
        squeeze.visit(theirRest, theirCrust, theirTag);
        const theirCell = ivec2(
          int(theirSlot.mod(uint(world.width))).sub(world.n),
          int(theirSlot.div(uint(world.width))).sub(world.n),
        );
        const theirCenter = hexCenter(theirCell, int(world.level)).toVar();
        trench.visit(theirCenter, theirRest, theirCrust, theirTag);
        extension.visit(theirCenter, theirRest, theirCrust, theirTag);
      });
      squeeze.settle();
      trench.settle();
      extension.settle();
      // Erosion and sediment: bedrock worn off, sediment arriving and leaving.
      // What erosion takes comes off the sediment first, and off the
      // bedrock only where that has run out.
      applyErosion(parcel, around);
      if (parcel.provenance && around.provenance) parcel.provenance.addAssign(around.provenance);

      // What the plume under this cell gets through this piece of crust.
      const reach = plumeAt(world, center).toVar();
      const plume = reach.mul(ventAt(world, parcel.position)).toVar();
      const { grain } = crustRelief(world, parcel);

      If(parcel.continent.greaterThan(0.5), () => {
        shapeContinent(world, parcel, around, plume, grain);
      }).Else(() => {
        shapeSeaFloor(world, parcel, around, plume, grain);
      });
      // Crust over a plume glows whatever it is.
      parcel.heat.assign(max(parcel.heat, min(reach, 1).mul(0.5), min(plume, 1).mul(0.9)));

      if (world.provenance && parcel.provenance)
        world.provenance.element(0, slot).assign(vec4(parcel.provenance, 0));
      claimContinentalMaterial(world, parcel, center);
      parcel.age.assign(
        riftThermalAge(
          parcel.continent.greaterThan(0.5),
          parcel.continental,
          parcel.age,
          parcel.tag,
        ),
      );
      world.rest.write[0]
        .element(slot)
        .assign(vec4(parcel.packedPosition, parcel.sediment, parcel.plate));
      const settled = vec4(
        parcel.continental,
        parcel.squeeze,
        materialWord(parcel.origin, parcel.heat),
        parcel.age,
      ).toVar();
      world.crust.write[0].element(slot).assign(settled);
      world.tag.write[0].element(slot).assign(vec4(parcel.tag.xyz, parcel.volcanism));

      // Census: every cell counts towards its plate's area, and continent
      // towards its continental area.
      const row = world.counterRow(parcel.plate);
      atomicAdd(world.counters.node.element(row.add(uint(COUNTER_AREA))), uint(1));
      If(isContinent(settled), () => {
        atomicAdd(world.counters.node.element(row.add(uint(COUNTER_CONTINENT))), uint(1));
      });
    })
    .setName(`plateSimAge${world.level}`);
}
