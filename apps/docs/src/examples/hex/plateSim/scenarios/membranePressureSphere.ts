import { hexCanonical, hexCellCount, hexCenter } from "@hello-terrain/hex";
import { bool, select, storage } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateEdgeGeometry } from "../behaviours/plateEdgeGeometry";
import { sphericalMembraneBasis } from "../behaviours/sphericalMembrane";
import { createMembranePressure } from "../systems/membranePressure";
import { createPlateEdgeList } from "../systems/plateEdgeList";

/** All spherical cells and faces, including folded seams and square cells.
 * The degree-two continuum reference follows independently from
 * div(P E r)=-3 r.E.r and the fourth moment of the unit sphere:
 * integral((r.Q.r) div(phi_E)) = -8*pi*(Q:E)/5 for trace-free Q,E.
 * Prescribed test pressure is divided by cell solid angle as in the physical
 * load normalization. No readback controls the GPU transaction or its budget. */
export async function checkMembranePressureSphere(
  renderer: WebGPURenderer,
  level = 9,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const n = 2 ** level,
    width = 2 * n + 1,
    size = width * width,
    cells = hexCellCount(level),
    solidAngle = (4 * Math.PI) / cells,
    gaugeUnit = 2 ** Math.ceil(Math.log2(1 / solidAngle));
  const data = new Float32Array(size * 2),
    attribute = new StorageBufferAttribute(data, 2),
    input = storage(attribute, "vec2", size).toReadOnly();
  const appliedData = new Float32Array(2),
    appliedAttribute = new StorageBufferAttribute(appliedData, 1),
    applied = storage(appliedAttribute, "float", 2).toReadOnly();
  const list = createPlateEdgeList(level, () => bool(true)),
    geometry = createPlateEdgeGeometry(level);
  const pressure = createMembranePressure({
    edgeCount: list.capacity,
    activeEdgeCount: list.count,
    inputFailed: list.failed,
    plateCount: 3,
    maximumPressure: 128 * gaugeUnit,
    edge(index) {
      const edge = geometry(list.encoded(index));
      return {
        first: input.element(edge.slot).y,
        second: input.element(edge.otherSlot).y,
        before: edge.before,
        after: edge.after,
        internalFirst: input.element(edge.slot).x,
        internalSecond: input.element(edge.otherSlot).x,
        external: select(
          applied.element(1).equal(1),
          input.element(edge.slot).x.add(input.element(edge.otherSlot).x).mul(0.5),
          applied.element(0),
        ),
      };
    },
  });
  const canonical = [0, 0],
    center = [0, 0, 0],
    q = [0.7, -0.2, 0.3, -0.4, 0.1],
    basis = q.map((_, k) => sphericalMembraneBasis(k));
  const setField = (kind: "uniform" | "smooth" | "discrete", shift = 0) => {
    for (let slot = 0; slot < size; slot++) {
      const i = (slot % width) - n,
        j = Math.floor(slot / width) - n;
      hexCanonical(i, j, level, canonical);
      if (canonical[0] !== i || canonical[1] !== j) continue;
      hexCenter(i, j, level, center);
      const [x, y, z] = center;
      data[slot * 2 + 1] =
        x > 0.15 + 0.12 * Math.sin(5 * y) * Math.cos(3 * z)
          ? 0
          : y > 0.2 + 0.1 * Math.sin(4 * z)
            ? 1
            : 2;
      let p = 2 * gaugeUnit;
      if (kind === "smooth") {
        p = 0;
        for (let k = 0; k < 5; k++)
          for (let row = 0; row < 3; row++)
            for (let col = 0; col < 3; col++)
              p += (q[k] * center[row] * basis[k][row][col] * center[col]) / solidAngle;
      } else if (kind === "discrete") p = ((slot % 17) / 8 - 1) * gaugeUnit;
      data[slot * 2] = p + shift * gaugeUnit;
    }
    appliedData[0] = ((kind === "uniform" ? 2 : 0) + shift) * gaugeUnit;
    attribute.needsUpdate = true;
    appliedAttribute.needsUpdate = true;
  };
  const submit = () => {
    renderer.compute(list.passes as never);
    renderer.compute(pressure.initializationPasses as never);
    for (let k = 0; k < pressure.batches; k++) renderer.compute(pressure.stepPasses as never);
  };
  const read = async () => {
    const output = new Float32Array(await renderer.getArrayBufferAsync(pressure.attribute)),
      state = new Uint32Array(await renderer.getArrayBufferAsync(pressure.counterAttribute));
    const values = Array.from({ length: 24 }, (_, k) => output[k * 2] + output[k * 2 + 1]);
    const exactTorque = [0, 1, 2].every((p) =>
      [0, 1, 2].every((k) => state[p * 16 + k * 2] === 0 && state[p * 16 + k * 2 + 1] === 0),
    );
    const totalTorqueExact = [0, 1, 2].every((k) => {
      const sum = [0, 1, 2].reduce(
        (s, p) => s + BigInt(state[p * 16 + k * 2]) + (BigInt(state[p * 16 + k * 2 + 1]) << 32n),
        0n,
      );
      return (sum & ((1n << 64n) - 1n)) === 0n;
    });
    return {
      output,
      values,
      exactTorque,
      totalTorqueExact,
      count: state[pressure.indices.count],
      valid:
        state[pressure.indices.phase] === 2 &&
        state[pressure.indices.error] === 0 &&
        state[pressure.indices.count] === 3 * cells - 6,
    };
  };
  const cases = [];
  try {
    setField("uniform");
    submit();
    const uniform = await read();
    cases.push({
      name: "matched uniform pressure on every actual face",
      count: uniform.count,
      pass: uniform.valid && uniform.values.every((v) => v === 0),
    });
    setField("smooth");
    submit();
    const smooth = await read();
    submit();
    const repeated = await read();
    const actual = Array.from(
        { length: 5 },
        (_, k) => [0, 1, 2].reduce((s, p) => s + smooth.values[p * 8 + k + 3], 0) / cells,
      ),
      expected = q.map((v) => (-2 * v) / 5),
      error = Math.hypot(...actual.map((v, k) => v - expected[k])) / Math.hypot(...expected);
    cases.push({
      name: "degree-two pressure work converges to spherical continuum integral",
      actual,
      expected,
      error,
      exactTorque: smooth.exactTorque,
      repeat: smooth.output.every((v, k) => v === repeated.output[k]),
      pass:
        smooth.valid &&
        repeated.valid &&
        smooth.exactTorque &&
        error < 0.002 &&
        smooth.output.every((v, k) => v === repeated.output[k]),
    });
    setField("discrete");
    submit();
    const discrete = await read();
    setField("discrete", 64);
    submit();
    const shifted = await read();
    // Binary-exact input differences isolate the operator's reference gauge
    // from rounding a smooth prescribed source when a large offset is added.
    const gaugeError =
      Math.hypot(...shifted.values.map((v, k) => v - discrete.values[k])) /
      Math.max(Math.hypot(...discrete.values), 1e-30);
    const gaugeExact = shifted.output.every((v, k) => v === discrete.output[k]);
    cases.push({
      name: "variable cell pressure has exact zero rigid torque and invariant reference",
      gaugeError,
      gaugeExact,
      exactTorque: discrete.exactTorque && shifted.exactTorque,
      pass:
        discrete.valid &&
        shifted.valid &&
        discrete.exactTorque &&
        shifted.exactTorque &&
        gaugeExact &&
        gaugeError < 2e-8,
    });
    appliedData[1] = 1;
    setField("discrete");
    submit();
    const traction = await read();
    setField("discrete", 64);
    submit();
    const tractionShifted = await read();
    const tractionGaugeError =
      Math.hypot(...tractionShifted.values.map((v, k) => v - traction.values[k])) /
      Math.max(Math.hypot(...traction.values), 1e-30);
    const tractionGaugeExact = tractionShifted.output.every((v, k) => v === traction.output[k]);
    const totalTorque = [0, 1, 2].map((k) =>
      [0, 1, 2].reduce((s, p) => s + traction.values[p * 8 + k], 0),
    );
    cases.push({
      name: "variable applied traction preserves reference and total rigid torque",
      tractionGaugeError,
      tractionGaugeExact,
      totalTorqueExact: traction.totalTorqueExact && tractionShifted.totalTorqueExact,
      totalTorque,
      pass:
        traction.valid &&
        tractionShifted.valid &&
        traction.totalTorqueExact &&
        tractionShifted.totalTorqueExact &&
        tractionGaugeExact &&
        tractionGaugeError < 2e-8 &&
        totalTorque.every((v) => Math.abs(v) < 1e-8),
    });
    const timings = [];
    if (timed) for (let trial = 0; trial < 3; trial++) timings.push(await timed(submit));
    return {
      level,
      cells,
      edges: list.capacity,
      batches: pressure.batches,
      pressureBytes: pressure.bytes,
      listBytes: list.bytes,
      fixtureBytes: data.byteLength + appliedData.byteLength,
      timings,
      cases,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pressure.dispose();
    list.dispose();
  }
}
