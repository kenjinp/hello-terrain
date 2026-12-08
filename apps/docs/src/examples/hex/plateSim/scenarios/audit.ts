import { hexCanonical, hexLocate, hexNeighbors } from "@hello-terrain/hex";
import * as THREE from "three/webgpu";
import { CRUST_KM_PER_HEIGHT, LAND_METRES, SEDIMENT_METRES } from "../constants";
import { CAUSE_COLLISION, CAUSE_UNDER_CONTINENT, CAUSE_UNDER_SEA_FLOOR } from "../crust";
import { DEFAULT_PARAMS, createPlateSim } from "../index";
import type { PlateSimParams } from "../types";

/**
 * The long-run audit: whole planets run for a billion years and more and
 * measured as they go. The feature tests (`tests.ts`) look at one thing
 * for a hundred million years; this is what shows whether a planet stays a
 * planet: whether its rock and its continents last, whether its plates stay
 * whole, whether it still has mountains, whether old sea floor is recycled.
 *
 * Plain DOM with a renderer of its own, like the feature-test page. One row
 * is written for each planet every `every` million years, and at the end
 * each planet is held against the numbers a long run has to meet.
 */
export type AuditOptions = {
  level?: number;
  seeds?: number[];
  /** How long to run each planet, and how often to measure, in million years. */
  end?: number;
  every?: number;
  params?: Partial<PlateSimParams>;
};

/**
 * What a planet has to show at the end of a long run: [name, low, high,
 * column, whether it swings]. A number that swings from one reading to the
 * next (a belt rises and wears down in less than the time between two) is
 * judged by its mean over the second half of the run, not by where it
 * happened to stand at the end.
 */
const ACCEPT: [string, number, number, number, boolean?][] = [
  ["plates", 8, 20, 0],
  ["cells cut off from their plate, %", 0, 1, 5, true],
  ["continent area against the start, %", 90, 110, 8],
  ["land, %", 25, 35, 10],
  ["land above 3 km, %", 0.5, 3, 15, true],
  ["sea shallower than 200 m, %", 4, 12, 18],
  ["oldest sea floor, Myr", 0, 300, 19],
  ["rock kept, %", 97, 103, 20],
];

/** Squeeze over a slab is 0.7 at the trench and fades inland: above this is within about 50 km of it. */
const TRENCH_MARK = 0.6;

