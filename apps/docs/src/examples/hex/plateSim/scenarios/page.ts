import { WebGPURenderer } from "three/webgpu";
import { PLATE_SIM_FEATURES } from "../types";
import type { Sample } from "./geometry";
import { type MapImage, type TestResult, createRunner } from "./runner";
import { FEATURE_TESTS } from "./tests";
import type { Check, FeatureTest } from "./types";

/**
 * Page: the feature tests as something to look at. Plain DOM, so that the
 * same code serves the docs site and a stand-alone page.
 *
 * For each test: what it sets up, pictures of the bench through a square
 * window, a cross-section, and the list of checks with what was measured
 * and what Earth says it should be.
 */

export type FeatureTestsOptions = {
  level?: number;
  /** Run only these tests (by id). */
  only?: string[];
  /** Start as soon as the page is up. */
  autoStart?: boolean;
  /** Show the plain-text report opened out. */
  openReport?: boolean;
};

export type FeatureTestsHandle = {
  /** Resolves when a run started by `autoStart` or the button has finished. */
  finished: () => Promise<TestResult[]>;
  dispose: () => void;
};

// Layers of the cross-section, in the order they are told apart by colour
// (checked for colour-blind separation on this dark surface).
const LAYERS = [
  { key: "water", name: "sea", color: "#338ced" },
  { key: "volcanic", name: "volcanic rock", color: "#e76624" },
  { key: "oceanic", name: "sea floor", color: "#00a888" },
  { key: "continental", name: "continental crust", color: "#d28e05" },
  { key: "sediment", name: "sediment", color: "#e24d8b" },
] as const;
const SURFACE = "#0b0e14";
const INK = "#d8dee9";
const MUTED = "#8b96a8";
const RULE = "#2a3140";
const GOOD = "#0aac23";
const BAD = "#dc3c3d";

const STYLE = `
.ft{background:${SURFACE};color:${INK};font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:20px;border-radius:8px}
.ft *{box-sizing:border-box}
.ft h2{font-size:18px;margin:0 0 2px;color:#fff;font-weight:600;border:0;padding:0}
.ft h3{font-size:16px;margin:0;color:#fff;font-weight:600}
.ft p{margin:6px 0;max-width:78ch}
.ft .muted{color:${MUTED}}
.ft .bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0}
.ft button,.ft select{font:inherit;color:${INK};background:#161b26;border:1px solid ${RULE};border-radius:6px;padding:5px 12px;cursor:pointer}
.ft button:hover:not(:disabled){border-color:#55607a}
.ft button:disabled{opacity:.5;cursor:default}
.ft button:focus-visible,.ft select:focus-visible,.ft a:focus-visible,.ft summary:focus-visible{outline:2px solid #6ea8ff;outline-offset:2px}
.ft table{border-collapse:collapse;width:100%;margin:0;font-variant-numeric:tabular-nums}
.ft th,.ft td{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid ${RULE};vertical-align:top;font-size:13px}
.ft th{color:${MUTED};font-weight:500}
.ft a{color:${INK};text-decoration:underline;text-decoration-color:#55607a;text-underline-offset:3px}
.ft .scroll{overflow-x:auto}
.ft .card{border-top:1px solid ${RULE};margin-top:26px;padding-top:18px}
.ft .head{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;justify-content:space-between}
.ft .maps{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;margin:12px 0}
.ft figure{margin:0}
.ft figure canvas{width:100%;height:auto;display:block;border-radius:4px}
.ft figcaption{color:${MUTED};font-size:12px;padding-top:3px}
.ft .chart{position:relative;margin:10px 0 4px}
.ft .chart canvas{width:100%;height:auto;display:block}
.ft .tip{position:absolute;pointer-events:none;background:#161b26;border:1px solid ${RULE};border-radius:6px;padding:6px 9px;font-size:12px;line-height:1.45;white-space:nowrap;display:none;z-index:2}
.ft .legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:${MUTED};margin:2px 0 8px}
.ft .swatch{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.ft .state{white-space:nowrap}
.ft .state b{font-weight:600}
.ft .pass b{color:${GOOD}}
.ft .fail b{color:${BAD}}
.ft .none b{color:${MUTED}}
.ft details{margin:6px 0}
.ft summary{cursor:pointer;color:${MUTED};font-size:12px}
.ft pre{font:11px/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;margin:8px 0 0;color:${INK};columns:2 460px;column-gap:28px}
.ft .progress{height:3px;background:${RULE};border-radius:2px;overflow:hidden;margin-top:8px}
.ft .progress i{display:block;height:100%;width:0;background:#6ea8ff}
`;

