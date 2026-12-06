import { Fn, float, instanceIndex, storage, uint, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import type { Arrival } from "../behaviours/arrivals";
import { dock } from "../behaviours/docking";
import { fillGap } from "../behaviours/spreading";
import { subduct } from "../behaviours/subduction";
import { packRest } from "../crust";
import { materialWord } from "../material";
import { createMembraneMaterial } from "../systems/membraneMaterial";
import { createWorld } from "../world";

/** Same local velocity, different decomposition into spin and deformation.
 * Compare the actual boundary consumers against a rigid analytic witness;
 * the old rigid-only consumers must visibly miss strain-driven events. This
 * validates kinematic plumbing, not the physical validity of legacy response
 * thresholds, docking decisions or slab-load approximations. */
export async function checkMembraneBoundaryMotion(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
) {
  const world = createWorld(3, {}, false, false, true),
    material = createMembraneMaterial(world),
    samples = ["subduction", "docking", "opening"].flatMap((kind) =>
      [1, 0.7].flatMap((strain) => [
        { kind, strain, y: 0.004, z: 0, name: `${kind}: closing, strain share ${strain}` },
        { kind, strain, y: -0.004, z: 0, name: `${kind}: separating, strain share ${strain}` },
        { kind, strain, y: 0, z: 0.004, name: `${kind}: transverse, strain share ${strain}` },
      ]),
    ),
    attribute = new StorageBufferAttribute(new Float32Array(samples.length * 16), 4),
    output = storage(attribute, "vec4", samples.length * 4);
  const build = (adapted: boolean) =>
    ["subduction", "docking", "opening"].map((kind, group) =>
      Fn(() => {
        const sample = uint(instanceIndex).add(group * 6),
          upper = float(sample.mul(2).add(1)),
          lower = upper.add(1),
          center = vec3(1, 0, 0),
          forward = vec3(Math.sqrt(0.99), 0.1, 0),
          back = vec3(Math.sqrt(0.99), -0.1, 0),
          arrival: Arrival = {
            found: float(1),
            rest: packRest(center, float(0.0625), upper).toVar(),
            crust: vec4(0.9, 0, materialWord(upper, float(0)), 77).toVar(),
            tag: vec4(0, 0, 0, 0.03).toVar(),
            at: center,
            land: float(1),
            under: float(kind === "subduction" ? 1 : 0),
            underCrust: vec4(0, 0, materialWord(lower, float(0)), 80),
            underPlate: lower,
            underLand: float(0),
            underSediment: float(0),
            underVolcanic: float(0),
            strangers: float(1),
            strangerPlate: lower,
            pressed: float(0),
            nearestGap: float(0.01),
            nearestCrust: vec4(0.9, 0, materialWord(upper, float(0)), 77),
            seen: [
              { at: forward, plate: upper, land: float(1) },
              ...Array.from({ length: 3 }, () => ({
                at: back,
                plate: lower,
                land: float(kind === "subduction" ? 0 : 1),
              })),
            ],
          };
        let adopted: Node = float(0);
        if (kind === "subduction")
          subduct(world, center, arrival, adapted ? material.motion : undefined);
        if (kind === "docking")
          adopted = dock(world, center, arrival, adapted ? material.motion : undefined);
        if (kind === "opening") {
          fillGap(world, sample, center, upper, arrival, adapted ? material.motion : undefined);
          arrival.rest.assign(world.rest.write[1].element(sample));
          arrival.crust.assign(world.crust.write[1].element(sample));
          arrival.tag.assign(world.tag.write[1].element(sample));
        }
        output.element(sample.mul(4)).assign(arrival.rest);
        output.element(sample.mul(4).add(1)).assign(arrival.crust);
        output.element(sample.mul(4).add(2)).assign(arrival.tag);
        output.element(sample.mul(4).add(3)).assign(vec4(adopted, 0, 0, 0));
      })()
        .compute(6)
        .setName(`plateSimMembraneBoundary${group}${adapted ? "Full" : "Rigid"}Check`),
    );
  const rigid = build(false),
    adapted = build(true),
    read = async () => new Float32Array(await renderer.getArrayBufferAsync(attribute));
  const configure = (deformed: boolean) => {
    world.plates.data.fill(0);
    world.membraneMotion!.data.fill(0);
    for (const [i, s] of samples.entries()) {
      for (const p of [2 * i, 2 * i + 1]) {
        world.plates.data[p * 12 + 3] = 1;
        world.plates.data[p * 12 + 7] = 1;
      }
      const p = 2 * i + 1,
        strain = deformed ? s.strain : 0;
      world.plates.data.set([0, -s.z * (1 - strain), s.y * (1 - strain)], p * 12 + 4);
      world.membraneMotion!.data[p * 20 + 2] = Math.SQRT2 * s.y * strain;
      world.membraneMotion!.data[p * 20 + 3] = Math.SQRT2 * s.z * strain;
    }
    world.plates.attribute.needsUpdate = true;
  };
  try {
    configure(false);
    renderer.compute(rigid as never);
    const reference = await read();
    configure(true);
    renderer.compute(rigid as never);
    const missing = await read();
    renderer.compute(adapted as never);
    const actual = await read();
    const cases = samples.map((s, i) => {
      const expected = Array.from(reference.subarray(i * 16, i * 16 + 16)),
        observed = Array.from(actual.subarray(i * 16, i * 16 + 16)),
        error = Math.max(
          ...observed.map((v, k) => Math.abs(v - expected[k]) / Math.max(1, Math.abs(expected[k]))),
        );
      return { name: s.name, error, expected, observed, pass: error < 1e-6 };
    });
    const witnesses = [0, 6, 13].map((i) => ({
      name: samples[i].name,
      rigidOnly: Array.from(missing.subarray(i * 16, i * 16 + 16)),
      full: Array.from(actual.subarray(i * 16, i * 16 + 16)),
      different: Array.from(actual.subarray(i * 16, i * 16 + 16)).some(
        (v, k) => v !== missing[i * 16 + k],
      ),
    }));
    cases.push({
      name: "pure deformation changes all three rigid-only event witnesses",
      error: 0,
      expected: [],
      observed: [],
      pass: witnesses.every((w) => w.different),
    });
    renderer.compute(adapted as never);
    const repeated = await read();
    cases.push({
      name: "repeat every boundary output word",
      error: 0,
      expected: [],
      observed: [],
      pass: new Uint32Array(actual.buffer).every(
        (v, k) => v === new Uint32Array(repeated.buffer)[k],
      ),
    });
    const timings: unknown[] = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) renderer.compute(adapted as never);
          }),
        );
    return {
      cases,
      witnesses,
      timings,
      bytes: attribute.array.byteLength,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    for (const p of [...rigid, ...adapted]) p.dispose();
    material.dispose();
  }
}
