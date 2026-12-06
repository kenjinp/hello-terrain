import { float, select } from "three/tsl";
import type { Node } from "three/webgpu";
import { CONTINENT_MIN } from "../constants";
import { CAUSE_RIFT, tagCause } from "../tags";

/** At continental breakup the new oceanic lithosphere starts cooling.
 * Age represents thermal age, not the date of the remaining basement rock.
 * Reset only on the continental-to-ocean transition; retain every rock column.
 */
export function riftThermalAge(wasContinent: Node, continental: Node, age: Node, tag: Node) {
  const breakup = wasContinent
    .and(continental.lessThanEqual(CONTINENT_MIN))
    .and(tagCause(tag.x).equal(CAUSE_RIFT));
  return select(breakup, float(0), age);
}
