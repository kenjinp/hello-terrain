"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import { FpsDebug } from "@/components/FpsDebug";
import {
  TECTONICS_MAX_LEVEL,
  TECTONICS_VIEWS,
  createTectonics,
  defaultClimatePasses,
  type TectonicsStage,
  type TectonicsView,
} from "@/examples/hex/hexTectonics";
import { SurfaceFlyCamera } from "@/examples/terrain/SurfaceFlyCamera";
import { SurfaceOrbitCamera } from "@/examples/terrain/SurfaceOrbitCamera";
import { SurfaceWalkCamera } from "@/examples/terrain/SurfaceWalkCamera";
import {
  EARTH_ELEVATION_SCALE,
  EARTH_RADIUS,
  createTectonicEarthColor,
  createTectonicEarthElevation,
} from "@/examples/terrain/tectonicEarth";
import { DEBUG_MONO_FONT } from "@/lib/debug-overlay";
import { hexCellCount } from "@hello-terrain/hex";
import { Terrain, useTerrain } from "@hello-terrain/react";
import {
  createCubeSphereTopology,
  quadtreeUpdate,
  type LodCriteria,
  type UpdateParams,
} from "@hello-terrain/three";
import { Canvas, useThree } from "@react-three/fiber";
import { button, folder, useControls, useCreateStore } from "leva";
import { useEffect, useMemo, useRef, useState } from "react";
import { uniform } from "three/tsl";
import * as THREE from "three/webgpu";

type LevaStore = ReturnType<typeof useCreateStore>;
type CameraMode = "orbit" | "fly" | "walk";
const CAMERA_MODES: CameraMode[] = ["orbit", "fly", "walk"];
const CAMERA_HINTS: Record<CameraMode, string> = {
  orbit: "drag to turn, scroll to zoom",
  fly: "click to grab the mouse · WASD · Space/C up/down · Shift boost",
  walk: "click to grab the mouse · WASD · Shift run",
};

const VIEW_OPTIONS = ["terrain", ...TECTONICS_VIEWS] as const;
type View = (typeof VIEW_OPTIONS)[number];

type Report = {
  level: number;
  stages: TectonicsStage[];
  current: string | null;
};

