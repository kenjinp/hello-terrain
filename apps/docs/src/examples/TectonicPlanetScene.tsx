"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import {
  TECTONICS_MAX_LEVEL,
  TECTONICS_VIEWS,
  createTectonics,
  defaultClimatePasses,
  type TectonicsStage,
  type TectonicsView,
} from "@/examples/hex/hexTectonics";
import { DEBUG_MONO_FONT } from "@/lib/debug-overlay";
import { hexCellCount } from "@hello-terrain/hex";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { button, useControls, useCreateStore } from "leva";
import { useEffect, useMemo, useRef, useState } from "react";
import type { WebGPURenderer } from "three/webgpu";

type Report = {
  level: number;
  megabytes: number;
  stages: TectonicsStage[];
  current: string | null;
};

const formatMs = (ms: number) => (ms >= 100 ? `${Math.round(ms)}` : ms.toFixed(1));

function Hud({
  view,
  onView,
  report,
}: {
  view: TectonicsView;
  onView: (view: TectonicsView) => void;
  report: Report | null;
}) {
  const { showUI } = useExamplesCanvas();
  if (!showUI) return null;
  const surface = "bg-black/55 border border-white/10 backdrop-blur-sm rounded-md";
  const total = report ? report.stages.reduce((sum, stage) => sum + stage.ms, 0) : 0;

  return (
    <div
      className="absolute z-10 top-12 left-2 md:top-16 md:left-4 flex w-64 flex-col gap-1.5 text-[11px] leading-5"
      style={{ fontFamily: DEBUG_MONO_FONT }}
    >
      <div className={`${surface} grid grid-cols-2 gap-1 p-1.5`}>
        {TECTONICS_VIEWS.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => onView(name)}
            className={`rounded px-1.5 py-1 text-left capitalize transition-colors ${
              view === name
                ? "bg-white/90 text-black"
                : "bg-white/10 text-white/85 hover:bg-white/20"
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      {report && (
        <div className={`${surface} pointer-events-none select-none px-2 py-1.5`}>
          <div className="flex justify-between text-white/50">
            <span>
              level {report.level} · {hexCellCount(report.level).toLocaleString("en-US")} cells
            </span>
            <span>{report.megabytes.toFixed(0)} MB</span>
          </div>
          <table className="mt-1 w-full tabular-nums">
            <tbody className="text-white/90">
              {report.stages.map((stage) => (
                <tr key={stage.name}>
                  <td>{stage.name}</td>
                  <td className="text-right text-white/50">
                    {stage.steps === undefined ? "" : `${stage.steps} steps`}
                  </td>
                  <td className="w-16 text-right">{formatMs(stage.ms)} ms</td>
                </tr>
              ))}
              {report.current ? (
                <tr className="text-white/60">
                  <td colSpan={3}>{report.current}…</td>
                </tr>
              ) : (
                <tr className="text-white/60">
                  <td colSpan={2}>total</td>
                  <td className="text-right">{formatMs(total)} ms</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function Planet({
  level,
  plates,
  oceanic,
  roughness,
  detail,
  climate,
  seed,
  view,
  jitter,
  onReport,
}: {
  level: number;
  plates: number;
  oceanic: number;
  roughness: number;
  detail: number;
  climate: number;
  seed: number;
  view: TectonicsView;
  jitter: boolean;
  onReport: (report: Report | null) => void;
}) {
  const renderer = useThree((state) => state.renderer) as unknown as WebGPURenderer;
  const tectonics = useMemo(() => createTectonics(level), [level]);
  // Runs are chained: a new one starts only once the previous has let go.
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    tectonics.setView(view);
    tectonics.setJitter(jitter);
  }, [tectonics, view, jitter]);

  useEffect(() => {
    let cancelled = false;
    const megabytes = tectonics.bytes / (1024 * 1024);
    const run = chain.current.then(async () => {
      if (cancelled) return;
      onReport({ level, megabytes, stages: [], current: "plates" });
      await tectonics.generate(
        renderer,
        {
          plates,
          oceanic,
          roughness,
          detail,
          climatePasses: Math.round(defaultClimatePasses(level) * climate),
          seed,
        },
        {
          cancelled: () => cancelled,
          pause: nextFrame,
          onStage: (stages, current) => {
            if (!cancelled) onReport({ level, megabytes, stages: [...stages], current });
          },
        },
      );
    });
    chain.current = run.catch((error) => console.error("planet generation failed", error));
    return () => {
      cancelled = true;
    };
  }, [tectonics, renderer, level, plates, oceanic, roughness, detail, climate, seed, onReport]);

  // Free the GPU buffers once the last run on them has stopped.
  useEffect(
    () => () => {
      chain.current = chain.current.then(() => tectonics.dispose());
    },
    [tectonics],
  );

  return (
    <mesh key={level}>
      <sphereGeometry args={[1, 160, 80]} />
      <meshBasicNodeMaterial colorNode={tectonics.colorNode} />
    </mesh>
  );
}

/**
 * A planet with tectonic plates, mountains, winds, climate and biomes, after
 * Andy Gainey's "Procedural Planet Generation", generated in compute shaders
 * on the hex grid. See `hexTectonics.ts`.
 */
export default function TectonicPlanetScene() {
  const store = useCreateStore();
  const [view, setView] = useState<TectonicsView>("biomes");
  const [report, setReport] = useState<Report | null>(null);
  const [seed, setSeed] = useState(11);

  const controls = useControls(
    "Tectonic Planet",
    {
      "new planet": button(() => setSeed((value) => value + 1)),
      level: { value: 7, min: 4, max: TECTONICS_MAX_LEVEL, step: 1 },
      plates: { value: 18, min: 2, max: 64, step: 1 },
      oceanic: { value: 0.6, min: 0, max: 1, step: 0.05, label: "oceanic plates" },
      roughness: { value: 0.5, min: 0, max: 1, step: 0.05, label: "ragged borders" },
      detail: { value: 0.5, min: 0, max: 1, step: 0.05, label: "terrain noise" },
      climate: { value: 1, min: 0.25, max: 3, step: 0.25, label: "climate passes ×" },
      jitter: { value: true, label: "jitter cells" },
    },
    { store },
  );

  return (
    <ExamplesCanvas store={store}>
      <Hud view={view} onView={setView} report={report} />
      <Canvas
        className="touch-none relative left-0 top-0 h-full w-full"
        renderer={{ alpha: true, antialias: true }}
        camera={{ position: [2.5, -1.9, 1.5], up: [0, 0, 1], fov: 40, near: 0.01, far: 100 }}
        dpr={[1, 2]}
      >
        <Planet
          level={controls.level}
          plates={controls.plates}
          oceanic={controls.oceanic}
          roughness={controls.roughness}
          detail={controls.detail}
          climate={controls.climate}
          seed={seed}
          view={view}
          jitter={controls.jitter}
          onReport={setReport}
        />
        <OrbitControls makeDefault enablePan={false} minDistance={1.1} maxDistance={8} />
      </Canvas>
    </ExamplesCanvas>
  );
}