export function mountAudit(container: HTMLElement, options: AuditOptions = {}) {
  const LEVEL = options.level ?? 9;
  const SEEDS = options.seeds ?? [4, 11, 23];
  const END = options.end ?? 1000;
  const EVERY = options.every ?? 250;
  const state = { disposed: false };
  const root = document.createElement("div");
  root.style.cssText =
    "background:#0b0e14;color:#d8dee9;padding:16px;border-radius:8px;font:13px/1.5 system-ui,sans-serif";
  const button = document.createElement("button");
  button.textContent = `Run the audit: ${SEEDS.length} planets at level ${LEVEL} for ${END} million years`;
  button.style.cssText =
    "font:inherit;color:#d8dee9;background:#161b26;border:1px solid #2a3140;border-radius:6px;padding:5px 12px;cursor:pointer";
  const pre = document.createElement("pre");
  pre.style.cssText =
    "font:11px/1.5 ui-monospace,Consolas,monospace;white-space:pre;overflow-x:auto;color:#d8dee9";
  const pics = document.createElement("div");
  pics.style.cssText =
    "display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:8px";
  root.append(button, pre, pics);
  container.append(root);
  const say = (line: string) => {
    pre.textContent += `${line}\n`;
  };
  let renderer: THREE.WebGPURenderer | null = null;
  let sim: ReturnType<typeof createPlateSim> | null = null;
  const W: { result?: string } = {};
  async function main() {
    renderer = new THREE.WebGPURenderer({ antialias: false });
    renderer.setSize(16, 16);
    await renderer.init();
    const gpu = renderer;
    sim = createPlateSim(LEVEL);
    const planet = sim;
    const n = 2 ** LEVEL,
      width = 2 * n + 1;
    const scene = new THREE.Scene();
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.colorNode = planet.mapColorNode;
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    cam.position.z = 1;
    const SIZE = 512;
    const target = new THREE.RenderTarget(SIZE, SIZE / 2);
    const photo = async (view: any, label: string) => {
      planet.setView(view);
      gpu.setRenderTarget(target);
      gpu.render(scene, cam);
      gpu.setRenderTarget(null);
      const px = await gpu.readRenderTargetPixelsAsync(target, 0, 0, SIZE, SIZE / 2);
      const cv = document.createElement("canvas");
      cv.width = SIZE;
      cv.height = SIZE / 2;
      const ctx = cv.getContext("2d")!;
      const img = ctx.createImageData(SIZE, SIZE / 2);
      for (let k = 0; k < px.length; k++) img.data[k] = k % 4 === 3 ? 255 : px[k];
      ctx.putImageData(img, 0, 0);
      const fig = document.createElement("figure");
      const cap = document.createElement("figcaption");
      cap.textContent = label;
      fig.append(cv, cap);
      pics.append(fig);
    };
    const cell = [0, 0];
    const out = new Int32Array(12);
    const can = [0, 0];
    for (const seed of SEEDS) {
      planet.setParams({ ...DEFAULT_PARAMS, ...options.params });
      planet.reset({ plates: 9, land: 0.3, seed });
      say(`\n=== seed ${seed}, level ${LEVEL}, params ${JSON.stringify(options.params ?? {})} ===`);
      say(
        "  Myr | plates | biggest% | shards<0.5% | edge% | pieces | cells in stray pieces% | continents(>0.1%) | biggest cont% | cont area% | coast% | land% | med | p90 | p99 | max m | >3km% | half-width>2km | sea depth | shallow% | oldest floor | rock% | speed med/max cm/yr | steps/s",
      );
      let cont0 = 0,
        rock0 = 0;
      // The readings from the second half of the run.
      const late: number[][] = [];
      for (let T = 0; T <= END; T += EVERY) {
        const began = performance.now();
        const s0 = planet.status().steps;
        let calls = 0;
        while (planet.status().time < T - 1e-6) {
          planet.advance(gpu, Math.min(2, T - planet.status().time));
          if (++calls % 3 === 0) {
            await planet.reorganise(gpu);
          }
          if (calls % 30 === 0) {
            if (state.disposed) return;
            await new Promise((r) => setTimeout(r, 0));
          }
        }
        await planet.reorganise(gpu);
        const rate =
          (planet.status().steps - s0) / Math.max((performance.now() - began) / 1000, 1e-3);
        const snap = await planet.snapshot(gpu);
        const N = width * width;
        const plate = new Int16Array(N).fill(-2);
        const cont = new Uint8Array(N);
        const elev = new Float32Array(N);
        // Whether a slab is going under this cell right at the plate's edge.
        const overSlab = new Uint8Array(N);
        // Squeeze passed inland from a slab, wherever there is any.
        const fromSlab = new Float32Array(N);
        const thick = new Float32Array(N);
        const beside = new Int32Array(N * 6).fill(-1);
        const slots: number[] = [];
        let crustSum = 0,
          landSed = 0,
          seaSed = 0,
          volc = 0;
        let rock = 0,
          depth = 0,
          sea = 0,
          shallow = 0,
          oldest = 0;
        // Land above 3 km by what holds it up: nothing now, a collision, a slab under the continent, anything else.
        const arc = { cells: 0, height: 0, highest: 0, high: 0, drowned: 0, deep: 0 };
        const highBy = [0, 0, 0, 0];
        const highCrust = [0, 0, 0, 0];
        const highSqueeze = [0, 0, 0, 0];
        snap.forEachCell((c, d) => {
          hexLocate(d[0], d[1], d[2], LEVEL, cell);
          const s = cell[0] + n + (cell[1] + n) * width;
          plate[s] = c.plate;
          cont[s] = c.continent ? 1 : 0;
          elev[s] = c.elevation;
          thick[s] = c.crustKm;
          if (c.cause === CAUSE_UNDER_CONTINENT || c.cause === CAUSE_UNDER_SEA_FLOOR) {
            fromSlab[s] = c.squeeze;
            if (c.squeeze > TRENCH_MARK) overSlab[s] = 1;
          }
          slots.push(s);
          rock += c.crustKm / CRUST_KM_PER_HEIGHT + c.sediment / SEDIMENT_METRES;
          crustSum += c.crustKm / CRUST_KM_PER_HEIGHT;
          if (c.continent) landSed += c.sediment / SEDIMENT_METRES;
          else seaSed += c.sediment / SEDIMENT_METRES;
          volc += c.volcanic / LAND_METRES;
          if (!c.land) {
            sea++;
            depth -= c.elevation;
            if (c.elevation > -200) shallow++;
          }
          if (!c.continent) oldest = Math.max(oldest, c.age);
          if (c.elevation > 3000) {
            const kind =
              c.squeeze < 0.05
                ? 0
                : c.cause === CAUSE_COLLISION
                  ? 1
                  : c.cause === CAUSE_UNDER_CONTINENT || c.cause === CAUSE_UNDER_SEA_FLOOR
                    ? 2
                    : 3;
            highBy[kind]++;
            highCrust[kind] += c.crustKm;
            highSqueeze[kind] += c.squeeze;
          }
        });
        const cells = slots.length;
        const parent = new Int32Array(N);
        for (const s of slots) parent[s] = s;
        const find = (a: number) => {
          while (parent[a] !== a) {
            parent[a] = parent[parent[a]];
            a = parent[a];
          }
          return a;
        };
        const cparent = new Int32Array(N);
        for (const s of slots) cparent[s] = s;
        const cfind = (a: number) => {
          while (cparent[a] !== a) {
            cparent[a] = cparent[cparent[a]];
            a = cparent[a];
          }
          return a;
        };
        let edge = 0,
          coast = 0,
          contCells = 0,
          high = 0,
          rim = 0;
        const hs: number[] = [];
        const areas = new Map<number, number>();
        for (const s of slots) {
          const i = (s % width) - n,
            j = Math.floor(s / width) - n;
          const k = hexNeighbors(i, j, LEVEL, out);
          let other = 0,
            seaN = 0,
            low = 0;
          for (let m = 0; m < k; m++) {
            hexCanonical(out[m * 2], out[m * 2 + 1], LEVEL, can);
            const t = can[0] + n + (can[1] + n) * width;
            if (plate[t] === -2) continue;
            beside[s * 6 + m] = t;
            if (plate[t] !== plate[s]) other++;
            else {
              const a = find(s),
                b = find(t);
              if (a !== b) parent[a] = b;
            }
            if (!cont[t]) seaN++;
            else if (cont[s]) {
              const a = cfind(s),
                b = cfind(t);
              if (a !== b) cparent[a] = b;
            }
            if (elev[t] < 2000) low++;
          }
          if (other) edge++;
          areas.set(plate[s], (areas.get(plate[s]) ?? 0) + 1);
          if (cont[s]) {
            contCells++;
            if (seaN) coast++;
          }
          if (elev[s] > 0) hs.push(elev[s]);
          if (elev[s] >= 2000) {
            high++;
            if (low) rim++;
          }
        }
        const comp = new Map<number, number>();
        for (const s of slots) {
          const r = find(s);
          comp.set(r, (comp.get(r) ?? 0) + 1);
        }
        const biggestOf = new Map<number, number>();
        for (const [r, size] of comp) {
          const p = plate[r];
          biggestOf.set(p, Math.max(biggestOf.get(p) ?? 0, size));
        }
        let stray = 0;
        for (const [r, size] of comp) if (size < (biggestOf.get(plate[r]) ?? 0)) stray += size;
        const ccomp = new Map<number, number>();
        for (const s of slots)
          if (cont[s]) {
            const r = cfind(s);
            ccomp.set(r, (ccomp.get(r) ?? 0) + 1);
          }
        const csizes = [...ccomp.values()].sort((a, b) => b - a);
        const sizes = [...areas.values()].sort((a, b) => b - a);
        hs.sort((a, b) => a - b);
        const q = (p: number) => hs[Math.floor(p * (hs.length - 1))] ?? 0;
        if (T === 0) {
          cont0 = contCells;
          rock0 = rock;
        }
        const sp = [...planet.status().plateSpeedsCmPerYear].sort((a, b) => a - b);
        const row = `${String(T).padStart(5)} | ${sizes.length} | ${((100 * sizes[0]) / cells).toFixed(0)} | ${sizes.filter((a) => a < cells * 0.005).length} | ${((100 * edge) / cells).toFixed(1)} | ${comp.size} | ${((100 * stray) / cells).toFixed(2)} | ${csizes.filter((a) => a > cells * 0.001).length} | ${((100 * (csizes[0] ?? 0)) / cells).toFixed(0)} | ${((100 * contCells) / cont0).toFixed(0)} | ${((100 * coast) / contCells).toFixed(0)} | ${((100 * hs.length) / cells).toFixed(0)} | ${q(0.5).toFixed(0)} | ${q(0.9).toFixed(0)} | ${q(0.99).toFixed(0)} | ${q(1).toFixed(0)} | ${((100 * hs.filter((h) => h > 3000).length) / Math.max(hs.length, 1)).toFixed(1)} | ${((snap.cellKm * high) / Math.max(rim, 1)).toFixed(0)} | ${(depth / sea).toFixed(0)} | ${((100 * shallow) / sea).toFixed(1)} | ${oldest.toFixed(0)} | ${((100 * (rock + planet.status().inTransit)) / rock0).toFixed(1)} | ${(sp[Math.floor(sp.length / 2)] ?? 0).toFixed(1)}/${(sp[sp.length - 1] ?? 0).toFixed(1)} | ${rate.toFixed(0)}`;
        say(row);
        {
          const acc = planet.status().accounts;
          const pc = (v: number) => ((100 * v) / rock0).toFixed(1);
          const dr = [...planet.status().plateDriftsCmPerYear].sort((a, b) => a - b);
          say(
            `        of the starting rock: crust ${pc(crustSum)}%, sediment on continents ${pc(landSed)}%, on sea floor ${pc(seaSed)}%, volcanic ${pc(volc)}%; accounts: collisions ${pc(acc.crust)}%, rivers ${pc(acc.rivers)}%, arcs ${pc(acc.arcs)}%; plates merged so far: ${planet.status().welds}; mantle drift under the plates med/max cm/yr: ${(dr[Math.floor(dr.length / 2)] ?? 0).toFixed(1)}/${(dr[dr.length - 1] ?? 0).toFixed(1)}`,
          );
        }
        // Trenches: the edge cells of a plate that has a slab going under
        // it, and how far each is, across its own plate, from continent.
        {
          const far = new Int32Array(N).fill(-1);
          const queue = new Int32Array(cells);
          let head = 0,
            tail = 0;
          // A continent proper: island arcs are thick crust too, and stand at every trench.
          const proper = (s: number) => cont[s] === 1 && (ccomp.get(cfind(s)) ?? 0) > cells * 0.001;
          for (const s of slots) {
            if (!proper(s)) continue;
            far[s] = 0;
            queue[tail++] = s;
            // The margin over a slab, where its arc should stand.
            if (fromSlab[s] > 0.3 && fromSlab[s] < 0.5) {
              arc.cells++;
              arc.height += elev[s];
              arc.highest = Math.max(arc.highest, elev[s]);
              if (elev[s] > 1500) arc.high++;
              if (elev[s] < -2000) arc.deep++;
              else if (elev[s] < -400) arc.drowned++;
            }
          }
          while (head < tail) {
            const s = queue[head++];
            for (let m = 0; m < 6; m++) {
              const t = beside[s * 6 + m];
              if (t < 0 || far[t] >= 0 || plate[t] !== plate[s]) continue;
              far[t] = far[s] + 1;
              queue[tail++] = t;
            }
          }
          const reach: number[] = [];
          let trench = 0,
            margin = 0,
            none = 0;
          for (const s of slots) {
            if (!overSlab[s]) continue;
            let edge_ = false;
            for (let m = 0; m < 6; m++) {
              const t = beside[s * 6 + m];
              if (t >= 0 && plate[t] !== plate[s]) edge_ = true;
            }
            if (!edge_) continue;
            trench++;
            if (far[s] === 0) margin++;
            if (far[s] < 0) none++;
            else reach.push(far[s] * snap.cellKm);
          }
          reach.sort((a, b) => a - b);
          // How much of the continents is thin crust standing under water.
          {
            const THICK = [25, 32, 45];
            const by = [0, 0, 0, 0];
            const wet = [0, 0, 0, 0];
            for (const s of slots) {
              if (!cont[s]) continue;
              const k = THICK.findIndex((km) => thick[s] < km);
              const band = k < 0 ? THICK.length : k;
              by[band]++;
              if (elev[s] < -200) wet[band]++;
            }
            say(
              `        continent by crust thickness, % of all continent (of which deeper than 200 m): ${[
                "under 25 km",
                "25 to 32",
                "32 to 45",
                "over 45",
              ]
                .map(
                  (name, k) =>
                    `${name} ${((100 * by[k]) / Math.max(contCells, 1)).toFixed(0)} (${((100 * wet[k]) / Math.max(contCells, 1)).toFixed(0)})`,
                )
                .join("; ")}`,
            );
          }
          // What lies inland of a trench that has continent at it, ring by ring.
          {
            const RINGS = [50, 100, 150, 200, 300, 400];
            const inland = new Int32Array(N).fill(-1);
            let h = 0,
              t = 0;
            for (const s of slots) {
              if (!overSlab[s] || far[s] !== 0) continue;
              let edge_ = false;
              for (let m = 0; m < 6; m++) {
                const u = beside[s * 6 + m];
                if (u >= 0 && plate[u] !== plate[s]) edge_ = true;
              }
              if (!edge_) continue;
              inland[s] = 0;
              queue[t++] = s;
            }
            const rings = RINGS.map(() => ({ n: 0, cont: 0, h: 0, km: 0, sq: 0 }));
            const most = RINGS[RINGS.length - 1] / snap.cellKm;
            while (h < t) {
              const s = queue[h++];
              const ring = rings[RINGS.findIndex((km) => inland[s] * snap.cellKm < km)];
              if (ring) {
                ring.n++;
                ring.cont += cont[s];
                ring.h += elev[s];
                ring.km += thick[s];
                ring.sq += fromSlab[s];
              }
              if (inland[s] >= most) continue;
              for (let m = 0; m < 6; m++) {
                const u = beside[s * 6 + m];
                if (u < 0 || inland[u] >= 0 || plate[u] !== plate[s]) continue;
                inland[u] = inland[s] + 1;
                queue[t++] = u;
              }
            }
            say(
              `        inland of trenches with continent at them (to km: continent %, height m, crust km, slab squeeze): ${rings
                .map(
                  (r, k) =>
                    `${RINGS[k]}: ${((100 * r.cont) / Math.max(r.n, 1)).toFixed(0)}%, ${(r.h / Math.max(r.n, 1)).toFixed(0)}, ${(r.km / Math.max(r.n, 1)).toFixed(0)}, ${(r.sq / Math.max(r.n, 1)).toFixed(2)}`,
                )
                .join("; ")}`,
            );
          }
          say(
            `        continent in the arc's band over a slab: ${((100 * arc.cells) / Math.max(hs.length, 1)).toFixed(2)}% of land, mean ${(arc.height / Math.max(arc.cells, 1)).toFixed(0)} m, highest ${arc.highest.toFixed(0)} m, above 1,500 m ${((100 * arc.high) / Math.max(arc.cells, 1)).toFixed(0)}%, 400 to 2,000 m under water ${((100 * arc.drowned) / Math.max(arc.cells, 1)).toFixed(0)}%, deeper ${((100 * arc.deep) / Math.max(arc.cells, 1)).toFixed(0)}%`,
          );
          const within = (km: number) =>
            ((100 * reach.filter((d) => d <= km).length) / Math.max(trench, 1)).toFixed(1);
          say(
            `        trenches: ${((trench * snap.cellKm) / 1000).toFixed(1)} thousand km; continent on the plate above at the trench ${((100 * margin) / Math.max(trench, 1)).toFixed(1)}%, within 100 km ${within(100)}%, 300 km ${within(300)}%, 1,000 km ${within(1000)}%; none on that plate ${((100 * none) / Math.max(trench, 1)).toFixed(0)}%; median ${(reach[Math.floor(reach.length / 2)] ?? 0).toFixed(0)} km`,
          );
        }
        const cells_ = row.split("|").map((cell_) => Number.parseFloat(cell_));
        if (T >= END / 2) late.push(cells_);
        say(
          `        land above 3 km, % of land (mean crust km, mean squeeze): ${[
            "unsqueezed",
            "collision",
            "over a slab",
            "other",
          ]
            .map(
              (name, k) =>
                `${name} ${((100 * highBy[k]) / Math.max(hs.length, 1)).toFixed(2)} (${(highCrust[k] / Math.max(highBy[k], 1)).toFixed(0)}, ${(highSqueeze[k] / Math.max(highBy[k], 1)).toFixed(2)})`,
            )
            .join("; ")}`,
        );
        if (T + EVERY > END) {
          for (const [name, low, high, column, swings] of ACCEPT) {
            const mean = late.reduce((sum, cells) => sum + cells[column + 1], 0) / late.length;
            const value = swings ? Math.round(mean * 100) / 100 : cells_[column + 1];
            say(
              `   ${value >= low && value <= high ? "ok" : "XX"} ${name}${swings ? `, mean of ${late.length} readings` : ""}: ${value} [${low} to ${high}]`,
            );
          }
        }
        if (T % (EVERY * 2) === 0 && T > 0) {
          await photo("plates", `seed ${seed}, ${T} Myr, plates`);
          await photo("elevation", `seed ${seed}, ${T} Myr, height`);
          await photo("mantle", `seed ${seed}, ${T} Myr, mantle heat`);
          await photo("lithology", `seed ${seed}, ${T} Myr, rock types`);
        }
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    say("\nDONE");
    W.result = pre.textContent ?? "";
  }

  let running: Promise<void> | null = null;
  const start = () => {
    if (running) return running;
    button.disabled = true;
    running = main().catch((error) => say(`ERROR ${error?.stack || error}`));
    return running;
  };
  button.addEventListener("click", start);
  return {
    start,
    text: () => pre.textContent ?? "",
    dispose() {
      state.disposed = true;
      sim?.dispose();
      renderer?.dispose();
      root.remove();
    },
  };
}