const formatMs = (ms: number) => (ms >= 100 ? `${Math.round(ms)}` : ms.toFixed(1));
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function Hud({
  mode,
  onMode,
  report,
}: {
  mode: CameraMode;
  onMode: (mode: CameraMode) => void;
  report: Report | null;
}) {
  const { showUI, isFullscreen } = useExamplesCanvas();
  const root = useRef<HTMLDivElement>(null);

  // V cycles the camera, with the same focus guard as the other example hotkeys.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.key !== "v" && event.key !== "V") || event.repeat) return;
      const container = root.current?.closest<HTMLElement>('[tabindex="0"]');
      if (!(container?.contains(document.activeElement) ?? false) && !isFullscreen) return;
      event.preventDefault();
      onMode(CAMERA_MODES[(CAMERA_MODES.indexOf(mode) + 1) % CAMERA_MODES.length]);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreen, mode, onMode]);

  const surface = "bg-black/55 border border-white/10 backdrop-blur-sm rounded-md";
  const total = report ? report.stages.reduce((sum, stage) => sum + stage.ms, 0) : 0;
  const cellKm = report
    ? (Math.sqrt((4 * Math.PI) / hexCellCount(report.level)) * EARTH_RADIUS) / 1000
    : 0;

  return (
    <div
      ref={root}
      className={`absolute z-10 top-12 left-2 md:top-16 md:left-4 flex w-64 flex-col gap-1.5 text-[11px] leading-5 transition-opacity ${
        showUI ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
      style={{ fontFamily: DEBUG_MONO_FONT }}
    >
      <div className={`${surface} p-1.5`}>
        <div className="grid grid-cols-3 gap-1">
          {CAMERA_MODES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onMode(name)}
              className={`rounded px-1.5 py-1 capitalize transition-colors ${
                mode === name
                  ? "bg-white/90 text-black"
                  : "bg-white/10 text-white/85 hover:bg-white/20"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="mt-1 leading-4 text-white/55">{CAMERA_HINTS[mode]} · V switches</p>
      </div>

      {report && (
        <div className={`${surface} pointer-events-none select-none px-2 py-1.5`}>
          <div className="text-white/50">
            simulation level {report.level} · cells {cellKm.toFixed(0)} km apart
          </div>
          {report.current ? (
            <div className="text-white/80">{report.current}…</div>
          ) : (
            <div className="text-white/80">simulated in {formatMs(total)} ms</div>
          )}
        </div>
      )}
    </div>
  );
}

function Earth({
  store,
  mode,
  seed,
  onNewPlanet,
  onReport,
}: {
  store: LevaStore;
  mode: CameraMode;
  seed: number;
  onNewPlanet: () => void;
  onReport: (report: Report | null) => void;
}) {
  const renderer = useThree((state) => state.renderer) as unknown as THREE.WebGPURenderer;
  const controls = useControls(
    "Tectonic Earth",
    {
      "new planet": button(onNewPlanet),
      view: { value: "terrain" as View, options: [...VIEW_OPTIONS] },
      simulation: folder({
        level: { value: 8, min: 5, max: TECTONICS_MAX_LEVEL, step: 1 },
        plates: { value: 22, min: 2, max: 64, step: 1 },
        oceanic: { value: 0.62, min: 0, max: 1, step: 0.02, label: "oceanic plates" },
        roughness: { value: 0.5, min: 0, max: 1, step: 0.05, label: "ragged borders" },
      }),
      relief: folder({
        mountainHeight: { value: 7000, min: 0, max: 12000, step: 250, label: "mountains (m)" },
        beltWidthKm: { value: 450, min: 100, max: 1500, step: 50, label: "belt width (km)" },
        hillHeight: { value: 500, min: 0, max: 3000, step: 50, label: "hills (m)" },
      }),
      terrain: folder(
        {
          // float32 positions at Earth's radius resolve about half a metre, so
          // level 14 (about 14 m between vertices) is as fine as is useful.
          maxLevel: { value: 14, min: 6, max: 16, step: 1 },
          maxNodes: { value: 1024, min: 128, max: 2048, step: 1 },
          innerTileSegments: { value: 45, options: [13, 29, 45, 61], label: "tile segments" },
          skirtScale: { value: 2000, min: 0, max: 20_000, step: 100 },
          distanceFactor: { value: 3, min: 0.5, max: 8, step: 0.1 },
          wireframe: { value: false },
        },
        { collapsed: true },
      ),
    },
    { store },
    [onNewPlanet],
  );

  const tectonics = useMemo(() => createTectonics(controls.level), [controls.level]);
  // Bumped when a simulation finishes: the terrain is rebuilt from the new data.
  const [generation, setGeneration] = useState(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    const level = tectonics.level;
    const run = chain.current.then(async () => {
      if (cancelled) return;
      onReport({ level, stages: [], current: "plates" });
      await tectonics.generate(
        renderer,
        {
          plates: controls.plates,
          oceanic: controls.oceanic,
          roughness: controls.roughness,
          // The terrain adds its own noise; the simulation stays smooth.
          detail: 0.15,
          climatePasses: defaultClimatePasses(level),
          seed,
        },
        {
          cancelled: () => cancelled,
          pause: nextFrame,
          onStage: (stages, current) => {
            if (!cancelled) onReport({ level, stages: [...stages], current });
          },
        },
      );
      if (!cancelled) setGeneration((value) => value + 1);
    });
    chain.current = run.catch((error) => console.error("simulation failed", error));
    return () => {
      cancelled = true;
    };
  }, [tectonics, renderer, controls.plates, controls.oceanic, controls.roughness, seed, onReport]);

  useEffect(
    () => () => {
      chain.current = chain.current.then(() => tectonics.dispose());
    },
    [tectonics],
  );

  const simulationView = useMemo(() => uniform(0), []);
  simulationView.value = controls.view === "terrain" ? 0 : 1;
  useEffect(() => {
    if (controls.view !== "terrain") tectonics.setView(controls.view as TectonicsView);
  }, [tectonics, controls.view]);

  const topology = useMemo(() => createCubeSphereTopology({ radius: EARTH_RADIUS }), []);

  const elevation = useMemo(
    () =>
      createTectonicEarthElevation({
        tectonics,
        innerTileSegments: controls.innerTileSegments,
        beltWidthKm: controls.beltWidthKm,
        mountainHeight: controls.mountainHeight,
        hillHeight: controls.hillHeight,
        seed,
      }),
    // `generation` is here on purpose: new simulation data, new terrain.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      tectonics,
      generation,
      controls.innerTileSegments,
      controls.beltWidthKm,
      controls.mountainHeight,
      controls.hillHeight,
    ],
  );

  const colorNode = useMemo(
    () =>
      createTectonicEarthColor({
        tectonics,
        innerTileSegments: controls.innerTileSegments,
        skirtScale: controls.skirtScale,
        beltWidthKm: controls.beltWidthKm,
        mountainHeight: controls.mountainHeight,
        hillHeight: controls.hillHeight,
        seed,
        simulationView,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      tectonics,
      generation,
      controls.innerTileSegments,
      controls.skirtScale,
      controls.beltWidthKm,
      controls.mountainHeight,
      controls.hillHeight,
      simulationView,
    ],
  );

  const terrain = useTerrain({
    topology,
    radius: EARTH_RADIUS,
    maxLevel: controls.maxLevel,
    maxNodes: controls.maxNodes,
    innerTileSegments: controls.innerTileSegments,
    skirtScale: controls.skirtScale,
    elevationScale: EARTH_ELEVATION_SCALE,
    elevation,
  });

  const lod = useMemo<LodCriteria>(
    () => ({ mode: "distance", distanceFactor: controls.distanceFactor }),
    [controls.distanceFactor],
  );
  useEffect(() => {
    terrain.graph.set(quadtreeUpdate, (prev: UpdateParams) => ({ ...prev, ...lod }));
  }, [terrain.graph, lod]);

  const orbitStart = useMemo(
    () => new THREE.Vector3(1.6, 0.9, 1.6).multiplyScalar(EARTH_RADIUS),
    [],
  );

  if (generation === 0) return null;

  return (
    <>
      <Terrain terrain={terrain} maxNodes={controls.maxNodes} frustumCulled={false}>
        {({ positionNode }) => (
          <meshStandardNodeMaterial
            positionNode={positionNode}
            colorNode={colorNode}
            wireframe={controls.wireframe}
            metalness={0}
            roughness={0.95}
          />
        )}
      </Terrain>
      {mode === "orbit" && (
        <SurfaceOrbitCamera
          terrain={terrain}
          worldRadius={EARTH_RADIUS}
          surfaceClearance={5}
          defaultCameraPosition={orbitStart}
        />
      )}
      {mode === "fly" && <SurfaceFlyCamera terrain={terrain} worldRadius={EARTH_RADIUS} />}
      {mode === "walk" && <SurfaceWalkCamera terrain={terrain} worldRadius={EARTH_RADIUS} />}
    </>
  );
}

