import { If, Loop, array, bool, int, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import {
  addFloatPair,
  divideFloatPairs,
  multiplyFloatPair,
  multiplyFloatPairs,
} from "./pairedFloat";

/** A prescribed temperature (K), or a flux (W/m², positive downwards). */
type Boundary = { temperature: Node } | { flux: Node };

/** One backward-Euler finite-volume step of C*dT/dt = d/dz(k*dT/dz)+Q.
 * Cells are ordered downwards. Thickness is m, volumetric heat capacity C is
 * J/(m³ K), conductivity k is W/(m K), heating Q is W/m³, time is seconds.
 * Temperatures are paired vec2 values in K; both words belong to the owner.
 * Interfaces use the sum of the two half-cell thermal resistances. Boundary
 * temperatures are at the outer faces, not at the first/last cell centres.
 *
 * A direct tridiagonal solve and one residual correction advance temperature
 * increments. Reported heat change uses those compensated increments; the
 * published temperature pairs have their own final rounding error. Shared face
 * conductances cancel from the column heat budget. Paired arithmetic retains
 * small changes and the diagonal's unit term for stiff diffusion; there is no
 * timestep cap, temperature clamp, or age reset. Backward Euler is first order
 * in time; the two-point spatial discretization must resolve the geotherm.
 *
 * This conduction/source step does not infer material advection, deformation,
 * latent heat, a basal depth, or an ocean/continent reference profile. Input
 * geometry and coefficients remain fixed over the step. Callers reject !valid
 * before publishing any output; invalid outputs are zero scratch, not a state.
 */
export function columnHeat(input: {
  temperature: Node[];
  thickness: Node[];
  capacity: Node[];
  conductivity: Node[];
  heating: Node[];
  seconds: Node;
  top: Boundary;
  bottom: Boundary;
}) {
  const count = input.temperature.length;
  if (
    count === 0 ||
    [input.thickness, input.capacity, input.conductivity, input.heating].some(
      (a) => a.length !== count,
    )
  )
    throw new Error("columnHeat requires equally sized, nonempty cell arrays");
  const finite = (v: Node) => v.abs().lessThan(3.4028234e38),
    finitePair = (v: Node) => finite(v.x).and(finite(v.y)),
    positive = (v: Node) => finite(v).and(v.greaterThan(0)),
    valid = bool(true).toVar(),
    temperatures = array("vec2", count).toVar(),
    topFlux = vec2(0).toVar(),
    bottomFlux = vec2(0).toVar(),
    energyChange = vec2(0).toVar(),
    boundaryEnergy = vec2(0).toVar(),
    sourceEnergy = vec2(0).toVar();
  valid.andAssign(finite(input.seconds).and(input.seconds.greaterThanEqual(0)));
  for (let i = 0; i < count; i++) {
    valid.andAssign(
      finitePair(input.temperature[i]).and(
        input.temperature[i].x.add(input.temperature[i].y).greaterThanEqual(0),
      ),
    );
    for (const field of [input.thickness, input.capacity, input.conductivity])
      valid.andAssign(positive(field[i]));
    valid.andAssign(finite(input.heating[i]));
  }
  for (const boundary of [input.top, input.bottom]) {
    if ("temperature" in boundary)
      valid.andAssign(finite(boundary.temperature).and(boundary.temperature.greaterThanEqual(0)));
    else valid.andAssign(finite(boundary.flux));
  }
  If(valid, () => {
    const initial = array(input.temperature).toVar(),
      thickness = array(input.thickness).toVar(),
      capacity = array(input.capacity).toVar(),
      conductivity = array(input.conductivity).toVar(),
      heating = array(input.heating).toVar(),
      conductance = array("vec2", count + 1).toVar(),
      upper = array("vec2", count).toVar(),
      pivots = array("vec2", count).toVar(),
      increments = array("vec2", count).toVar(),
      rhs = array("vec2", count).toVar();
    // Keep the depth loops in the shader. Unrolling every paired operation for
    // every layer produces a large shader and unnecessarily long live ranges.
    for (const [i, boundary, cell] of [
      [0, input.top, 0],
      [count, input.bottom, count - 1],
    ] as const) {
      if ("temperature" in boundary) {
        const resistance = divideFloatPairs(
            vec2(input.thickness[cell].mul(0.5), 0),
            vec2(input.conductivity[cell], 0),
          ).toVar(),
          g = divideFloatPairs(vec2(1, 0), resistance).toVar();
        conductance.element(int(i)).assign(g);
        valid.andAssign(finitePair(g).and(g.x.greaterThan(0)));
      }
    }
    Loop({ start: 1, end: count, type: "int" }, ({ i }) => {
      const resistance = addFloatPair(
          divideFloatPairs(
            vec2(thickness.element(i.sub(1)).mul(0.5), 0),
            vec2(conductivity.element(i.sub(1)), 0),
          ),
          divideFloatPairs(
            vec2(thickness.element(i).mul(0.5), 0),
            vec2(conductivity.element(i), 0),
          ),
        ).toVar(),
        g = divideFloatPairs(vec2(1, 0), resistance).toVar();
      conductance.element(i).assign(g);
      valid.andAssign(finitePair(g).and(g.x.greaterThan(0)));
    });
    const boundaryFlux = (boundary: Boundary, i: number, t: Node, bottom: boolean) => {
      if ("flux" in boundary) return vec2(boundary.flux, 0);
      const difference = addFloatPair(vec2(boundary.temperature, 0), t.negate());
      return multiplyFloatPairs(
        conductance.element(int(i)),
        bottom ? difference.negate() : difference,
      );
    };
    const retained = vec2(1, 0).toVar(),
      previousRhs = vec2(0).toVar(),
      previousFlux = boundaryFlux(input.top, 0, initial.element(int(0)), false).toVar();
    Loop({ start: 0, end: count, type: "int" }, ({ i }) => {
      const cellMass = multiplyFloatPair(
          vec2(thickness.element(i), 0),
          capacity.element(i),
        ).toVar(),
        cellSource = multiplyFloatPair(vec2(thickness.element(i), 0), heating.element(i)).toVar(),
        nextFlux = vec2(0).toVar();
      If(i.lessThan(count - 1), () => {
        nextFlux.assign(
          multiplyFloatPairs(
            conductance.element(i.add(1)),
            addFloatPair(initial.element(i), initial.element(i.add(1)).negate()),
          ),
        );
      }).Else(() => {
        nextFlux.assign(boundaryFlux(input.bottom, count, initial.element(int(count - 1)), true));
      });
      const factor = divideFloatPairs(vec2(input.seconds, 0), cellMass).toVar(),
        lower = multiplyFloatPairs(factor, conductance.element(i)).toVar(),
        higher = multiplyFloatPairs(factor, conductance.element(i.add(1))).toVar(),
        // Positive Schur complement: 1+lo*(1-hiPrevious/pivotPrevious).
        // Retain the numerator directly instead of subtracting nearly equal
        // stiff coefficients and losing the heat-capacity term.
        diagonalRemainder = addFloatPair(vec2(1, 0), multiplyFloatPairs(lower, retained)).toVar(),
        pivot = addFloatPair(diagonalRemainder, higher).toVar(),
        residual = addFloatPair(
          multiplyFloatPairs(
            factor,
            addFloatPair(addFloatPair(previousFlux, nextFlux.negate()), cellSource),
          ),
          multiplyFloatPairs(lower, previousRhs),
        ).toVar();
      valid.andAssign(finitePair(cellMass).and(cellMass.x.greaterThan(0)));
      valid.andAssign(finitePair(factor).and(input.seconds.equal(0).or(factor.x.greaterThan(0))));
      valid.andAssign(finitePair(pivot).and(pivot.x.greaterThan(0)));
      pivots.element(i).assign(pivot);
      retained.assign(divideFloatPairs(diagonalRemainder, pivot));
      upper.element(i).assign(divideFloatPairs(higher.negate(), pivot));
      previousRhs.assign(divideFloatPairs(residual, pivot));
      rhs.element(i).assign(previousRhs);
      previousFlux.assign(nextFlux);
    });
    const nextIncrement = vec2(0).toVar();
    Loop({ start: count - 1, end: 0, type: "int", condition: ">=", update: "--" }, ({ i }) => {
      nextIncrement.assign(
        addFloatPair(rhs.element(i), multiplyFloatPairs(upper.element(i), nextIncrement).negate()),
      );
      rhs.element(i).assign(nextIncrement);
      increments.element(i).assign(nextIncrement);
      const updated = addFloatPair(initial.element(i), nextIncrement).toVar();
      temperatures.element(i).assign(updated);
      valid.andAssign(finitePair(updated).and(updated.x.add(updated.y).greaterThanEqual(0)));
    });
    // One residual correction uses the original flux balance. In a very stiff
    // step, adding a large cooling increment to the initial temperature can
    // lose digits in the much smaller final departure from a fixed boundary.
    // Reusing the same factors corrects that cancellation without a heat fixup.
    previousRhs.assign(vec2(0));
    previousFlux.assign(boundaryFlux(input.top, 0, temperatures.element(int(0)), false));
    Loop({ start: 0, end: count, type: "int" }, ({ i }) => {
      const cellMass = multiplyFloatPair(
          vec2(thickness.element(i), 0),
          capacity.element(i),
        ).toVar(),
        cellSource = multiplyFloatPair(vec2(thickness.element(i), 0), heating.element(i)).toVar(),
        factor = divideFloatPairs(vec2(input.seconds, 0), cellMass).toVar(),
        lower = multiplyFloatPairs(factor, conductance.element(i)).toVar(),
        increment = increments.element(i).toVar(),
        nextFlux = vec2(0).toVar();
      If(i.lessThan(count - 1), () => {
        nextFlux.assign(
          multiplyFloatPairs(
            conductance.element(i.add(1)),
            addFloatPair(temperatures.element(i), temperatures.element(i.add(1)).negate()),
          ),
        );
      }).Else(() => {
        nextFlux.assign(
          boundaryFlux(input.bottom, count, temperatures.element(int(count - 1)), true),
        );
      });
      const residual = addFloatPair(
        multiplyFloatPairs(
          factor,
          addFloatPair(addFloatPair(previousFlux, nextFlux.negate()), cellSource),
        ),
        increment.negate(),
      ).toVar();
      previousRhs.assign(
        divideFloatPairs(
          addFloatPair(residual, multiplyFloatPairs(lower, previousRhs)),
          pivots.element(i),
        ),
      );
      rhs.element(i).assign(previousRhs);
      previousFlux.assign(nextFlux);
    });
    nextIncrement.assign(vec2(0));
    Loop({ start: count - 1, end: 0, type: "int", condition: ">=", update: "--" }, ({ i }) => {
      nextIncrement.assign(
        addFloatPair(rhs.element(i), multiplyFloatPairs(upper.element(i), nextIncrement).negate()),
      );
      increments.element(i).assign(addFloatPair(increments.element(i), nextIncrement));
      const updated = addFloatPair(temperatures.element(i), nextIncrement).toVar();
      temperatures.element(i).assign(updated);
      valid.andAssign(finitePair(updated).and(updated.x.add(updated.y).greaterThanEqual(0)));
    });
    const change = vec2(0).toVar(),
      addedRate = vec2(0).toVar();
    Loop({ start: 0, end: count, type: "int" }, ({ i }) => {
      const cellMass = multiplyFloatPair(
          vec2(thickness.element(i), 0),
          capacity.element(i),
        ).toVar(),
        source = multiplyFloatPair(vec2(thickness.element(i), 0), heating.element(i)).toVar();
      change.assign(addFloatPair(change, multiplyFloatPairs(cellMass, increments.element(i))));
      addedRate.assign(addFloatPair(addedRate, source));
    });
    const top = boundaryFlux(input.top, 0, temperatures.element(int(0)), false).toVar(),
      bottom = boundaryFlux(
        input.bottom,
        count,
        temperatures.element(int(count - 1)),
        true,
      ).toVar(),
      boundary = multiplyFloatPair(addFloatPair(top, bottom.negate()), input.seconds).toVar(),
      added = multiplyFloatPair(addedRate, input.seconds).toVar();
    for (const value of [change, top, bottom, boundary, added]) valid.andAssign(finitePair(value));
    If(valid, () => {
      topFlux.assign(top);
      bottomFlux.assign(bottom);
      energyChange.assign(change);
      boundaryEnergy.assign(boundary);
      sourceEnergy.assign(added);
    }).Else(() => {
      Loop({ start: 0, end: count, type: "int" }, ({ i }) => {
        temperatures.element(i).assign(vec2(0));
      });
    });
  });
  const temperature = Array.from({ length: count }, (_, i) => temperatures.element(int(i)));
  return { temperature, topFlux, bottomFlux, energyChange, boundaryEnergy, sourceEnergy, valid };
}
