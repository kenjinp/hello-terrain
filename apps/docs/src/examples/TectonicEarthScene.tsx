"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import { FpsDebug } from "@/components/FpsDebug";
import {
  DEFAULT_PARAMS,
  PLATE_SIM_VIEWS,
  createPlateSim,
  type PlateSimStatus,
  type PlateSimView,
} from "@/examples/hex/plateSim";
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
import * as THREE from "three/webgpu";

type LevaStore = ReturnType<typeof useCreateStore>;
type CameraMode = "orbit" | "fly" | "walk";
const CAMERA_MODES: CameraMode[] = ["orbit", "fly", "walk"];
const CAMERA_HINTS: Record<CameraMode, string> = {
  orbit: "drag to turn, scroll to zoom",
  fly: "click to grab the mouse · WASD · Space/C up/down · Shift boost",
  walk: "click to grab the mouse · WASD · Shift run",
};

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function Hud({
  running,
  onRunning,
  mode,
  onMode,
  view,
  onView,
  status,
}: {
  running: boolean;
  onRunning: (running: boolean) => void;
  mode: CameraMode;
  onMode: (mode: CameraMode) => void;
  view: PlateSimView;
  onView: (view: PlateSimView) => void;
  status: PlateSimStatus | null;
}) {
  const { showUI, isFullscreen } = useExamplesCanvas();
  const root = useRef<HTMLDivElement>(null);

  // V cycles the camera, with the same focus guard as the other example hotkeys.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.key !== "v" && event.key !== "V") || event.repeat || running) return;
      const container = root.current?.closest<HTMLElement>('[tabindex="0"]');
      if (!(container?.contains(document.activeElement) ?? false) && !isFullscreen) return;
      event.preventDefault();
      onMode(CAMERA_MODES[(CAMERA_MODES.indexOf(mode) + 1) % CAMERA_MODES.length]);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreen, mode, onMode, running]);

  const surface = "bg-black/55 border border-white/10 backdrop-blur-sm rounded-md";
  const choice = (active: boolean) =>
    `rounded px-1.5 py-1 capitalize transition-colors ${
      active ? "bg-white/90 text-black" : "bg-white/10 text-white/85 hover:bg-white/20"
    }`;

  return (
    <div
      ref={root}
      className={`absolute z-10 top-12 left-2 md:top-16 md:left-4 flex w-64 flex-col gap-1.5 text-[11px] leading-5 transition-opacity ${
        showUI ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
      style={{ fontFamily: DEBUG_MONO_FONT }}
    >
      <button
        type="button"
        onClick={() => onRunning(!running)}
        className={`${surface} px-2 py-1.5 text-left text-[12px] text-white/90 transition-colors hover:bg-black/70`}
      >
        {running ? "❚❚ Stop and build terrain" : "▶ Resume the plates"}
        <span className="block text-[11px] leading-4 text-white/45">
          {running
            ? "the plates are moving; this is the simulation's map"
            : "the plates are stopped; this is terrain you can fly down to"}
        </span>
      </button>

      {running ? (
        <div className={`${surface} grid grid-cols-3 gap-1 p-1.5`}>
          {PLATE_SIM_VIEWS.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onView(name)}
              className={choice(view === name)}
            >
              {name}
            </button>
          ))}
        </div>
      ) : (
        <div className={`${surface} p-1.5`}>
          <div className="grid grid-cols-3 gap-1">
            {CAMERA_MODES.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => onMode(name)}
                className={choice(mode === name)}
              >
                {name}
              </button>
            ))}
          </div>
          <p className="mt-1 leading-4 text-white/55">{CAMERA_HINTS[mode]} · V switches</p>
        </div>
      )}

      {status && (
        <div className={`${surface} pointer-events-none select-none px-2 py-1.5 tabular-nums`}>
          <div className="flex justify-between">
            <span className="text-white/50">time</span>
            <span className="text-white/90">
              {Math.round(status.time).toLocaleString("en-US")} million years
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">plates</span>
            <span className="text-white/90">{status.plates}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/50">continent</span>
            <span className="text-white/90">{(status.land * 100).toFixed(0)}% of the surface</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Earth({
  store,
  running,
  mode,
  view,
  seed,
  onNewPlanet,
  onStatus,
}: {
  store: LevaStore;
  running: boolean;
  mode: CameraMode;
  view: PlateSimView;
  seed: number;
  onNewPlanet: () => void;
  onStatus: (status: PlateSimStatus | null) => void;
}) {
  const renderer = useThree((state) => state.renderer) as unknown as THREE.WebGPURenderer;
  const controls = useControls(
    "Tectonic Earth",
    {
      "new planet": button(onNewPlanet),
      simulation: folder({
        speed: { value: 8, min: 0.5, max: 60, step: 0.5, label: "million years / s" },
        level: { value: 8, min: 5, max: 9, step: 1 },
        plates: { value: 10, min: 2, max: 32, step: 1 },
        land: { value: 0.3, min: 0.05, max: 0.7, step: 0.05, label: "starting continent" },
        mountainRate: {
          value: DEFAULT_PARAMS.mountainRate,
          min: 0,
          max: 0.3,
          step: 0.005,
          label: "mountain building",
        },
        erosionRate: {
          value: DEFAULT_PARAMS.erosionRate,
          min: 0,
          max: 0.03,
          step: 0.0005,
          label: "erosion",
        },
        hotspots: { value: DEFAULT_PARAMS.hotspots, min: 0, max: 12, step: 1 },
      }),
      relief: folder({
        ridgeHeight: { value: 2500, min: 0, max: 6000, step: 100, label: "ridges (m)" },
        hillHeight: { value: 500, min: 0, max: 3000, step: 50, label: "hills (m)" },
      }),
      terrain: folder(
        {
          // float32 positions at Earth's radius resolve about half a metre, so
          // level 14 (about 14 m between vertices) is as fine as is useful.
          maxLevel: { value: 14, min: 6, max: 16, step: 1 },
          // Close to the ground this planet needs about 1,100 quadtree nodes.
          // With fewer, whichever tiles are refined last are left coarse.
          maxNodes: { value: 2048, min: 128, max: 4096, step: 1 },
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

  const sim = useMemo(() => createPlateSim(controls.level), [controls.level]);
  useEffect(() => () => sim.dispose(), [sim]);
  useEffect(() => {
    sim.setView(view);
  }, [sim, view]);
  useEffect(() => {
    sim.setParams({
      mountainRate: controls.mountainRate,
      erosionRate: controls.erosionRate,
      hotspots: controls.hotspots,
    });
  }, [sim, controls.mountainRate, controls.erosionRate, controls.hotspots]);

  // Read every frame by the loop below, so changing them does not restart it.
  const live = useRef({ speed: controls.speed, running });
  live.current = { speed: controls.speed, running };

  useEffect(() => {
    let cancelled = false;
    sim.reset({ plates: controls.plates, land: controls.land, seed });
    const run = async () => {
      let last = performance.now();
      let frame = 0;
      let reportedAt = 0;
      for (;;) {
        await nextFrame();
        if (cancelled) return;
        const now = performance.now();
        // A tab left in the background must not come back and leap ahead.
        const seconds = Math.min((now - last) / 1000, 0.1);
        last = now;
        if (!live.current.running) continue;
        await sim.advance(renderer, seconds * live.current.speed);
        if (cancelled) return;
        frame++;
        if (frame % 12 === 0) {
          await sim.reorganise(renderer);
          if (cancelled) return;
        }
        if (now - reportedAt > 250) {
          reportedAt = now;
          onStatus(sim.status());
        }
      }
    };
    run().catch((error) => console.error("plate simulation failed", error));
    return () => {
      cancelled = true;
    };
  }, [sim, renderer, controls.plates, controls.land, seed, onStatus]);

  // Each time the plates are stopped the terrain is rebuilt from the planet
  // as it now stands.
  const [snapshot, setSnapshot] = useState(0);
  useEffect(() => {
    if (!running) setSnapshot((value) => value + 1);
  }, [running, sim, seed]);

  const topology = useMemo(() => createCubeSphereTopology({ radius: EARTH_RADIUS }), []);
  const relief = useMemo(
    () => ({
      sim,
      innerTileSegments: controls.innerTileSegments,
      ridgeHeight: controls.ridgeHeight,
      hillHeight: controls.hillHeight,
      seed,
    }),
    // `snapshot` is here on purpose: a new snapshot means new terrain.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sim, snapshot, seed, controls.innerTileSegments, controls.ridgeHeight, controls.hillHeight],
  );
  const elevation = useMemo(() => createTectonicEarthElevation(relief), [relief]);
  const colorNode = useMemo(
    () => createTectonicEarthColor({ ...relief, skirtScale: controls.skirtScale }),
    [relief, controls.skirtScale],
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
  // The simulation's map is only something to look at from orbit.
  const camera = running ? "orbit" : mode;
  const ground = running ? undefined : terrain;

  return (
    <>
      {running ? (
        // The simulation keeps its poles on z; the terrain keeps north on y.
        <mesh scale={EARTH_RADIUS} rotation={[-Math.PI / 2, 0, 0]}>
          <sphereGeometry args={[1, 192, 96]} />
          <meshBasicNodeMaterial colorNode={sim.colorNode} />
        </mesh>
      ) : (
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
      )}
      {camera === "orbit" && (
        <SurfaceOrbitCamera
          terrain={ground}
          worldRadius={EARTH_RADIUS}
          surfaceClearance={5}
          defaultCameraPosition={orbitStart}
        />
      )}
      {camera === "fly" && <SurfaceFlyCamera terrain={ground} worldRadius={EARTH_RADIUS} />}
      {camera === "walk" && <SurfaceWalkCamera terrain={ground} worldRadius={EARTH_RADIUS} />}
    </>
  );
}

/**
 * An Earth-sized planet whose terrain is made by live plate tectonics. Run
 * the plates, stop them, and the planet as it stands becomes ground you can
 * fly down to and walk on. See `hex/plateSim/` and `terrain/tectonicEarth.ts`.
 */
export default function TectonicEarthScene() {
  const store = useCreateStore();
  const [running, setRunning] = useState(true);
  const [mode, setMode] = useState<CameraMode>("orbit");
  const [view, setView] = useState<PlateSimView>("terrain");
  const [seed, setSeed] = useState(9);
  const [status, setStatus] = useState<PlateSimStatus | null>(null);
  const newPlanet = useMemo(
    () => () => {
      setSeed((value) => value + 1);
      setRunning(true);
    },
    [],
  );

  return (
    <ExamplesCanvas store={store}>
      <Hud
        running={running}
        onRunning={setRunning}
        mode={mode}
        onMode={setMode}
        view={view}
        onView={setView}
        status={status}
      />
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
        <Earth
          store={store}
          running={running}
          mode={mode}
          view={view}
          seed={seed}
          onNewPlanet={newPlanet}
          onStatus={setStatus}
        />
      </Canvas>
    </ExamplesCanvas>
  );
}