/**
 * An Earth-sized planet you can fly down to and walk on. A tectonic
 * simulation on the hex grid (see `hexTectonics.ts`) lays out continents,
 * oceans and plate boundaries; noise fills in everything finer, with
 * mountains where the simulation says the crust is under stress.
 */
export default function TectonicEarthScene() {
  const store = useCreateStore();
  const [mode, setMode] = useState<CameraMode>("orbit");
  const [seed, setSeed] = useState(11);
  const [report, setReport] = useState<Report | null>(null);
  const newPlanet = useMemo(() => () => setSeed((value) => value + 1), []);

  return (
    <ExamplesCanvas store={store}>
      <Hud mode={mode} onMode={setMode} report={report} />
      <div className="pointer-events-none absolute z-10 bottom-2 left-2 right-2 md:left-auto md:bottom-4 md:right-4 md:max-w-xs flex flex-col gap-1.5">
        <FpsDebug />
      </div>
      <Canvas
        className="touch-none relative left-0 top-0 h-full w-full"
        renderer={{ alpha: true, antialias: true, logarithmicDepthBuffer: true }}
        camera={{ near: 0.1, far: Number.MAX_SAFE_INTEGER }}
        dpr={[1, 1]}
        performance={{ min: 0.5 }}
      >
        <ambientLight intensity={0.12} />
        <directionalLight intensity={Math.PI} position={[1, 0.45, 0.6]} />
        <Earth store={store} mode={mode} seed={seed} onNewPlanet={newPlanet} onReport={setReport} />
      </Canvas>
    </ExamplesCanvas>
  );
}
