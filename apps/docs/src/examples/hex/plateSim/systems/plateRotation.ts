import { Fn, If, instanceIndex, uint } from "three/tsl";
import type { Node, WebGPURenderer } from "three/webgpu";
import { rotateRigidPlate } from "../behaviours/rigidRotation";

export type PlateRotationInputs = {
  count: number;
  /** Writable vec4 quaternion; world-space spin is radians per Myr. */
  rotation: (plate: Node) => Node;
  spin: (plate: Node) => Node;
  active: (plate: Node) => Node;
  /** GPU clock value, or a prescribed input interval, in Myr. */
  years: Node;
};

/** Changes only poses; forces and clock evolution are separate systems. */
export function createPlateRotation(inputs: PlateRotationInputs) {
  const pass = Fn(() => {
    const plate = uint(instanceIndex);
    If(inputs.active(plate), () => {
      const pose = inputs.rotation(plate).toVar();
      inputs.rotation(plate).assign(rotateRigidPlate(pose, inputs.spin(plate), inputs.years));
    });
  })()
    .compute(inputs.count)
    .setName("plateSimRotatePlates");
  return {
    pass,
    run(renderer: WebGPURenderer) {
      renderer.compute(pass as never);
    },
    dispose() {
      pass.dispose();
    },
  };
}