type Attributes = Record<string, string>;
function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "class") made.className = value;
    else made.setAttribute(name, value);
  }
  made.append(...children);
  return made;
}

/** A check's state as an icon and a word, never colour alone. */
function stateOf(pass: boolean | null): HTMLElement {
  const [kind, icon, word] =
    pass === null
      ? ["none", "–", "not modelled"]
      : pass
        ? ["pass", "✓", "pass"]
        : ["fail", "✕", "fail"];
  return element("span", { class: `state ${kind}` }, element("b", {}, icon), ` ${word}`);
}

const tally = (checks: Check[]) => ({
  pass: checks.filter((check) => check.pass === true).length,
  fail: checks.filter((check) => check.pass === false).length,
  none: checks.filter((check) => check.pass === null).length,
});

function checksTable(checks: Check[]): HTMLElement {
  const body = element("tbody");
  for (const check of checks) {
    body.append(
      element(
        "tr",
        {},
        element("td", {}, stateOf(check.pass)),
        element("td", {}, check.name),
        element("td", {}, check.value),
        element("td", { class: "muted" }, check.target),
      ),
    );
  }
  return element(
    "div",
    { class: "scroll" },
    element(
      "table",
      {},
      element(
        "thead",
        {},
        element(
          "tr",
          {},
          element("th", {}, "Result"),
          element("th", {}, "What is checked"),
          element("th", {}, "Measured"),
          element("th", {}, "On Earth"),
        ),
      ),
      body,
    ),
  );
}

function mapFigure(map: MapImage, caption: string): HTMLElement {
  const canvas = element("canvas", { width: `${map.size}`, height: `${map.size}` });
  const context = canvas.getContext("2d");
  if (context) {
    const image = context.createImageData(map.size, map.size);
    image.data.set(map.pixels);
    context.putImageData(image, 0, 0);
  }
  return element("figure", {}, canvas, element("figcaption", {}, caption));
}

const thousands = (value: number) => Math.round(value).toLocaleString("en");

/** Round a span to a pleasant step for about `count` ticks. */
function tickStep(span: number, count: number): number {
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const digit = rough / power;
  return (digit < 1.5 ? 1 : digit < 3.5 ? 2 : digit < 7.5 ? 5 : 10) * power;
}

/**
 * The cross-section: height along a line across the bench, filled in with
 * what each column is made of, and the thickness of the continental crust
 * in a strip of its own underneath.
 */
