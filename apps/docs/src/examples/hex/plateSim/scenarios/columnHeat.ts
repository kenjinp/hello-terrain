import { Fn, float, instanceIndex, storage, vec4 } from "three/tsl";
import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { columnHeat } from "../behaviours/columnHeat";

/** Independent dense pivoted solve and direct heat accounting.
 * Observers never select a physical timestep or publish simulation state. */
export async function checkColumnHeat(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  cellCount = 24,
) {
  type Sample = {
    name: string;
    cells: number[][]; // thickness, capacity, conductivity, heating, T high, T low
    seconds: number;
    top: number;
    bottom: number;
    valid: boolean;
  };
  const cases: { name: string; pass: boolean; [key: string]: unknown }[] = [],
    timings: unknown[] = [],
    secondsPerMyr = 31557600000000;
  let seed = 719;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let bytes = 0;
  for (const [topFixed, bottomFixed] of [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]) {
    const mode = `${topFixed ? "temperature" : "flux"}/${bottomFixed ? "temperature" : "flux"}`,
      base = (name: string, changes: Partial<Sample> = {}): Sample => ({
        name,
        cells: Array.from({ length: cellCount }, (_, i) => [
          1000,
          3e6,
          3,
          0,
          300 + (600 * (i + 0.5)) / cellCount,
          0,
        ]),
        seconds: secondsPerMyr,
        top: topFixed ? 300 : 0,
        bottom: bottomFixed ? 900 : 0,
        valid: true,
        ...changes,
      }),
      samples: Sample[] = [];
    samples.push(base("zero interval", { seconds: 0 }));
    samples.push(
      base("constant temperature", {
        cells: Array.from({ length: cellCount }, () => [1000, 3e6, 3, 0, 600, 0]),
        top: topFixed ? 600 : 0,
        bottom: bottomFixed ? 600 : 0,
      }),
    );
    if (topFixed && bottomFixed) samples.push(base("steady linear geotherm"));
    samples.push(
      base("distributed heat removal", {
        cells: Array.from({ length: cellCount }, () => [1000, 3e6, 3, -1e-6, 600, 0]),
      }),
      base("unphysical negative final temperature", {
        cells: Array.from({ length: cellCount }, () => [1000, 3e6, 3, -1e6, 600, 0]),
        valid: false,
      }),
      base("source-free maximum principle", {
        cells: Array.from({ length: cellCount }, (_, i) => [
          100 + (1900 * ((i * 7 + 3) % 11)) / 10,
          3e6,
          1 + (i % 5),
          0,
          i % 2 ? 100 : 1500,
          0,
        ]),
        seconds: 1000 * secondsPerMyr,
      }),
    );
    if (!topFixed && !bottomFixed) {
      samples.push(
        base("uniform radiogenic heating", {
          cells: Array.from({ length: cellCount }, () => [1000, 3e6, 3, 1e-6, 600, 0]),
        }),
        base("sub-ulp radiogenic heating", {
          cells: Array.from({ length: cellCount }, () => [1000, 3e6, 3, 1e-6, 600, 0]),
          seconds: 1e4,
        }),
        base("prescribed boundary heat input", { top: 0.07, bottom: -0.04 }),
      );
    }
    for (const duration of [1e-8, 0.001, 1, 1000])
      for (let j = 0; j < 16; j++)
        samples.push(
          base(`heterogeneous ${duration} Myr sample ${j}`, {
            seconds: duration * secondsPerMyr,
            cells: Array.from({ length: cellCount }, () => [
              100 + 1900 * random(),
              1.5e6 + 2.5e6 * random(),
              1 + 4 * random(),
              1e-6 * random(),
              300 + 1200 * random(),
              1e-6 * (random() - 0.5),
            ]),
          }),
        );
    const scalingStart = samples.length,
      original = base("unit scaling baseline");
    samples.push(original);
    samples.push({
      ...original,
      name: "space units scaled tenfold",
      cells: original.cells.map(([h, c, k, q, t, low]) => [h * 10, c, k * 100, q, t, low]),
      top: topFixed ? original.top : original.top * 10,
      bottom: bottomFixed ? original.bottom : original.bottom * 10,
    });
    samples.push({
      ...original,
      name: "time units scaled thousandfold",
      seconds: original.seconds * 1000,
      cells: original.cells.map(([h, c, k, q, t, low]) => [h, c, k / 1000, q / 1000, t, low]),
      top: topFixed ? original.top : original.top / 1000,
      bottom: bottomFixed ? original.bottom : original.bottom / 1000,
    });
    for (const [name, field, value] of [
      ["zero thickness", 0, 0],
      ["negative capacity", 1, -1],
      ["NaN conductivity", 2, NaN],
      ["infinite heating", 3, Infinity],
      ["negative temperature", 4, -1],
      ["NaN low word", 5, NaN],
      ["overflowing capacity mass", 1, 1e38],
    ] as const) {
      const s = base(name, { valid: false });
      s.cells[3 % cellCount][field] = value;
      samples.push(s);
    }
    samples.push(
      base("negative interval", { seconds: -1, valid: false }),
      base("infinite interval", { seconds: Infinity, valid: false }),
      base("NaN boundary", { top: NaN, valid: false }),
      base("overflowing source energy", {
        seconds: 3e38,
        cells: Array.from({ length: cellCount }, () => [1000, 3e6, 3, 1e6, 600, 0]),
        valid: false,
      }),
    );
    const inputRows = 2 * cellCount + 1,
      outputRows = cellCount + 3,
      data = new Float32Array(
        samples.flatMap((s) => [
          s.seconds,
          s.top,
          s.bottom,
          0,
          ...s.cells.flatMap((v) => [...v.slice(0, 4), ...v.slice(4), 0, 0]),
        ]),
      ),
      source = storage(
        new StorageBufferAttribute(data, 4),
        "vec4",
        samples.length * inputRows,
      ).toReadOnly(),
      attribute = new StorageBufferAttribute(new Float32Array(samples.length * outputRows * 4), 4),
      output = storage(attribute, "vec4", samples.length * outputRows);
    bytes = Math.max(bytes, data.byteLength + attribute.array.byteLength);
    const pass = Fn(() => {
      const at = instanceIndex.mul(inputRows),
        parameters = source.element(at).toVar(),
        cells = Array.from({ length: cellCount }, (_, i) =>
          source.element(at.add(1 + 2 * i)).toVar(),
        ),
        temperatures = Array.from({ length: cellCount }, (_, i) =>
          source.element(at.add(2 + 2 * i)).xy.toVar(),
        ),
        result = columnHeat({
          temperature: temperatures,
          thickness: cells.map((c) => c.x),
          capacity: cells.map((c) => c.y),
          conductivity: cells.map((c) => c.z),
          heating: cells.map((c) => c.w),
          seconds: parameters.x,
          top: topFixed ? { temperature: parameters.y } : { flux: parameters.y },
          bottom: bottomFixed ? { temperature: parameters.z } : { flux: parameters.z },
        }),
        target = instanceIndex.mul(outputRows);
      for (let i = 0; i < cellCount; i++)
        output.element(target.add(i)).assign(vec4(result.temperature[i], 0, 0));
      output.element(target.add(cellCount)).assign(vec4(result.topFlux, result.bottomFlux));
      output
        .element(target.add(cellCount + 1))
        .assign(vec4(result.energyChange, result.boundaryEnergy));
      output
        .element(target.add(cellCount + 2))
        .assign(vec4(result.sourceEnergy, float(result.valid), 0));
    })()
      .compute(samples.length)
      .setName(`plateSimColumnHeat${cellCount}_${Number(topFixed)}${Number(bottomFixed)}`);
    const run = () => renderer.compute(pass as never),
      read = async () => new Float32Array(await renderer.getArrayBufferAsync(attribute));
    // Dense elimination of the original equations with row pivoting, not the
    // GPU's tridiagonal recurrence or its positive Schur-complement identity.
    const denseSolve = (a: number[][], b: number[]) => {
      a = a.map((r) => [...r]);
      b = [...b];
      for (let i = 0; i < b.length; i++) {
        let pivot = i;
        for (let j = i + 1; j < b.length; j++)
          if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j;
        [a[i], a[pivot]] = [a[pivot], a[i]];
        [b[i], b[pivot]] = [b[pivot], b[i]];
        for (let j = i + 1; j < b.length; j++) {
          const factor = a[j][i] / a[i][i];
          for (let k = i; k < b.length; k++) a[j][k] -= factor * a[i][k];
          b[j] -= factor * b[i];
        }
      }
      const x = b.map(() => 0);
      for (let i = b.length - 1; i >= 0; i--) {
        let rhs = b[i];
        for (let j = i + 1; j < b.length; j++) rhs -= a[i][j] * x[j];
        x[i] = rhs / a[i][i];
      }
      return x;
    };
    try {
      run();
      const actual = await read();
      for (let index = 0; index < samples.length; index++) {
        const s = samples[index],
          start = index * inputRows * 4,
          dt = data[start],
          top = data[start + 1],
          bottom = data[start + 2],
          h = Array.from({ length: cellCount }, (_, i) => data[start + 4 + 8 * i]),
          capacity = h.map((_, i) => data[start + 5 + 8 * i]),
          k = h.map((_, i) => data[start + 6 + 8 * i]),
          q = h.map((_, i) => data[start + 7 + 8 * i]),
          initial = h.map((_, i) => data[start + 8 + 8 * i] + data[start + 9 + 8 * i]),
          row = index * outputRows * 4,
          observed = h.map((_, i) => actual[row + 4 * i] + actual[row + 4 * i + 1]),
          observedChange = h.map(
            (_, i) =>
              actual[row + 4 * i] -
              data[start + 8 + 8 * i] +
              (actual[row + 4 * i + 1] - data[start + 9 + 8 * i]),
          ),
          result = (r: number, c = 0) => actual[row + 4 * r + c] + actual[row + 4 * r + c + 1],
          valid = actual[row + 4 * (cellCount + 2) + 2] === 1;
        if (!s.valid) {
          cases.push({
            name: `${mode}: ${s.name}`,
            pass: !valid && actual.subarray(row, row + outputRows * 4).every((v) => v === 0),
          });
          continue;
        }
        const g = Array.from({ length: cellCount + 1 }, (_, i) => {
            if (i === 0) return topFixed ? (2 * k[0]) / h[0] : 0;
            if (i === cellCount) return bottomFixed ? (2 * k[i - 1]) / h[i - 1] : 0;
            return 2 / (h[i - 1] / k[i - 1] + h[i] / k[i]);
          }),
          flux = (values: number[]) =>
            g.map((v, i) => {
              if (i === 0) return topFixed ? v * (top - values[0]) : top;
              if (i === cellCount) return bottomFixed ? v * (values[i - 1] - bottom) : bottom;
              return v * (values[i - 1] - values[i]);
            }),
          before = flux(initial),
          mass = h.map((v, i) => v * capacity[i]),
          a = h.map((_, i) =>
            h.map((_, j) =>
              i === j
                ? mass[i] + dt * (g[i] + g[i + 1])
                : j === i - 1
                  ? -dt * g[i]
                  : j === i + 1
                    ? -dt * g[i + 1]
                    : 0,
            ),
          ),
          b = h.map((v, i) => dt * (before[i] - before[i + 1] + q[i] * v)),
          delta = denseSolve(a, b),
          expected = initial.map((v, i) => v + delta[i]),
          error = Math.max(
            ...observed.map(
              (v, i) => Math.abs(v - expected[i]) / Math.max(1, Math.abs(expected[i])),
            ),
          ),
          after = flux(observed),
          change = observedChange.reduce((sum, v, i) => sum + mass[i] * v, 0),
          sourceEnergy = dt * h.reduce((sum, v, i) => sum + v * q[i], 0),
          boundaryEnergy = dt * (after[0] - after[cellCount]),
          scale = Math.max(
            1,
            Math.abs(sourceEnergy),
            Math.abs(boundaryEnergy),
            observedChange.reduce((sum, v, i) => sum + mass[i] * Math.abs(v), 0),
          ),
          budgetError = Math.abs(change - sourceEnergy - boundaryEnergy) / scale,
          reportedBudgetError =
            Math.abs(result(cellCount + 1) - result(cellCount + 1, 2) - result(cellCount + 2)) /
            scale,
          residual = Math.max(
            ...h.map(
              (v, i) =>
                Math.abs(mass[i] * observedChange[i] - dt * (after[i] - after[i + 1] + v * q[i])) /
                Math.max(
                  1,
                  Math.abs(dt * before[i]),
                  Math.abs(dt * before[i + 1]),
                  Math.abs(dt * after[i]),
                  Math.abs(dt * after[i + 1]),
                  Math.abs(dt * v * q[i]),
                ),
            ),
          ),
          exactZero =
            dt !== 0 ||
            h.every(
              (_, i) =>
                actual[row + i * 4] === data[start + 8 + i * 8] &&
                actual[row + i * 4 + 1] === data[start + 9 + i * 8],
            );
        const sourceFree =
            q.every((v) => v === 0) && (topFixed || top === 0) && (bottomFixed || bottom === 0),
          limits = [...initial, ...(topFixed ? [top] : []), ...(bottomFixed ? [bottom] : [])],
          maximumPrinciple =
            !sourceFree ||
            observed.every(
              (v) => v >= Math.min(...limits) - 1e-8 && v <= Math.max(...limits) + 1e-8,
            );
        let weakHeatingError = 0;
        if (s.name === "sub-ulp radiogenic heating") {
          const expectedChange = (dt * q[0]) / capacity[0];
          weakHeatingError = Math.max(
            ...h.map((_, i) => Math.abs(actual[row + 4 * i + 1] / expectedChange - 1)),
          );
        }
        cases.push({
          name: `${mode}: ${s.name}`,
          error,
          budgetError,
          reportedBudgetError,
          residual,
          weakHeatingError,
          energy: { change, boundaryEnergy, sourceEnergy },
          maximumPrinciple,
          pass:
            valid &&
            error < 2e-9 &&
            budgetError < 2e-6 &&
            reportedBudgetError < 2e-9 &&
            residual < 2e-6 &&
            weakHeatingError < 2e-6 &&
            exactZero &&
            maximumPrinciple,
        });
      }
      const at = scalingStart * outputRows * 4,
        scalingError = Math.max(
          ...[1, 2].flatMap((shift) =>
            Array.from({ length: cellCount }, (_, i) => {
              const a = actual[at + i * 4] + actual[at + i * 4 + 1],
                b = at + shift * outputRows * 4 + i * 4;
              return Math.abs((actual[b] + actual[b + 1]) / a - 1);
            }),
          ),
        );
      cases.push({
        name: `${mode}: physical unit covariance`,
        error: scalingError,
        pass: scalingError < 2e-7,
      });
      run();
      const again = await read();
      cases.push({
        name: `${mode}: exact repeated evaluation`,
        pass: new Uint32Array(actual.buffer).every(
          (v, i) => v === new Uint32Array(again.buffer)[i],
        ),
      });
      if (timed && topFixed && bottomFixed)
        for (let trial = 0; trial < 3; trial++)
          timings.push(
            await timed(() => {
              for (let i = 0; i < 16; i++) run();
            }),
          );
    } finally {
      pass.dispose();
    }
  }
  return { cellCount, cases, timings, bytes, pass: cases.every((c) => c.pass) };
}
