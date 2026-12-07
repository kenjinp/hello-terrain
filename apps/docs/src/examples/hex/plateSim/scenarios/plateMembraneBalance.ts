import {
  Fn,
  If,
  cross,
  float,
  instanceIndex,
  storage,
  uint,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { addFloatPair, multiplyFloatPair } from "../behaviours/pairedFloat";
import { createPlateTriangleMesh } from "../systems/plateTriangleMesh";
import {
  createPlateMembranePairedOperator,
  plateTangentFrame,
} from "../systems/plateMembranePairedOperator";
import { createPlateMembranePressure } from "../systems/plateMembranePressure";
import { createPlateMembraneBalance } from "../systems/plateMembraneBalance";

/** Fixed-budget GPU equilibrium, independent continuum pressure solution and
 * publication lifecycle. Readbacks only assess completed fixed experiments. */
export async function checkPlateMembraneBalance(
  renderer: WebGPURenderer,
  level = 3,
  timed?: (run: () => void) => Promise<unknown>,
  budget = 512,
  multilevel = false,
  cacheMatrix = false,
  normalizeLoad = false,
  cacheRevisions = false,
  initialGuess = false,
) {
  if (!Number.isInteger(budget) || budget < 2 || budget > 4097)
    throw new Error("Local balance fixture needs2..4097 submitted iterations");
  const mesh = createPlateTriangleMesh(level),
    n = 2 ** level,
    eta = uniform(0.05),
    drag = uniform(1),
    kind = uniform(0, "int"),
    scalarDrive = uniform(0),
    magnitude = uniform(1),
    revision = uniform(0, "uint"),
    guessFactor = uniform(0),
    heterogeneous = uniform(0, "int"),
    targetAttribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    target = storage(targetAttribute, "vec4", mesh.slots),
    loadAttribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4), 4),
    load = storage(loadAttribute, "vec4", mesh.slots),
    publishedAttribute = new StorageBufferAttribute(new Float32Array(mesh.slots * 4).fill(7), 4),
    published = storage(publishedAttribute, "vec4", mesh.slots);
  const viscosity = (a: Node, b: Node, c: Node) => {
    const z = mesh.position(a).z.add(mesh.position(b).z).add(mesh.position(c).z).div(3),
      value = eta.toVar();
    If(heterogeneous.equal(1), () => {
      value.mulAssign(z.mul(z).mul(8).add(1));
    });
    return value;
  };
  const basal = (slot: Node) => {
    const x = mesh.position(slot).x,
      value = drag.toVar();
    If(heterogeneous.equal(1), () => {
      value.mulAssign(x.mul(x).mul(3).add(0.2));
    });
    return value;
  };
  const pairDot = (v: Node, direction: Node) =>
    (["x", "y", "z"] as const).reduce<Node>(
      (sum, axis) => addFloatPair(sum, multiplyFloatPair(vec2(v[axis], 0), direction[axis])),
      vec2(0),
    );
  const seed = Fn(() => {
    const slot = uint(instanceIndex);
    target.element(slot).assign(vec4(0));
    If(mesh.active(slot), () => {
      const p = mesh.position(slot).toVar(),
        { t, u } = plateTangentFrame(p),
        er = vec3(p.x.mul(1 / Math.sqrt(2)), p.y.mul(-1 / Math.sqrt(2)), 0).toVar(),
        e = er.sub(p.mul(er.dot(p).div(p.dot(p)))).toVar(),
        v = e.add(cross(vec3(0.2, -0.3, 0.1), p)).toVar();
      If(kind.equal(1), () => {
        v.assign(e.mul(float(-2).div(drag.add(eta.mul(22)))));
      });
      target
        .element(slot)
        .assign(
          normalizeLoad
            ? vec4(
                multiplyFloatPair(pairDot(v, t), magnitude),
                multiplyFloatPair(pairDot(v, u), magnitude),
              )
            : vec4(pairDot(v, t), pairDot(v, u)),
        );
    });
  })()
    .compute(mesh.slots)
    .setName("plateSimLocalBalanceFixtureSeed");
  const reference = createPlateMembranePairedOperator({
      mesh,
      velocity: (slot) => target.element(slot),
      etaH: viscosity,
      basal,
    }),
    pressure = createPlateMembranePressure({
      mesh,
      pressure: (slot) => {
        const p = mesh.position(slot);
        return p.x
          .mul(p.x)
          .sub(p.y.mul(p.y))
          .mul(1 / Math.sqrt(2));
      },
      velocity: () => vec3(0),
    }),
    prepare = Fn(() => {
      const slot = uint(instanceIndex);
      load.element(slot).assign(vec4(0));
      If(mesh.active(slot), () => {
        If(kind.equal(0), () => {
          load.element(slot).assign(reference.action(slot));
        });
        If(kind.equal(1), () => {
          const { t, u } = plateTangentFrame(mesh.position(slot)),
            f = pressure.force(slot);
          load.element(slot).assign(vec4(pairDot(f, t), pairDot(f, u)));
        });
        If(kind.equal(3).and(slot.equal(n * (2 * n + 1) + n)), () => {
          load.element(slot).assign(vec4(scalarDrive, 0, 0, 0));
        });
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimLocalBalanceFixtureLoad"),
    solver = createPlateMembraneBalance({
      mesh,
      multilevel,
      cacheMatrix,
      normalizeLoad,
      coefficientRevision: cacheRevisions ? revision : undefined,
      initialVelocity: initialGuess
        ? (slot) =>
            vec4(
              multiplyFloatPair(target.element(slot).xy, guessFactor),
              multiplyFloatPair(target.element(slot).zw, guessFactor),
            )
        : undefined,
      drive: (slot) => load.element(slot),
      etaH: viscosity,
      basal,
    }),
    publish = Fn(() => {
      If(solver.complete, () => {
        published.element(instanceIndex).assign(solver.solution(uint(instanceIndex)));
      });
    })()
      .compute(mesh.slots)
      .setName("plateSimLocalBalanceFixturePublish");
  const cases: Record<string, unknown>[] = [],
    timings = [];
  const configure = (scenario: number, solveEta = 0.05, solveDrag = 1, reuse = false) => {
    if (!reuse) revision.value++;
    eta.value = 0.05;
    drag.value = 1;
    kind.value = scenario;
    publishedAttribute.array.fill(7);
    publishedAttribute.needsUpdate = true;
    renderer.compute(seed);
    renderer.compute(reference.passes as never);
    renderer.compute(pressure.passes as never);
    renderer.compute(prepare);
    eta.value = solveEta;
    drag.value = solveDrag;
    solver.initialize(renderer);
  };
  const observe = async () => {
    renderer.compute(publish);
    const [control, stats, solution, wanted, cache] = await Promise.all([
        renderer.getArrayBufferAsync(solver.controlAttribute),
        renderer.getArrayBufferAsync(solver.statsAttribute),
        renderer.getArrayBufferAsync(publishedAttribute),
        renderer.getArrayBufferAsync(targetAttribute),
        solver.revisionAttribute
          ? renderer.getArrayBufferAsync(solver.revisionAttribute)
          : undefined,
      ]),
      flags = Array.from(new Uint32Array(control)),
      diagnostics = Array.from(new Float32Array(stats)),
      actual = new Float32Array(solution),
      expected = new Float32Array(wanted);
    let difference = 0,
      norm = 0;
    for (let slot = 0; slot < mesh.slots; slot++)
      for (let k = 0; k < 2; k++) {
        const at = slot * 4 + k * 2,
          a = actual[at] + actual[at + 1],
          b = expected[at] + expected[at + 1];
        difference += (a - b) ** 2;
        norm += b * b;
      }
    return {
      flags,
      diagnostics,
      actual,
      revision: cache ? Array.from(new Uint32Array(cache)) : undefined,
      error: Math.sqrt(difference / Math.max(norm, 1e-30)),
    };
  };
  try {
    renderer.compute(mesh.passes as never);
    configure(0);
    solver.tick(renderer, 1);
    const partial = await observe();
    cases.push({
      name: "incomplete local solve cannot publish",
      phase: partial.flags[0],
      iterations: partial.flags[1],
      assemblyBatches: partial.flags[5],
      pass:
        [1, 5].includes(partial.flags[0]) &&
        partial.flags[1] <= 1 &&
        partial.actual.every((v) => v === 7),
    });
    if (timed) timings.push(await timed(() => solver.tick(renderer, budget - 1)));
    else solver.tick(renderer, budget - 1);
    const manufactured = await observe();
    cases.push({
      name: "known local field recovered from its discrete load",
      flags: manufactured.flags,
      diagnostics: manufactured.diagnostics,
      relativeError: manufactured.error,
      pass:
        manufactured.flags[0] === 3 &&
        manufactured.flags[2] === 0 &&
        manufactured.diagnostics[8] <= 1e-6 &&
        manufactured.error < 3e-5,
    });
    configure(1);
    if (timed) timings.push(await timed(() => solver.tick(renderer, budget)));
    else solver.tick(renderer, budget);
    const physical = await observe();
    cases.push({
      name: "pressure equilibrium matches independent spherical solution",
      flags: physical.flags,
      diagnostics: physical.diagnostics,
      relativeError: physical.error,
      pass:
        physical.flags[0] === 3 &&
        physical.flags[2] === 0 &&
        physical.diagnostics[8] <= 1e-6 &&
        physical.error < 6 / (n * n) + 3e-5,
    });
    configure(2);
    solver.tick(renderer, 8);
    const zero = await observe();
    cases.push({
      name: "zero load completes with zero velocity",
      flags: zero.flags,
      pass: zero.flags[0] === 3 && zero.flags[1] === 0 && zero.actual.every((v) => v === 0),
    });
    configure(0, -1);
    solver.tick(renderer, 8);
    const invalid = await observe();
    cases.push({
      name: "invalid local resistance preserves prior publication",
      flags: invalid.flags,
      pass:
        invalid.flags[0] === 4 && invalid.flags[2] !== 0 && invalid.actual.every((v) => v === 7),
    });
    configure(0, 0, 0);
    solver.tick(renderer, 8);
    const singular = await observe();
    cases.push({
      name: "nonzero load with zero resistance rejects",
      flags: singular.flags,
      pass:
        singular.flags[0] === 4 && singular.flags[2] === 3 && singular.actual.every((v) => v === 7),
    });
    for (const [name, value] of [
      ["underflowing nonzero load", 1e-25],
      ["overflowing load norm", 1e30],
      ["nonfinite load", NaN],
    ] as const) {
      scalarDrive.value = value;
      configure(3);
      const normalizedFinite = normalizeLoad && Number.isFinite(value);
      solver.tick(renderer, normalizedFinite ? budget : 8);
      const rejected = await observe();
      cases.push({
        name: normalizedFinite ? `normalization recovers ${name}` : name,
        flags: rejected.flags,
        diagnostics: rejected.diagnostics,
        pass: normalizedFinite
          ? rejected.flags[0] === 3 && rejected.flags[2] === 0 && rejected.diagnostics[8] <= 1e-6
          : rejected.flags[0] === 4 &&
            rejected.flags[2] !== 0 &&
            rejected.actual.every((v) => v === 7),
      });
    }
    configure(0);
    solver.tick(renderer, budget);
    const recovered = await observe();
    cases.push({
      name: "explicit reset recovers exact local solution",
      flags: recovered.flags,
      pass:
        recovered.flags[0] === 3 &&
        recovered.flags[2] === 0 &&
        recovered.actual.every((v, i) => v === manufactured.actual[i]),
    });
    heterogeneous.value = 1;
    configure(0);
    solver.tick(renderer, budget);
    const varying = await observe();
    cases.push({
      name: "heterogeneous physical viscosity and drag recover discrete field",
      flags: varying.flags,
      diagnostics: varying.diagnostics,
      relativeError: varying.error,
      pass:
        varying.flags[0] === 3 &&
        varying.flags[2] === 0 &&
        varying.diagnostics[8] <= 1e-6 &&
        varying.error < 3e-5,
    });
    heterogeneous.value = 0;
    if (normalizeLoad)
      for (const scale of [1e-12, 1e12]) {
        magnitude.value = scale;
        configure(0);
        solver.tick(renderer, budget);
        const scaled = await observe();
        cases.push({
          name: `physical velocity units restored at load scale ${scale}`,
          flags: scaled.flags,
          diagnostics: scaled.diagnostics,
          relativeError: scaled.error,
          pass:
            scaled.flags[0] === 3 &&
            scaled.flags[2] === 0 &&
            scaled.diagnostics[8] <= 1e-6 &&
            scaled.error < 3e-5,
        });
      }
    magnitude.value = 1;
    if (normalizeLoad) {
      scalarDrive.value = 3e38;
      configure(3);
      solver.tick(renderer, budget);
      const overflow = await observe();
      cases.push({
        name: "nonfinite restored physical velocity cannot publish",
        flags: overflow.flags,
        pass:
          overflow.flags[0] === 4 &&
          overflow.flags[2] !== 0 &&
          overflow.actual.every((v) => v === 7),
      });
    }
    const cacheTimings: unknown[] = [];
    if (cacheRevisions) {
      const run = async (reuse: boolean, scenario = 0) => {
        configure(scenario, 0.05, 1, reuse);
        if (timed) cacheTimings.push(await timed(() => solver.tick(renderer, budget)));
        else solver.tick(renderer, budget);
        return observe();
      };
      const cold = await run(false),
        warm = await run(true);
      cases.push({
        name: "unchanged coefficient revision reuses exact matrix and preconditioner",
        cold: cold.flags,
        warm: warm.flags,
        revision: warm.revision,
        pass:
          cold.flags[0] === 3 &&
          cold.flags[5] === solver.preparationBatches &&
          warm.flags[0] === 3 &&
          warm.flags[2] === 0 &&
          warm.flags[5] === 0 &&
          warm.revision?.[2] === 1 &&
          warm.actual.every((v, i) => v === cold.actual[i]),
      });
      const changedLoad = await run(true, 1);
      cases.push({
        name: "new physical pressure load reuses coefficients and verifies original equation",
        flags: changedLoad.flags,
        diagnostics: changedLoad.diagnostics,
        pass:
          changedLoad.flags[0] === 3 &&
          changedLoad.flags[2] === 0 &&
          changedLoad.flags[5] === 0 &&
          changedLoad.diagnostics[8] <= 1e-6 &&
          changedLoad.actual.every((v, i) => v === physical.actual[i]),
      });
      const empty = await run(true, 2);
      cases.push({
        name: "zero load preserves a reusable coefficient cache",
        flags: empty.flags,
        revision: empty.revision,
        pass:
          empty.flags[0] === 3 &&
          empty.flags[1] === 0 &&
          empty.flags[5] === 0 &&
          empty.revision?.[0] === 1 &&
          empty.actual.every((v) => v === 0),
      });
      heterogeneous.value = 1;
      const changed = await run(false);
      cases.push({
        name: "changed coefficient revision rebuilds heterogeneous matrix and preconditioner",
        flags: changed.flags,
        revision: changed.revision,
        pass:
          changed.flags[0] === 3 &&
          changed.flags[2] === 0 &&
          changed.flags[5] === solver.preparationBatches &&
          changed.revision?.[2] === 0 &&
          changed.actual.every((v, i) => v === varying.actual[i]),
      });
      heterogeneous.value = 0;
      configure(0);
      if (solver.preparationBatches > 1) solver.tick(renderer, 1);
      revision.value++;
      solver.tick(renderer, 1);
      const interrupted = await observe();
      cases.push({
        name: "revision change during cache preparation rejects whole publication",
        flags: interrupted.flags,
        revision: interrupted.revision,
        pass:
          interrupted.flags[0] === 4 &&
          interrupted.flags[2] === 7 &&
          interrupted.revision?.[0] === 0 &&
          interrupted.actual.every((v) => v === 7),
      });
      const rebuilt = await run(false);
      configure(0, 0.05, 1, true);
      solver.tick(renderer, 1);
      revision.value++;
      solver.tick(renderer, 1);
      const interruptedSolve = await observe();
      cases.push({
        name: "revision change during reused CG rejects whole publication",
        flags: interruptedSolve.flags,
        revision: interruptedSolve.revision,
        pass:
          rebuilt.flags[0] === 3 &&
          interruptedSolve.flags[0] === 4 &&
          interruptedSolve.flags[2] === 7 &&
          interruptedSolve.revision?.[0] === 0 &&
          interruptedSolve.actual.every((v) => v === 7),
      });
      const restored = await run(false);
      cases.push({
        name: "reset after revision interruption recovers original exact solution",
        flags: restored.flags,
        pass:
          restored.flags[0] === 3 &&
          restored.flags[2] === 0 &&
          restored.flags[5] === solver.preparationBatches &&
          restored.actual.every((v, i) => v === manufactured.actual[i]),
      });
    }
    if (initialGuess) {
      const solveGuess = async (factor: number, scenario = 0, solveEta = 0.05) => {
        guessFactor.value = factor;
        configure(scenario, solveEta);
        solver.tick(renderer, budget);
        return observe();
      };
      for (const factor of [1, 1 - 1e-7, 0.8]) {
        const result = await solveGuess(factor);
        cases.push({
          name: `original-equation validation of initial velocity factor ${factor}`,
          flags: result.flags,
          diagnostics: result.diagnostics,
          relativeError: result.error,
          pass:
            result.flags[0] === 3 &&
            result.flags[2] === 0 &&
            result.diagnostics[8] <= 1e-6 &&
            result.error < 3e-5 &&
            (factor === 1 ? result.flags[1] === 0 : result.flags[1] > 0),
        });
      }
      const zeroGuess = await solveGuess(1, 2);
      cases.push({
        name: "zero load discards nonzero initial velocity before publication",
        flags: zeroGuess.flags,
        pass:
          zeroGuess.flags[0] === 3 &&
          zeroGuess.flags[1] === 0 &&
          zeroGuess.actual.every((v) => v === 0),
      });
      const changed = await solveGuess(1, 0, 0.1);
      cases.push({
        name: "old exact velocity is re-solved when physical resistance changes",
        flags: changed.flags,
        diagnostics: changed.diagnostics,
        pass:
          changed.flags[0] === 3 &&
          changed.flags[2] === 0 &&
          changed.flags[1] > 0 &&
          changed.diagnostics[8] <= 1e-6 &&
          changed.error > 0.01,
      });
      const invalidGuess = await solveGuess(NaN);
      cases.push({
        name: "nonfinite initial velocity cannot publish",
        flags: invalidGuess.flags,
        pass:
          invalidGuess.flags[0] === 4 &&
          invalidGuess.flags[2] !== 0 &&
          invalidGuess.actual.every((v) => v === 7),
      });
      if (normalizeLoad)
        for (const scale of [1e-12, 1e12]) {
          magnitude.value = scale;
          const result = await solveGuess(1);
          cases.push({
            name: `initial physical velocity uses normalized load units at scale ${scale}`,
            flags: result.flags,
            diagnostics: result.diagnostics,
            relativeError: result.error,
            pass:
              result.flags[0] === 3 &&
              result.flags[2] === 0 &&
              result.flags[1] === 0 &&
              result.error < 3e-5 &&
              result.diagnostics[8] <= 1e-6,
          });
        }
      magnitude.value = 1;
      const recoveredGuess = await solveGuess(0);
      cases.push({
        name: "reset after invalid initial velocity recovers original exact solution",
        flags: recoveredGuess.flags,
        pass:
          recoveredGuess.flags[0] === 3 &&
          recoveredGuess.flags[2] === 0 &&
          recoveredGuess.actual.every((v, i) => v === manufactured.actual[i]),
      });
    }
    let stageTiming;
    if (timed) {
      configure(0);
      if (cacheMatrix) solver.tick(renderer, solver.preparationBatches);
      stageTiming = await timed(() => {
        for (let k = 0; k < 4; k++) for (const pass of solver.iteration) renderer.compute(pass);
      });
    }
    return {
      level,
      pass: cases.every((c) => c.pass),
      cases,
      budget,
      multilevel,
      cacheMatrix,
      normalizeLoad,
      cacheRevisions,
      initialGuess,
      cacheTimings,
      bytes: solver.bytes,
      meshBytes: mesh.bytes,
      passesPerIteration: solver.iteration.length,
      timings,
      stageTiming,
    };
  } finally {
    solver.dispose();
    reference.dispose();
    pressure.dispose();
    mesh.dispose();
    for (const pass of [seed, prepare, publish]) pass.dispose();
  }
}