function sectionChart(section: Sample[], marks: { x: number; label: string }[]): HTMLElement {
  const W = 920;
  const H = 352;
  const left = 62;
  const right = 14;
  const top = 44;
  const mainBottom = 228;
  const stripTop = 258;
  const stripBottom = 318;
  const canvas = element("canvas", { width: `${W * 2}`, height: `${H * 2}` });
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    "Cross-section: height along a line across the bench, and crust thickness beneath it. The same numbers are in the table below.",
  );
  const tip = element("div", { class: "tip" });
  const context = canvas.getContext("2d");
  if (!context || section.length < 2) return element("div", {});
  context.scale(2, 2);

  const x0 = section[0].x;
  const x1 = section[section.length - 1].x;
  const tops = section.map((s) => s.elevation);
  const low = Math.min(-6500, Math.min(...tops) - 500);
  const high = Math.max(2500, Math.max(...tops) + 700);
  const thick = Math.max(45, Math.max(...section.map((s) => s.crustKm)) + 5);
  const px = (x: number) => left + ((x - x0) / (x1 - x0)) * (W - left - right);
  const py = (height: number) => top + ((high - height) / (high - low)) * (mainBottom - top);
  const pk = (thickness: number) => stripBottom - (thickness / thick) * (stripBottom - stripTop);

  const draw = (hover: number | null) => {
    context.clearRect(0, 0, W, H);
    context.font = '11px system-ui,-apple-system,"Segoe UI",sans-serif';
    context.textBaseline = "middle";
    // Grid and axis labels.
    const step = tickStep(high - low, 5);
    context.textAlign = "right";
    for (let value = Math.ceil(low / step) * step; value <= high; value += step) {
      context.strokeStyle = value === 0 ? "#55607a" : RULE;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(left, py(value) + 0.5);
      context.lineTo(W - right, py(value) + 0.5);
      context.stroke();
      context.fillStyle = MUTED;
      context.fillText(`${thousands(value)} m`, left - 8, py(value));
    }
    for (const value of [0, Math.round(thick / 2 / 5) * 5, Math.floor(thick / 5) * 5]) {
      context.strokeStyle = RULE;
      context.beginPath();
      context.moveTo(left, pk(value) + 0.5);
      context.lineTo(W - right, pk(value) + 0.5);
      context.stroke();
      context.fillStyle = MUTED;
      context.fillText(`${value} km`, left - 8, pk(value));
    }
    context.textAlign = "center";
    const along = tickStep(x1 - x0, 8);
    for (let value = Math.ceil(x0 / along) * along; value <= x1; value += along) {
      context.fillStyle = MUTED;
      context.fillText(`${thousands(value)}`, px(value), stripBottom + 14);
    }
    context.fillText("km across the bench, west to east", (left + W - right) / 2, H - 6);
    context.textAlign = "left";
    context.fillText("Height above sea level", left, 9);
    context.fillText("Thickness of continental crust", left, stripTop - 10);

    // The column at each sample, from the top down: sea, volcanic rock,
    // sediment, then crust. Thicknesses are clamped so that a layer never
    // dips below the bottom of the picture.
    const bar = (W - left - right) / (section.length - 1);
    for (const sample of section) {
      const at = px(sample.x) - bar / 2;
      const wide =
        Math.max(Math.min(px(sample.x) + bar / 2, W - right) - Math.max(at, left), 0) + 0.6;
      const from = Math.max(at, left);
      const surface = sample.elevation;
      const underVolcanic = Math.max(surface - sample.volcanic, low);
      const underSediment = Math.max(underVolcanic - sample.sediment, low);
      const fill = (color: string, upper: number, lower: number) => {
        if (upper <= lower) return;
        context.fillStyle = color;
        context.fillRect(from, py(upper), wide, py(lower) - py(upper));
      };
      if (surface < 0) fill(LAYERS[0].color, 0, surface);
      fill(LAYERS[1].color, surface, underVolcanic);
      fill(LAYERS[4].color, underVolcanic, underSediment);
      fill(sample.continent ? LAYERS[3].color : LAYERS[2].color, underSediment, low);
    }
    // A line of surface colour along the top of the rock keeps the layers apart.
    context.strokeStyle = SURFACE;
    context.lineWidth = 1.5;
    context.beginPath();
    section.forEach((sample, k) => {
      if (k === 0) context.moveTo(px(sample.x), py(sample.elevation));
      else context.lineTo(px(sample.x), py(sample.elevation));
    });
    context.stroke();
    // Crust thickness.
    context.strokeStyle = LAYERS[3].color;
    context.lineWidth = 2;
    context.beginPath();
    section.forEach((sample, k) => {
      if (k === 0) context.moveTo(px(sample.x), pk(sample.crustKm));
      else context.lineTo(px(sample.x), pk(sample.crustKm));
    });
    context.stroke();
    // Places a test has marked.
    context.textAlign = "center";
    marks.forEach((mark, k) => {
      if (!(mark.x >= x0 && mark.x <= x1)) return;
      context.strokeStyle = INK;
      context.setLineDash([3, 3]);
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(px(mark.x) + 0.5, top - 4 - (k % 2 ? 0 : 12));
      context.lineTo(px(mark.x) + 0.5, stripBottom);
      context.stroke();
      context.setLineDash([]);
      context.fillStyle = INK;
      // Labels take turns on two rows so that neighbours do not collide.
      context.fillText(
        mark.label,
        Math.min(Math.max(px(mark.x), left + 24), W - right - 24),
        top - 10 - (k % 2 ? 0 : 12),
      );
    });
    if (hover !== null) {
      const sample = section[hover];
      context.strokeStyle = "#ffffff";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(px(sample.x) + 0.5, top);
      context.lineTo(px(sample.x) + 0.5, stripBottom);
      context.stroke();
    }
  };
  draw(null);

  canvas.addEventListener("pointermove", (event) => {
    const box = canvas.getBoundingClientRect();
    const x =
      x0 + ((((event.clientX - box.left) / box.width) * W - left) / (W - left - right)) * (x1 - x0);
    let nearest = 0;
    section.forEach((sample, k) => {
      if (Math.abs(sample.x - x) < Math.abs(section[nearest].x - x)) nearest = k;
    });
    const sample = section[nearest];
    draw(nearest);
    tip.replaceChildren(
      element("div", {}, `${thousands(sample.x)} km · plate ${sample.plate + 1}`),
      element("div", {}, `height ${thousands(sample.elevation)} m`),
      element(
        "div",
        {},
        sample.continent
          ? `continental crust ${sample.crustKm.toFixed(0)} km`
          : `sea floor, ${sample.age.toFixed(0)} million years old`,
      ),
      element(
        "div",
        {},
        `sediment ${thousands(sample.sediment)} m · volcanic ${thousands(sample.volcanic)} m`,
      ),
    );
    tip.style.display = "block";
    const tipX = ((event.clientX - box.left) / box.width) * 100;
    tip.style.left = tipX > 60 ? "" : `calc(${tipX}% + 14px)`;
    tip.style.right = tipX > 60 ? `calc(${100 - tipX}% + 14px)` : "";
    tip.style.top = "30px";
  });
  canvas.addEventListener("pointerleave", () => {
    tip.style.display = "none";
    draw(null);
  });

  const legend = element("div", { class: "legend" });
  for (const layer of LAYERS) {
    legend.append(
      element(
        "span",
        {},
        element("i", { class: "swatch", style: `background:${layer.color}` }),
        layer.name,
      ),
    );
  }
  // The same numbers as a table, thinned to at most 40 rows.
  const every = Math.ceil(section.length / 40);
  const rows = element("tbody");
  section.forEach((sample, k) => {
    if (k % every) return;
    rows.append(
      element(
        "tr",
        {},
        element("td", {}, thousands(sample.x)),
        element("td", {}, `${sample.plate + 1}`),
        element("td", {}, sample.continent ? "continent" : "sea floor"),
        element("td", {}, thousands(sample.elevation)),
        element("td", {}, sample.crustKm.toFixed(0)),
        element("td", {}, thousands(sample.sediment)),
        element("td", {}, thousands(sample.volcanic)),
        element("td", {}, sample.age.toFixed(0)),
      ),
    );
  });
  const head = element("tr");
  for (const title of [
    "km",
    "Plate",
    "Crust",
    "Height, m",
    "Crust, km",
    "Sediment, m",
    "Volcanic, m",
    "Age, Myr",
  ])
    head.append(element("th", {}, title));
  return element(
    "div",
    {},
    element("div", { class: "chart" }, canvas, tip),
    legend,
    element(
      "details",
      {},
      element("summary", {}, "The cross-section as a table"),
      element("div", { class: "scroll" }, element("table", {}, element("thead", {}, head), rows)),
    ),
  );
}

