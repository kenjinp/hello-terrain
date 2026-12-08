"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import {
  FLOOD_MAX_LEVEL,
  cpuFloodFill,
  createFloodFill,
  pickSeedSlots,
  runFloodFill,
} from "@/examples/hex/hexFloodFill";
import { DEBUG_MONO_FONT } from "@/lib/debug-overlay";
import { hexCellCount } from "@hello-terrain/hex";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useControls, useCreateStore } from "leva";
import { useEffect, useMemo, useState } from "react";
import type { WebGPURenderer } from "three/webgpu";

/** What the benchmark sweeps. Level 10 is 4.2 million cells. */
const BENCHMARK_LEVELS = [4, 6, 8, 10];
const BENCHMARK_SEEDS = [1, 10, 100, 1_000, 10_000];
const SEED_OPTIONS = [1, 3, 10, 30, 100, 1_000, 10_000, 100_000];

type Command = { kind: "watch" | "timed" | "benchmark"; id: number };

type RunStats = {
  level: number;
  seeds: number;
  steps: number;
  filled: number;
  peakFrontier: number;
  /** Null while an animated fill is still running. */
  ms: number | null;
  running: boolean;
  megabytes: number;
};

type BenchmarkRow = {
  level: number;
  seeds: number;
  steps: number;
  gpuMs: number;
  cpuMs: number | null;
  ok: boolean;
};

const formatCount = (value: number) => value.toLocaleString("en-US");
const formatMs = (ms: number) => (ms >= 100 ? `${Math.round(ms)}` : ms.toFixed(1));
const formatRate = (cells: number, ms: number) => `${(cells / ms / 1000).toFixed(1)} M/s`;

