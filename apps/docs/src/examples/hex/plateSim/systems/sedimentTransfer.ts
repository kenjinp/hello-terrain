import { clamp, float, max, select, uint, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { createTreeCarry } from "./treeCarry";

export type SedimentTransferInputs = {
  count: number;
  enabled?: Node;
  /** Existing bulk sediment plus bulk load produced by incision, in km. */
  bulkSedimentKm: (slot: Node) => Node;
  /** Passive marked solid thickness, including incision load, in km. */
  markedSolidKm: (slot: Node) => Node;
  /** Converged nonlinear outgoing bulk request. Must stay fixed during transfer. */
  requestedFlowKm: (slot: Node) => Node;
  parent: (slot: Node) => Node;
  children: (slot: Node, visit: (child: Node) => void) => void;
};

/**
 * Apply a converged capacity solution as nonnegative conservative mixing.
 * Its requested fraction f=q/(S0+sum(child q)) is bounded to [0,1], then actual
 * bulk/marker flows are solved together on the forest. Retained stock is the
 * complementary fraction of actual availability. This removes tolerance-scale
 * negative requests without clipping a final deposit or repairing global mass.
 * In exact arithmetic a feasible Newton solution is unchanged by this step.
 *
 * This isolated builder owns scratch only. Its caller may write returned bulk
 * and marked-solid deposits after BOTH the nonlinear solve and transfer are
 * complete, and must validate physical inventory and material rounding errors.
 * Equal-area cells are assumed, matching the current drainage volume model.
 */
export function createSedimentTransfer(inputs: SedimentTransferInputs) {
  const fraction = (slot: Node) => {
    const available = inputs.bulkSedimentKm(slot).toVar();
    inputs.children(slot, (child) => available.addAssign(inputs.requestedFlowKm(child)));
    return select(
      inputs.parent(slot).lessThan(uint(inputs.count)),
      clamp(inputs.requestedFlowKm(slot).div(max(available, 1e-30)), 0, 1),
      float(0),
    );
  };
  return createTreeCarry({
    count: inputs.count,
    enabled: inputs.enabled,
    children: inputs.children,
    fraction,
    load: (slot) => vec4(inputs.bulkSedimentKm(slot), inputs.markedSolidKm(slot), 0, 0),
  });
}
