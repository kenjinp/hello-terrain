import { Fn, float, instanceIndex, storage, vec3, vec4 } from "three/tsl";
import { StorageBufferAttribute, type Node, type WebGPURenderer } from "three/webgpu";
import { triangleMembrane } from "../behaviours/triangleMembrane";
import { triangleMembranePaired } from "../behaviours/triangleMembranePaired";

/** Independent Cartesian tangent projection/barycentric-gradient reference.
 * GPU arithmetic instead uses an orthonormal two-dimensional element frame. */
export async function checkTriangleMembrane(
  renderer: WebGPURenderer,
  timed?: (run: () => void) => Promise<unknown>,
  paired = false,
) {
  type V = [number, number, number];
  type Sample = {
    name: string;
    position: V[];
    velocity: V[];
    low?: V[];
    etaH: number;
    valid: boolean;
    rigid?: boolean;
  };
  const add = (a: V, b: V): V => a.map((v, k) => v + b[k]) as V,
    mul = (a: V, s: number): V => a.map((v) => v * s) as V,
    sub = (a: V, b: V): V => add(a, mul(b, -1)),
    dot = (a: V, b: V) => a.reduce((s, v, k) => s + v * b[k], 0),
    cross = (a: V, b: V): V => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    norm = (a: V) => Math.hypot(...a),
    unit = (a: V): V => mul(a, 1 / norm(a)),
    matvec = (a: number[][], v: V): V => a.map((row) => dot(row as V, v)) as V,
    product = (a: number[][], b: number[][]) =>
      a.map((row) => [0, 1, 2].map((k) => row.reduce((s, v, j) => s + v * b[j][k], 0)));
  const reference = (s: Sample) => {
    const a = sub(s.position[1], s.position[0]),
      b = sub(s.position[2], s.position[0]),
      normal = cross(a, b),
      area = norm(normal) / 2,
      n = unit(normal),
      projector = [0, 1, 2].map((i) => [0, 1, 2].map((j) => Number(i === j) - n[i] * n[j])),
      determinant = dot(normal, normal),
      g1 = mul(sub(mul(a, dot(b, b)), mul(b, dot(a, b))), 1 / determinant),
      g2 = mul(sub(mul(b, dot(a, a)), mul(a, dot(a, b))), 1 / determinant),
      v1 = sub(s.velocity[1], s.velocity[0]),
      v2 = sub(s.velocity[2], s.velocity[0]),
      gradient = [0, 1, 2].map((i) => [0, 1, 2].map((j) => v1[i] * g1[j] + v2[i] * g2[j])),
      projected = product(product(projector, gradient), projector),
      strain = projected.map((row, i) => row.map((v, j) => (v + projected[j][i]) / 2)),
      divergence = strain.reduce((sum, row, k) => sum + row[k], 0),
      stress = strain.map((row, i) =>
        row.map((v, j) => 2 * s.etaH * (v + divergence * projector[i][j])),
      ),
      f1 = mul(matvec(stress, g1), area),
      f2 = mul(matvec(stress, g2), area),
      action = [mul(add(f1, f2), -1), f1, f2],
      power =
        2 *
        s.etaH *
        area *
        (strain.flat().reduce((sum, v) => sum + v * v, 0) + divergence * divergence);
    return { area, divergence, action, power };
  };
  const samples: Sample[] = [];
  let seed = 173;
  const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    },
    vector = (): V => [random() - 0.5, random() - 0.5, random() - 0.5];
  for (let k = 0; k < 96; k++) {
    const t = unit(vector()),
      n = unit(cross(t, vector())),
      b = cross(n, t),
      scale = 10 ** ((k % 5) - 2),
      origin = mul(vector(), scale),
      position = [
        origin,
        add(origin, mul(t, scale)),
        add(origin, mul(add(mul(t, 0.1 + random()), mul(b, 0.2 + random())), scale)),
      ],
      matrix = [vector(), vector(), vector()],
      offset = vector(),
      velocity = position.map((p) => add(matvec(matrix, p), offset)),
      etaH = 10 ** ((k % 7) - 3);
    samples.push({ name: `affine triangle ${k}`, position, velocity, etaH, valid: true });
    if (k < 12) {
      const omega = vector();
      samples.push({
        name: `rigid triangle ${k}`,
        position,
        velocity: position.map((p) => add(cross(omega, p), offset)),
        etaH,
        valid: true,
        rigid: true,
      });
    }
  }
  const base: Sample = {
    name: "base",
    position: [
      [0, 0, 0],
      [1, 0, 0],
      [0.3, 0.8, 0],
    ],
    velocity: [
      [0, 0, 0],
      [0.2, 0.3, 0],
      [-0.4, 0.1, 0],
    ],
    etaH: 2,
    valid: true,
  };
  const scalingStart = samples.length;
  for (const scale of [1, 1e-4, 1e4])
    samples.push({
      ...base,
      name: `length scaling ${scale}`,
      position: base.position.map((v) => mul(v, scale)),
      velocity: base.velocity.map((v) => mul(v, scale)),
    });
  for (const scale of [1e-10, 1e-5, 1e5])
    samples.push({
      ...base,
      name: `rate scaling ${scale}`,
      velocity: base.velocity.map((v) => mul(v, scale)),
    });
  samples.push({ ...base, name: "zero viscosity", etaH: 0 });
  samples.push({
    ...base,
    name: "exact rigid translation",
    velocity: [
      [1, 2, 3],
      [1, 2, 3],
      [1, 2, 3],
    ],
    rigid: true,
  });
  const symmetryStart = samples.length;
  samples.push({ ...base, name: "symmetric operator first velocity" });
  samples.push({
    ...base,
    name: "symmetric operator second velocity",
    velocity: [
      [0.1, 0.2, 0.3],
      [-0.4, 0.7, 0.2],
      [0.8, -0.6, 0.4],
    ],
  });
  for (const [name, changes] of [
    [
      "collinear geometry",
      {
        position: [
          [0, 0, 0],
          [1, 0, 0],
          [2, 0, 0],
        ],
      },
    ],
    [
      "collapsed edge",
      {
        position: [
          [0, 0, 0],
          [0, 0, 0],
          [0, 1, 0],
        ],
      },
    ],
    [
      "NaN position",
      {
        position: [
          [NaN, 0, 0],
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    ],
    [
      "infinite velocity",
      {
        velocity: [
          [0, 0, 0],
          [Infinity, 0, 0],
          [0, 1, 0],
        ],
      },
    ],
    ["negative viscosity", { etaH: -1 }],
    ["infinite viscosity", { etaH: Infinity }],
    [
      "overflowing power",
      {
        etaH: 1e38,
        velocity: [
          [0, 0, 0],
          [1e10, 0, 0],
          [0, 1e10, 0],
        ],
      },
    ],
  ] as [string, Partial<Sample>][])
    samples.push({ ...base, name, ...changes, valid: false });
  const lowStart = samples.length;
  if (paired) {
    for (const scale of [1, 1e-4, 1e-8, 1e-12]) {
      const low = base.velocity.map((v) => mul(v, scale));
      samples.push({
        ...base,
        name: `paired correction ${scale}`,
        velocity: [
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ],
        low,
      });
      samples.push({
        ...base,
        name: `same correction below translation ulp ${scale}`,
        velocity: [
          [1e8, -2e8, 3e8],
          [1e8, -2e8, 3e8],
          [1e8, -2e8, 3e8],
        ],
        low,
      });
    }
    samples.push({
      ...base,
      name: "nonfinite velocity low word",
      low: [
        [NaN, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ],
      valid: false,
    });
  }
  const inputRows = paired ? 9 : 6,
    outputRows = paired ? 8 : 4;
  const data = new Float32Array(
      samples.flatMap((s) =>
        s.position
          .flatMap((v, k) => [...v, k === 0 ? s.etaH : 0])
          .concat(s.velocity.flatMap((v) => [...v, 0]))
          .concat(
            paired
              ? (
                  s.low ?? [
                    [0, 0, 0],
                    [0, 0, 0],
                    [0, 0, 0],
                  ]
                ).flatMap((v) => [...v, 0])
              : [],
          ),
      ),
    ),
    sourceAttribute = new StorageBufferAttribute(data, 4),
    source = storage(sourceAttribute, "vec4", samples.length * inputRows).toReadOnly(),
    attribute = new StorageBufferAttribute(new Float32Array(samples.length * outputRows * 4), 4),
    output = storage(attribute, "vec4", samples.length * outputRows);
  const pass = Fn(() => {
    const i = instanceIndex.mul(inputRows),
      row = source.element(i).toVar(),
      position = [row.xyz, source.element(i.add(1)).xyz, source.element(i.add(2)).xyz] as [
        Node,
        Node,
        Node,
      ],
      velocity = [
        source.element(i.add(3)).xyz,
        source.element(i.add(4)).xyz,
        source.element(i.add(5)).xyz,
      ] as [Node, Node, Node],
      precise = paired
        ? triangleMembranePaired(
            position,
            velocity,
            [
              source.element(i.add(6)).xyz,
              source.element(i.add(7)).xyz,
              source.element(i.add(8)).xyz,
            ],
            row.w,
          )
        : undefined,
      result = precise
        ? {
            strain: vec3(precise.strain[0].x, precise.strain[1].x, precise.strain[2].x),
            action: precise.actionHigh,
            power: precise.power.x,
            area: precise.area,
            valid: precise.valid,
            divergence: precise.divergence.x,
          }
        : triangleMembrane(position, velocity, row.w),
      at = instanceIndex.mul(outputRows);
    output.element(at).assign(vec4(result.strain, float(result.valid)));
    output.element(at.add(1)).assign(vec4(result.action[0], result.power));
    output.element(at.add(2)).assign(vec4(result.action[1], result.area));
    output.element(at.add(3)).assign(vec4(result.action[2], result.divergence));
    if (precise) {
      output
        .element(at.add(4))
        .assign(vec4(precise.strain[0].y, precise.strain[1].y, precise.strain[2].y, 0));
      output.element(at.add(5)).assign(vec4(precise.actionLow[0], precise.power.y));
      output.element(at.add(6)).assign(vec4(precise.actionLow[1], 0));
      output.element(at.add(7)).assign(vec4(precise.actionLow[2], precise.divergence.y));
    }
  })()
    .compute(samples.length)
    .setName(paired ? "plateSimTriangleMembranePairedCheck" : "plateSimTriangleMembraneCheck");
  const run = () => renderer.compute(pass as never),
    read = async () => {
      const raw = new Float32Array(await renderer.getArrayBufferAsync(attribute));
      if (!paired) return raw;
      // Preserve both words in the independent observer. Collapsing them on
      // GPU would test an extra float32 truncation rather than this operator.
      return Float64Array.from({ length: samples.length * 16 }, (_, k) => {
        const at = Math.floor(k / 16) * 32 + (k % 16);
        return raw[at] + raw[at + 16];
      });
    };
  try {
    run();
    const actual = await read();
    const cases = samples.map((s, i) => {
      const position = Array.from(
          { length: 3 },
          (_, k) =>
            Array.from(
              data.subarray(i * inputRows * 4 + k * 4, i * inputRows * 4 + k * 4 + 3),
            ) as V,
        ),
        velocity = Array.from(
          { length: 3 },
          (_, k) =>
            Array.from(
              data.subarray(i * inputRows * 4 + 12 + k * 4, i * inputRows * 4 + 15 + k * 4),
            ) as V,
        ),
        centeredVelocity = paired
          ? velocity.map(
              (v, k) =>
                v.map(
                  (component, axis) =>
                    component -
                    velocity[0][axis] +
                    (data[i * 36 + 24 + k * 4 + axis] - data[i * 36 + 24 + axis]),
                ) as V,
            )
          : velocity,
        etaH = data[i * inputRows * 4 + 3],
        observed = {
          area: actual[i * 16 + 11],
          power: actual[i * 16 + 7],
          divergence: actual[i * 16 + 15],
          action: [0, 1, 2].map(
            (k) => Array.from(actual.subarray(i * 16 + 4 + k * 4, i * 16 + 7 + k * 4)) as V,
          ),
        },
        expected = s.valid
          ? reference({ ...s, position, velocity: centeredVelocity, etaH })
          : {
              area: 0,
              power: 0,
              divergence: 0,
              action: [
                [0, 0, 0],
                [0, 0, 0],
                [0, 0, 0],
              ] as V[],
            };
      if (!s.valid)
        return {
          name: s.name,
          pass:
            actual[i * 16 + 3] === 0 && actual.subarray(i * 16, i * 16 + 16).every((v) => v === 0),
        };
      const length = Math.max(
          norm(sub(position[1], position[0])),
          norm(sub(position[2], position[0])),
        ),
        rate =
          Math.max(
            norm(sub(centeredVelocity[1], centeredVelocity[0])),
            norm(sub(centeredVelocity[2], centeredVelocity[0])),
          ) / length,
        forceScale = Math.max((etaH * expected.area * rate) / length, 1e-30),
        powerScale = Math.max(etaH * expected.area * rate * rate, 1e-30),
        actionError =
          Math.max(...observed.action.map((f, k) => norm(sub(f, expected.action[k])))) / forceScale,
        powerError = Math.abs(observed.power - expected.power) / powerScale,
        divergenceError =
          Math.abs(observed.divergence - expected.divergence) / Math.max(rate, 1e-30),
        work = centeredVelocity.reduce((sum, v, k) => sum + dot(v, observed.action[k]), 0),
        workError = Math.abs(work - observed.power) / powerScale,
        forceBalance = norm(observed.action.reduce(add, [0, 0, 0] as V)) / forceScale,
        torque =
          norm(
            observed.action.reduce(
              (sum, f, k) => add(sum, cross(sub(position[k], position[0]), f)),
              [0, 0, 0] as V,
            ),
          ) /
          (forceScale * length),
        rigidPower = s.rigid ? Math.abs(observed.power) / powerScale : 0;
      return {
        name: s.name,
        observed,
        expected,
        actionError,
        powerError,
        divergenceError,
        workError,
        forceBalance,
        torque,
        rigidPower,
        pass:
          actual[i * 16 + 3] === 1 &&
          Math.abs(observed.area / expected.area - 1) < 3e-6 &&
          actionError < 3e-5 &&
          powerError < 3e-5 &&
          divergenceError < 3e-5 &&
          workError < 3e-5 &&
          forceBalance < 3e-6 &&
          torque < 3e-5 &&
          rigidPower < 1e-9 &&
          observed.power >= 0,
      };
    });
    const basePower = actual[scalingStart * 16 + 7],
      baseAction = Array.from(actual.subarray(scalingStart * 16 + 4, scalingStart * 16 + 7)) as V;
    const scalingError = Math.max(
      ...[1e-4, 1e4].flatMap((scale, k) => [
        Math.abs(actual[(scalingStart + k + 1) * 16 + 7] / basePower / (scale * scale) - 1),
        norm(
          sub(
            mul(
              Array.from(
                actual.subarray((scalingStart + k + 1) * 16 + 4, (scalingStart + k + 1) * 16 + 7),
              ) as V,
              1 / scale,
            ),
            baseAction,
          ),
        ) / norm(baseAction),
      ]),
    );
    cases.push({
      name: "length units preserve rates and scale action/power",
      pass: scalingError < 3e-6,
      scalingError,
    } as (typeof cases)[number]);
    const reciprocal = (a: number, b: number) =>
        samples[a].velocity.reduce(
          (sum, v, k) =>
            sum + dot(v, Array.from(actual.subarray(b * 16 + 4 + k * 4, b * 16 + 7 + k * 4)) as V),
          0,
        ),
      first = reciprocal(symmetryStart, symmetryStart + 1),
      second = reciprocal(symmetryStart + 1, symmetryStart),
      symmetryError = Math.abs(first - second) / Math.max(Math.abs(first), Math.abs(second), 1e-30);
    cases.push({
      name: "reciprocal work verifies operator symmetry",
      pass: symmetryError < 3e-6,
      symmetryError,
    } as (typeof cases)[number]);
    if (paired)
      cases.push({
        name: "sub-ulp corrections are invariant under a large common translation",
        pass: [0, 1, 2, 3].every((k) =>
          actual
            .subarray((lowStart + 2 * k) * 16, (lowStart + 2 * k + 1) * 16)
            .every((v, j) => v === actual[(lowStart + 2 * k + 1) * 16 + j]),
        ),
      });
    run();
    const repeated = await read();
    cases.push({
      name: "exact repeated element evaluation",
      pass: new Uint32Array(actual.buffer).every(
        (v, k) => v === new Uint32Array(repeated.buffer)[k],
      ),
    });
    const timings: unknown[] = [];
    if (timed)
      for (let trial = 0; trial < 3; trial++)
        timings.push(
          await timed(() => {
            for (let k = 0; k < 128; k++) run();
          }),
        );
    return {
      cases,
      timings,
      bytes: data.byteLength + attribute.array.byteLength,
      pass: cases.every((c) => c.pass),
    };
  } finally {
    pass.dispose();
  }
}