function Hud({
  stats,
  rows,
  busy,
  progress,
  onCommand,
}: {
  stats: RunStats | null;
  rows: BenchmarkRow[];
  busy: boolean;
  progress: string | null;
  onCommand: (kind: Command["kind"]) => void;
}) {
  const { showUI } = useExamplesCanvas();
  if (!showUI) return null;
  const surface = "bg-black/55 border border-white/10 backdrop-blur-sm rounded-md";
  const button =
    "rounded px-1.5 py-1 bg-white/10 text-white/85 hover:bg-white/20 disabled:opacity-40 disabled:hover:bg-white/10 transition-colors";
  const cells = stats ? hexCellCount(stats.level) : 0;

  return (
    <div
      className="absolute z-10 top-12 left-2 md:top-16 md:left-4 flex w-72 flex-col gap-1.5 text-[11px] leading-5"
      style={{ fontFamily: DEBUG_MONO_FONT }}
    >
      <div className={`${surface} grid grid-cols-3 gap-1 p-1.5`}>
        <button type="button" className={button} disabled={busy} onClick={() => onCommand("watch")}>
          Watch
        </button>
        <button type="button" className={button} disabled={busy} onClick={() => onCommand("timed")}>
          Time it
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => onCommand("benchmark")}
        >
          Benchmark
        </button>
      </div>

      <div className={`${surface} pointer-events-none select-none px-2 py-1.5`}>
        {stats ? (
          <div className="flex flex-col">
            <Row label="level">{stats.level}</Row>
            <Row label="cells">{formatCount(cells)}</Row>
            <Row label="seeds">{formatCount(stats.seeds)}</Row>
            <Row label="steps">{formatCount(stats.steps)}</Row>
            <Row label="filled">
              {formatCount(stats.filled)} ({((stats.filled / cells) * 100).toFixed(1)}%)
            </Row>
            <Row label="peak frontier">{formatCount(stats.peakFrontier)}</Row>
            <Row label="gpu memory">{stats.megabytes.toFixed(1)} MB</Row>
            <Row label="time">
              {stats.ms === null
                ? stats.running
                  ? "running"
                  : "—"
                : `${formatMs(stats.ms)} ms · ${formatRate(cells, stats.ms)}`}
            </Row>
          </div>
        ) : (
          <p className="leading-4 text-white/60">
            Watch animates one fill. Time it runs one as fast as it can. Benchmark sweeps levels and
            seed counts.
          </p>
        )}
      </div>

      {(rows.length > 0 || progress) && (
        <div className={`${surface} pointer-events-none select-none px-2 py-1.5`}>
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-white/50">
                <th className="text-left font-normal">lvl</th>
                <th className="text-right font-normal">seeds</th>
                <th className="text-right font-normal">steps</th>
                <th className="text-right font-normal">gpu ms</th>
                <th className="text-right font-normal">cpu ms</th>
              </tr>
            </thead>
            <tbody className="text-white/90">
              {rows.map((row) => (
                <tr key={`${row.level}-${row.seeds}`} className={row.ok ? "" : "text-red-300"}>
                  <td>{row.level}</td>
                  <td className="text-right">{formatCount(row.seeds)}</td>
                  <td className="text-right">{formatCount(row.steps)}</td>
                  <td className="text-right">{formatMs(row.gpuMs)}</td>
                  <td className="text-right">{row.cpuMs === null ? "—" : formatMs(row.cpuMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {progress && <p className="mt-1 leading-4 text-white/60">{progress}</p>}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-white/50">{label}</span>
      <span className="text-right text-white/90 tabular-nums">{children}</span>
    </div>
  );
}

/** Lets the browser paint and handle input between long synchronous chunks. */
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function FloodSphere({
  level,
  seeds,
  seed,
  stepsPerFrame,
  includeCpu,
  command,
  onStats,
  onRows,
  onBusy,
  onProgress,
}: {
  level: number;
  seeds: number;
  seed: number;
  stepsPerFrame: number;
  includeCpu: boolean;
  command: Command | null;
  onStats: (stats: RunStats | null) => void;
  onRows: (update: (rows: BenchmarkRow[]) => BenchmarkRow[]) => void;
  onBusy: (busy: boolean) => void;
  onProgress: (text: string | null) => void;
}) {
  const renderer = useThree((state) => state.renderer) as unknown as WebGPURenderer;

  // One set of GPU buffers per level, shown on the sphere.
  const fill = useMemo(() => createFloodFill(level), [level]);
  useEffect(() => () => fill.dispose(), [fill]);

  useEffect(() => onStats(null), [fill, onStats]);

  const megabytes = fill.bytes / (1024 * 1024);

  useEffect(() => {
    if (!command) return;
    let cancelled = false;
    const seedSlots = pickSeedSlots(level, seeds, seed);

    const watch = command.kind === "watch";
    if (!watch) onBusy(true);

    const run = async () => {
      if (watch) {
        // A few steps, one readback, one frame: the sphere shows every stage.
        fill.reset(seedSlots);
        fill.prime(renderer);
        for (;;) {
          fill.advance(renderer, stepsPerFrame);
          const progress = await fill.readProgress(renderer);
          if (cancelled) return;
          onStats({
            level,
            seeds: seedSlots.length,
            steps: progress.steps,
            filled: progress.filled,
            peakFrontier: progress.peakFrontier,
            ms: null,
            running: !progress.done,
            megabytes,
          });
          if (progress.done) return;
          await nextFrame();
          if (cancelled) return;
        }
      }
      if (command.kind === "timed") {
        const result = await runFloodFill(renderer, fill, seedSlots);
        if (cancelled) return;
        onStats({
          level,
          seeds: seedSlots.length,
          steps: result.steps,
          filled: result.filled,
          peakFrontier: result.peakFrontier,
          ms: result.truncated ? null : result.ms,
          running: false,
          megabytes,
        });
        return;
      }

      // Benchmark: every level against every seed count, each on fresh buffers.
      onRows(() => []);
      for (const benchLevel of BENCHMARK_LEVELS) {
        const benchFill = createFloodFill(benchLevel);
        try {
          for (const benchSeeds of BENCHMARK_SEEDS) {
            if (benchSeeds > hexCellCount(benchLevel)) continue;
            onProgress(`level ${benchLevel}, ${formatCount(benchSeeds)} seeds…`);
            await nextFrame();
            if (cancelled) return;
            const slots = pickSeedSlots(benchLevel, benchSeeds, seed);
            const gpu = await runFloodFill(renderer, benchFill, slots);
            let cpuMs: number | null = null;
            if (includeCpu) {
              await nextFrame();
              cpuMs = cpuFloodFill(benchLevel, slots).ms;
            }
            if (cancelled) return;
            const ok = !gpu.truncated && gpu.filled === hexCellCount(benchLevel);
            onRows((rows) => [
              ...rows,
              {
                level: benchLevel,
                seeds: slots.length,
                steps: gpu.steps,
                gpuMs: gpu.ms,
                cpuMs,
                ok,
              },
            ]);
          }
        } finally {
          benchFill.dispose();
        }
      }
    };

    run()
      .catch((error) => console.error("flood fill failed", error))
      .finally(() => {
        if (cancelled || watch) return;
        onProgress(null);
        onBusy(false);
      });

    return () => {
      cancelled = true;
      if (watch) return;
      onProgress(null);
      onBusy(false);
    };
    // Controls are read when a button is pressed, not when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);

  return (
    <mesh key={level}>
      <sphereGeometry args={[1, 160, 80]} />
      <meshBasicNodeMaterial colorNode={fill.colorNode} />
    </mesh>
  );
}

/**
 * GPU flood fill over the hex grid: seeds grow one ring of cells per step
 * until the sphere is covered. The compute shader finds neighbours with
 * `hexNeighbor` instead of a baked neighbour table. See `hexFloodFill.ts`.
 */
export default function HexFloodFillScene() {
  const store = useCreateStore();
  const [command, setCommand] = useState<Command | null>(null);
  const [stats, setStats] = useState<RunStats | null>(null);
  const [rows, setRows] = useState<BenchmarkRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  const controls = useControls(
    "Flood Fill",
    {
      level: { value: 7, min: 3, max: FLOOD_MAX_LEVEL, step: 1 },
      seeds: { value: 30, options: SEED_OPTIONS },
      seed: { value: 7, min: 1, max: 999, step: 1, label: "random seed" },
      stepsPerFrame: { value: 1, min: 1, max: 32, step: 1, label: "steps / frame" },
      includeCpu: { value: true, label: "benchmark CPU too" },
    },
    { store },
  );

  return (
    <ExamplesCanvas store={store}>
      <Hud
        stats={stats}
        rows={rows}
        busy={busy}
        progress={progress}
        onCommand={(kind) => setCommand((previous) => ({ kind, id: (previous?.id ?? 0) + 1 }))}
      />
      <Canvas
        className="touch-none relative left-0 top-0 h-full w-full"
        renderer={{ alpha: true, antialias: true }}
        camera={{ position: [2.5, -1.9, 1.5], up: [0, 0, 1], fov: 40, near: 0.01, far: 100 }}
        dpr={[1, 2]}
      >
        <FloodSphere
          level={controls.level}
          seeds={controls.seeds}
          seed={controls.seed}
          stepsPerFrame={controls.stepsPerFrame}
          includeCpu={controls.includeCpu}
          command={command}
          onStats={setStats}
          onRows={setRows}
          onBusy={setBusy}
          onProgress={setProgress}
        />
        <OrbitControls makeDefault enablePan={false} minDistance={1.1} maxDistance={8} />
      </Canvas>
    </ExamplesCanvas>
  );
}
