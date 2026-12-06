import { riftThermalAge } from "../behaviours/riftHeating";
import { hexCenter } from "@hello-terrain/hex/tsl";
import { claimContinentalMaterial, materialWord } from "../material";
import { float, int, max, vec4 } from "three/tsl";
import { applyErosion } from "../behaviours/exchange";
import { readParcel } from "../behaviours/parcel";
import { surveySurroundings } from "../behaviours/surroundings";
import type { World } from "../world";

/**
 * An exchange-only substep: six existing column buffers, no extra storage.
 * Plates, age, squeeze and magma are unchanged. Two versions alternate the
 * existing states until the aging pass can perform the final exchange.
 */
export function createExchangeCrust(world: World, from: 0 | 1) {
  const to = from === 0 ? 1 : 0;
  return world
    .forEachCell((slot, cell) => {
      const center = hexCenter(cell, int(world.level)).toVar();
      const parcel = readParcel(world, slot, from, float(0));
      const around = surveySurroundings(world, parcel);
      world.forEachNeighbour(cell, (found) => {
        const neighbour = found.toVar();
        const rest = world.rest.read[from].element(neighbour).toVar();
        const crust = world.crust.read[from].element(neighbour).toVar();
        const tag = world.tag.read[from].element(neighbour).toVar();
        around.visit(rest, crust, tag, world.provenance?.element(from, neighbour).xyz);
      });
      applyErosion(parcel, around);
      if (parcel.provenance && around.provenance) parcel.provenance.addAssign(around.provenance);
      parcel.continental.assign(max(parcel.continental.add(around.spreading), 0));
      if (world.provenance && parcel.provenance)
        world.provenance.element(to, slot).assign(vec4(parcel.provenance, 0));
      claimContinentalMaterial(world, parcel, center);
      parcel.age.assign(
        riftThermalAge(
          parcel.continent.greaterThan(0.5),
          parcel.continental,
          parcel.age,
          parcel.tag,
        ),
      );
      world.rest.write[to]
        .element(slot)
        .assign(vec4(parcel.packedPosition, parcel.sediment, parcel.plate));
      world.crust.write[to]
        .element(slot)
        .assign(
          vec4(
            parcel.continental,
            parcel.squeeze,
            materialWord(parcel.origin, parcel.heat),
            parcel.age,
          ),
        );
      world.tag.write[to].element(slot).assign(vec4(parcel.tag.xyz, parcel.volcanism));
    })
    .setName(`plateSimExchange${world.level}From${from}`);
}
