import { If, floor } from "three/tsl";
import type { Node } from "three/webgpu";
import { CONTINENT_MIN } from "./constants";
import { packDirection, turnBack } from "./crust";
import type { Parcel } from "./behaviours/parcel";
import type { World } from "./world";

/** Heat stays in [0,1]; the even integer part remembers continental origin.
 * This fits all 48 plate IDs without another storage binding. A sub-buoyant
 * continental fringe must not forget its origin when mixed into ocean floor.
 */
export const materialPlate = (word: Node) => floor(word.div(2));
export const materialHeat = (word: Node) => word.sub(materialPlate(word).mul(2));
export const materialWord = (plate: Node, heat: Node) => plate.mul(2).add(heat.clamp(0, 1));
export const materialPlateCpu = (word: number) => Math.floor(word / 2);
export const materialHeatCpu = (word: number) => word - 2 * materialPlateCpu(word);
export const materialWordCpu = (plate: number, heat: number) =>
  2 * plate + Math.max(0, Math.min(1, heat));

/** Newly buoyant material joins its source continent before the next arrival
 * survey, so a mixed ocean cell cannot masquerade as a second continent.
 */
export function claimContinentalMaterial(world: World, parcel: Parcel, center: Node) {
  If(
    parcel.continent
      .lessThan(0.5)
      .and(parcel.continental.greaterThan(CONTINENT_MIN))
      .and(parcel.origin.greaterThan(0))
      .and(parcel.origin.notEqual(parcel.plate)),
    () => {
      parcel.plate.assign(parcel.origin);
      parcel.packedPosition.assign(
        packDirection(turnBack(world.plateRotation(parcel.plate), center)),
      );
    },
  );
}
