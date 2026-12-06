import { Fn, If, cos, float, instanceIndex, sin, storage, uint, uniform, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import { createPlateMembraneMultilevel } from "../systems/plateMembraneMultilevel";

/** Observer-only algebra checks: symmetry, positive energy and the independently
 * summed additive energy identity detect a restriction/interpolation mismatch,
 * including folded seams and the four-neighbor square vertices. */
export async function checkPlateMembraneMultilevel(renderer: WebGPURenderer, level = 3) {
  const mesh = createPlateTriangleMesh(level),
    kind = uniform(0, "int"),
    material = uniform(0, "int"),
    attribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    source = storage(attribute, "vec4", mesh.slots),
    inverse = createPlateMembraneMultilevel({
      mesh,
      residual: (slot) => source.element(slot),
      etaH: (a, b, c) => {
        const z = mesh.position(a).z.add(mesh.position(b).z).add(mesh.position(c).z).div(3),
          eta = float(0.05).toVar();
        If(material.equal(1), () => {
          eta.assign(z.mul(z).mul(0.3).add(0.01));
        });
        If(material.equal(2), () => {
          eta.assign(0);
        });
        return eta;
      },
      basal: (slot) => {
        const x = mesh.position(slot).x,
          value = float(1).toVar();
        If(material.equal(1), () => {
          value.assign(x.mul(x).add(0.5));
        });
        return value;
      },
    }),
    seed = Fn(() => {
      const slot = uint(instanceIndex);
      source.element(slot).assign(vec4(0));
      If(mesh.active(slot), () => {
        const p = mesh.position(slot),
          a = vec4(sin(p.x.mul(17)).add(p.z), 0, cos(p.y.mul(11)).sub(p.x), 0),
          b = vec4(cos(float(slot).mul(0.31)), 0, sin(float(slot).mul(0.73)), 0);
        If(kind.equal(0), () => {
          source.element(slot).assign(a);
        });
        If(kind.equal(1), () => {
          source.element(slot).assign(b);
        });
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimMultilevelFixtureSeed");
  const cases: Record<string, unknown>[] = [];
  const value = (v: Float32Array, at: number) => v[at] + v[at + 1];
  const observe = async () => {
    const [input, output] = await Promise.all([
      renderer.getArrayBufferAsync(attribute),
      renderer.getArrayBufferAsync(inverse.attribute),
    ]);
    return { input: new Float32Array(input), output: new Float32Array(output) };
  };
  try {
    renderer.compute(mesh.passes as never);
    for (let m = 0; m < 3; m++) {
      material.value = m;
      renderer.compute(inverse.setup as never);
      kind.value = 0;
      renderer.compute(seed);
      renderer.compute(inverse.passes as never);
      const a = await observe();
      kind.value = 1;
      renderer.compute(seed);
      renderer.compute(inverse.passes as never);
      const b = await observe();
      let aa = 0,
        ab = 0,
        ba = 0,
        bb = 0,
        energy = 0,
        active = 0,
        invalid = 0;
      for (let slot = 0; slot < mesh.slots; slot++) {
        const at = (inverse.offsets[level] + slot) * 12 + 4;
        for (let k = 0; k < 2; k++) {
          const av = value(a.input, slot * 4 + 2 * k),
            bv = value(b.input, slot * 4 + 2 * k),
            ma = value(a.output, at + 2 * k),
            mb = value(b.output, at + 2 * k);
          aa += av * ma;
          ab += av * mb;
          ba += bv * ma;
          bb += bv * mb;
        }
      }
      for (let l = 0; l <= level; l++) {
        for (let slot = 0; slot < inverse.meshes[l].slots; slot++) {
          const at = (inverse.offsets[l] + slot) * 12,
            diagonal = a.output[at + 8] + a.output[at + 9];
          if (diagonal === 0) continue;
          active++;
          if (!(diagonal > 0 && Number.isFinite(diagonal))) invalid++;
          // The implementation uses one rounded reciprocal per node.
          const reciprocal = a.output[at + 10],
            x = value(a.output, at),
            y = value(a.output, at + 2);
          energy += (x * x + y * y) * reciprocal;
        }
      }
      const symmetryError = Math.abs(ab - ba) / Math.sqrt(aa * bb),
        energyError = Math.abs(aa - energy) / energy;
      cases.push({
        name:
          ["uniform", "heterogeneous", "basal only"][m] + " symmetric positive additive inverse",
        active,
        invalid,
        aa,
        bb,
        symmetryError,
        energyError,
        pass: aa > 0 && bb > 0 && invalid === 0 && symmetryError < 1e-10 && energyError < 1e-10,
      });
    }
    kind.value = 2;
    renderer.compute(seed);
    renderer.compute(inverse.passes as never);
    const zero = await observe();
    let maxZero = 0;
    for (let slot = 0; slot < mesh.slots; slot++) {
      const at = (inverse.offsets[level] + slot) * 12 + 4;
      for (let k = 0; k < 4; k++) maxZero = Math.max(maxZero, Math.abs(zero.output[at + k]));
    }
    cases.push({
      name: "zero residual clears every accumulated correction",
      maxZero,
      pass: maxZero === 0,
    });
    return { level, bytes: inverse.bytes, cases, pass: cases.every((c) => c.pass) };
  } finally {
    seed.dispose();
    inverse.dispose();
    mesh.dispose();
  }
}