/** How much of the planet stands above each height: the curve with Earth's two levels in it. */
function heightsChart(heights: number[]): HTMLElement {
  const W = 920;
  const H = 250;
  const left = 62;
  const right = 14;
  const top = 22;
  const bottom = 212;
  const canvas = element("canvas", { width: `${W * 2}`, height: `${H * 2}` });
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Share of the planet's surface standing above each height.");
  const tip = element("div", { class: "tip" });
  const context = canvas.getContext("2d");
  if (!context || heights.length < 2) return element("div", {});
  context.scale(2, 2);
  const low = Math.min(-7000, heights[0]);
  const high = Math.max(6000, heights[heights.length - 1]);
  const px = (share: number) => left + share * (W - left - right);
  const py = (height: number) => top + ((high - height) / (high - low)) * (bottom - top);
  // Highest first: `share` of the surface stands above the height at that place on the curve.
  const heightAt = (share: number) =>
    heights[
      Math.min(heights.length - 1, Math.max(0, Math.round((1 - share) * (heights.length - 1))))
    ];
  const draw = (hover: number | null) => {
    context.clearRect(0, 0, W, H);
    context.font = '11px system-ui,-apple-system,"Segoe UI",sans-serif';
    context.textBaseline = "middle";
    context.textAlign = "right";
    const step = tickStep(high - low, 6);
    for (let value = Math.ceil(low / step) * step; value <= high; value += step) {
      context.strokeStyle = value === 0 ? "#55607a" : RULE;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(left, py(value) + 0.5);
      context.lineTo(W - right, py(value) + 0.5);
      context.stroke();
      context.fillStyle = MUTED;
      context.fillText(`${thousands(value)} m`, left - 8, py(value));
    }
    context.textAlign = "center";
    for (let share = 0; share <= 1.001; share += 0.1) {
      context.fillStyle = MUTED;
      context.fillText(`${Math.round(share * 100)}%`, px(share), bottom + 14);
    }
    context.fillText("share of the surface standing higher", (left + W - right) / 2, H - 6);
    context.textAlign = "left";
    context.fillText("Height above sea level", left, 9);
    context.strokeStyle = LAYERS[0].color;
    context.lineWidth = 2;
    context.lineJoin = "round";
    context.beginPath();
    for (let k = 0; k <= 400; k++) {
      const share = k / 400;
      if (k === 0) context.moveTo(px(share), py(heightAt(share)));
      else context.lineTo(px(share), py(heightAt(share)));
    }
    context.stroke();
    if (hover !== null) {
      context.strokeStyle = "#ffffff";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(px(hover) + 0.5, top);
      context.lineTo(px(hover) + 0.5, bottom);
      context.stroke();
      context.fillStyle = LAYERS[0].color;
      context.strokeStyle = SURFACE;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(px(hover), py(heightAt(hover)), 4, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
  };
  draw(null);
  canvas.addEventListener("pointermove", (event) => {
    const box = canvas.getBoundingClientRect();
    const share = Math.min(
      1,
      Math.max(0, (((event.clientX - box.left) / box.width) * W - left) / (W - left - right)),
    );
    draw(share);
    tip.replaceChildren(
      element("div", {}, `${(share * 100).toFixed(0)}% of the surface stands above`),
      element("div", {}, `${thousands(heightAt(share))} m`),
    );
    tip.style.display = "block";
    const tipX = ((event.clientX - box.left) / box.width) * 100;
    tip.style.left = tipX > 60 ? "" : `calc(${tipX}% + 14px)`;
    tip.style.right = tipX > 60 ? `calc(${100 - tipX}% + 14px)` : "";
    tip.style.top = "30px";
  });
  canvas.addEventListener("pointerleave", () => {
    tip.style.display = "none";
    draw(null);
  });
  const rows = element("tbody");
  for (const share of [0.01, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.99]) {
    rows.append(
      element(
        "tr",
        {},
        element("td", {}, `${Math.round(share * 100)}%`),
        element("td", {}, thousands(heightAt(share))),
      ),
    );
  }
  return element(
    "div",
    {},
    element("div", { class: "chart" }, canvas, tip),
    element(
      "details",
      {},
      element("summary", {}, "The curve as a table"),
      element(
        "table",
        {},
        element(
          "thead",
          {},
          element(
            "tr",
            {},
            element("th", {}, "Share of the surface standing higher"),
            element("th", {}, "Height, m"),
          ),
        ),
        rows,
      ),
    ),
  );
}

const VIEW_NAMES: Record<string, string> = {
  crust: "bare crust",
  terrain: "terrain",
  plates: "plates",
  age: "age of the sea floor",
  elevation: "height",
  stress: "squeeze",
  features: "features",
  land: "land",
  volcanism: "volcanic rock",
  mantle: "mantle heat",
  lithology: "rock types",
};

/** Put the feature tests on a page. */
export function mountFeatureTests(
  container: HTMLElement,
  options: FeatureTestsOptions = {},
): FeatureTestsHandle {
  const tests = FEATURE_TESTS.filter(
    (test) => !options.only?.length || options.only.includes(test.id),
  );
  const state = { level: options.level ?? 8, running: false, disposed: false };
  const results = new Map<string, TestResult>();
  let renderer: WebGPURenderer | null = null;
  let runner: ReturnType<typeof createRunner> | null = null;
  let current: Promise<TestResult[]> = Promise.resolve([]);

  const root = element("div", { class: "ft" });
  root.append(element("style", {}, STYLE));
  const status = element("span", { class: "muted" }, "Not run yet.");
  status.setAttribute("aria-live", "polite");
  const levelPicker = element("select", { "aria-label": "Grid level" });
  for (const level of [6, 7, 8, 9]) {
    const cells = 4 * 4 ** level + 2;
    const km = Math.round(Math.sqrt((4 * Math.PI * 6371 ** 2) / cells));
    const option = element(
      "option",
      { value: `${level}` },
      `Level ${level}: cells about ${km} km across`,
    );
    if (level === state.level) option.selected = true;
    levelPicker.append(option);
  }
  const runAll = element("button", {}, "Run all tests");
  const progress = element("i");

  // Every check as plain text, to copy into a note or a bug report.
  const report = element("pre");
  const reportBox = element(
    "details",
    {},
    element("summary", {}, "All results as plain text"),
    report,
  );
  reportBox.open = options.openReport ?? false;
  const writeReport = () => {
    const lines: string[] = [];
    for (const test of tests) {
      const result = results.get(test.id);
      if (!result) continue;
      lines.push(
        `${test.title} (level ${result.level}, ${result.steps} steps, ${result.seconds.toFixed(1)} s)`,
      );
      for (const check of result.verdict.checks) {
        const mark = check.pass === null ? "--" : check.pass ? "ok" : "XX";
        lines.push(`  ${mark} ${check.name}: ${check.value} [${check.target}]`);
      }
    }
    report.textContent = lines.join("\n");
  };

  const summaryBody = element("tbody");
  const cards = element("div");
  type Row = {
    state: HTMLElement;
    counts: HTMLElement;
    body: HTMLElement;
    button: HTMLButtonElement;
  };
  const rows = new Map<string, Row>();
  for (const test of tests) {
    const stateCell = element("td", { class: "muted" }, "waiting");
    const counts = element("td", { class: "muted" }, "");
    summaryBody.append(
      element(
        "tr",
        {},
        element("td", {}, element("a", { href: `#ft-${test.id}` }, test.title)),
        element("td", { class: "muted" }, test.earth),
        counts,
        stateCell,
      ),
    );
    const body = element("div", {});
    const button = element("button", {}, "Run this test");
    cards.append(
      element(
        "section",
        { class: "card", id: `ft-${test.id}` },
        element("div", { class: "head" }, element("h3", {}, test.title), button),
        element("div", { class: "muted" }, `On Earth: ${test.earth}`),
        element("p", {}, test.about),
        body,
      ),
    );
    rows.set(test.id, { state: stateCell, counts, body, button });
    button.addEventListener("click", () => {
      current = runTests([test]);
    });
  }

  root.append(
    element("h2", {}, "Tectonic feature tests"),
    element(
      "p",
      { class: "muted" },
      "Each of Earth's plate-tectonic features, set up on its own and held against numbers from the real planet. A failing check is something the simulation does not do yet.",
    ),
    element("div", { class: "bar" }, levelPicker, runAll, status),
    element("div", { class: "progress" }, progress),
    element(
      "div",
      { class: "scroll", style: "margin-top:14px" },
      element(
        "table",
        {},
        element(
          "thead",
          {},
          element(
            "tr",
            {},
            element("th", {}, "Test"),
            element("th", {}, "On Earth"),
            element("th", {}, "Checks"),
            element("th", {}, "State"),
          ),
        ),
        summaryBody,
      ),
    ),
    reportBox,
    cards,
  );
  container.append(root);

  const show = (test: FeatureTest, result: TestResult) => {
    const row = rows.get(test.id);
    if (!row) return;
    const { pass, fail, none } = tally(result.verdict.checks);
    row.counts.className = "";
    row.counts.replaceChildren(
      stateOf(true),
      ` ${pass}  `,
      stateOf(false),
      ` ${fail}`,
      ...(none ? ["  ", stateOf(null), ` ${none}`] : []),
    );
    row.state.textContent = `level ${result.level}, ${result.seconds.toFixed(0)} s`;
    const parts: HTMLElement[] = [];
    if (result.maps.length) {
      const maps = element("div", { class: "maps" });
      const scale = test.setup
        ? `${thousands(test.window.widthKm)} km across, north up`
        : "whole planet, Mercator";
      for (const map of result.maps)
        maps.append(mapFigure(map, `${VIEW_NAMES[map.view] ?? map.view} · ${scale}`));
      parts.push(maps);
      if (test.views.includes("features")) {
        const legend = element("div", { class: "legend" });
        for (const feature of PLATE_SIM_FEATURES)
          legend.append(
            element(
              "span",
              {},
              element("i", { class: "swatch", style: `background:${feature.color}` }),
              feature.name,
            ),
          );
        parts.push(
          element("details", {}, element("summary", {}, "Colours of the features picture"), legend),
        );
      }
    }
    if (result.verdict.section)
      parts.push(sectionChart(result.verdict.section, result.verdict.marks ?? []));
    if (result.verdict.heights) parts.push(heightsChart(result.verdict.heights));
    parts.push(checksTable(result.verdict.checks));
    row.body.replaceChildren(...parts);
  };

  async function runTests(list: FeatureTest[]): Promise<TestResult[]> {
    if (state.running || state.disposed) return [...results.values()];
    state.running = true;
    runAll.disabled = true;
    levelPicker.disabled = true;
    for (const row of rows.values()) row.button.disabled = true;
    const level = state.level;
    try {
      if (!renderer) {
        status.textContent = "Starting the GPU…";
        renderer = new WebGPURenderer({ antialias: false });
        renderer.setSize(16, 16);
        await renderer.init();
        runner = createRunner(renderer);
      }
      if (!runner) throw new Error("no runner");
      for (const [k, test] of list.entries()) {
        if (state.disposed) break;
        const row = rows.get(test.id);
        const onProgress = (share: number) => {
          progress.style.width = `${((k + share) / list.length) * 100}%`;
          if (row) row.state.textContent = `running, ${Math.round(share * 100)}%`;
        };
        status.textContent = `Running ${k + 1} of ${list.length}: ${test.title}`;
        onProgress(0);
        // Let the page draw before the GPU is kept busy.
        await new Promise((resolve) => setTimeout(resolve, 30));
        try {
          const result = test.compares
            ? await runner.compare(test, level, results, onProgress)
            : await runner.run(test, level, onProgress);
          results.set(test.id, result);
          show(test, result);
          writeReport();
        } catch (error) {
          if (row) {
            row.state.textContent = "broke";
            row.body.replaceChildren(
              element("p", { class: "state fail" }, element("b", {}, "✕"), ` ${error}`),
            );
          }
        }
      }
      const all = [...results.values()].flatMap((result) => result.verdict.checks);
      const { pass, fail, none } = tally(all);
      status.textContent = `Done at level ${level}: ${pass} pass, ${fail} fail, ${none} not modelled.`;
      progress.style.width = "100%";
    } catch (error) {
      status.textContent = `Could not run: ${error}. The tests need a browser with WebGPU.`;
    } finally {
      state.running = false;
      runAll.disabled = false;
      levelPicker.disabled = false;
      for (const row of rows.values()) row.button.disabled = false;
    }
    return [...results.values()];
  }

  levelPicker.addEventListener("change", () => {
    state.level = Number(levelPicker.value);
  });
  runAll.addEventListener("click", () => {
    current = runTests(tests);
  });
  if (options.autoStart) current = runTests(tests);

  return {
    finished: () => current,
    dispose() {
      state.disposed = true;
      runner?.dispose();
      renderer?.dispose();
      root.remove();
    },
  };
}
