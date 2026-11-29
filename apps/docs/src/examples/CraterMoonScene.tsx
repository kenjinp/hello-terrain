"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import { FpsDebug } from "@/components/FpsDebug";
import { CameraModeToggle, type CameraMode } from "@/examples/terrain/CameraModeToggle";
import {
  CRATER_SITES,
  FILL_MAX_LEVEL,
  MOON_ELEVATION_SCALE,
  MOON_RADIUS,
  createCraterElevation,
  createCraterField,
  createMoonColorNode,
  fillFirstLevel,
  type CraterField,
} from "@/examples/terrain/craterMoon";
import { SurfaceFlyCamera } from "@/examples/terrain/SurfaceFlyCamera";
import { SurfaceOrbitCamera } from "@/examples/terrain/SurfaceOrbitCamera";
import { DEBUG_PANEL_INLINE, DebugStatRows } from "@/lib/debug-overlay";
import { createHexGridNodes } from "@hello-terrain/hex/tsl";
import { Terrain, useTerrain } from "@hello-terrain/react";
import {
  createCubeSphereTopology,
  quadtreeUpdate,
  type LodCriteria,
  type UpdateParams,
} from "@hello-terrain/three";
import { Canvas } from "@react-three/fiber";
import { folder, useControls, useCreateStore } from "leva";
import { useEffect, useMemo, useState } from "react";
import { int, uniform } from "three/tsl";
import * as THREE from "three/webgpu";

type LevaStore = ReturnType<typeof useCreateStore>;

const ORBIT_VIEW = "Orbit";
const VIEW_OPTIONS = [ORBIT_VIEW, ...CRATER_SITES.map((site) => site.name)];

/** Altitude the camera drops to when jumping to a crater field, in metres. */
const SITE_ALTITUDE = 2_500;

function CraterStats({ field, minRadius }: { field: CraterField; minRadius: number }) {
  const { showUI } = useExamplesCanvas();
  if (!showUI) return null;
  const { grid } = field;
  const megabytes = (grid.table.byteLength + grid.items.byteLength) / (1024 * 1024);
  return (
    <div className={DEBUG_PANEL_INLINE}>
      <DebugStatRows
        rows={[
          { label: "catalogued craters", value: grid.count.toLocaleString() },
          { label: "catalogue levels", value: `${grid.minLevel} – ${grid.maxLevel}` },
          { label: "fill levels", value: `${fillFirstLevel(minRadius)} – ${FILL_MAX_LEVEL}` },
          { label: "occupied cells", value: grid.cellCount.toLocaleString() },
          { label: "max per cell", value: grid.maxCellCount },
          { label: "max hash probes", value: grid.maxProbe },
          { label: "gpu buffers", value: `${megabytes.toFixed(1)} MB` },
          {
            label: "scatter + index",
            value: `${field.generateMs.toFixed(0)} + ${field.buildMs.toFixed(0)} ms`,
          },
        ]}
      />
    </div>
  );
}

/**
 * Benchmark for `@hello-terrain/hex`: the Moon at real scale (radius
 * 1,737.4 km), cratered at every scale from basins hundreds of kilometres
 * wide down to pits a few metres across.
 *
 * A million catalogued craters live in a multi-resolution hex hash grid; the
 * elevation compute pass asks the grid which of them can reach each vertex
 * (three cell lookups per populated level). Below the catalogue's smallest
 * size, craters are generated from the hex cells themselves, so the surface
 * stays covered all the way down.
 */
function CraterMoonSceneImpl({
  store,
  cameraMode,
  field,
  fieldMinRadius,
  onFieldParams,
}: {
  store: LevaStore;
  cameraMode: CameraMode;
  field: CraterField;
  /** Smallest radius of the catalogue `field` was built with, in metres. */
  fieldMinRadius: number;
  onFieldParams: (params: FieldControls) => void;
}) {
  const controls = useControls(
    "Crater Moon",
    {
      view: { value: ORBIT_VIEW, options: VIEW_OPTIONS },
      craters: folder({
        count: { value: 1_000_000, min: 10_000, max: 2_000_000, step: 10_000 },
        minRadius: { value: 850, min: 50, max: 5_000, step: 50, label: "min radius (m)" },
        maxRadiusKm: { value: 200, min: 10, max: 300, step: 10, label: "max radius (km)" },
        sizeExponent: { value: 2, min: 0.6, max: 2.5, step: 0.05, label: "size exponent" },
        fieldFraction: { value: 0, min: 0, max: 0.9, step: 0.05, label: "in dense fields" },
        fieldRadiusKm: { value: 15, min: 1, max: 50, step: 1, label: "field radius (km)" },
        seed: { value: 1969, min: 1, max: 9999, step: 1 },
      }),
      fill: folder({
        // Craters below the catalogue's smallest size, generated per hex cell.
        fillDensity: { value: 2, min: 0, max: 3, step: 0.5, label: "craters per cell" },
      }),
      hexOverlay: folder({
        showHexCells: { value: false, label: "show hex cells" },
        overlayLevel: { value: 4, min: 0, max: 14, step: 1, label: "hex level" },
      }),
      terrain: folder(
        {
          detailBias: { value: 0, min: -3, max: 2, step: 1, label: "crater detail bias" },
          baseRelief: { value: 1_500, min: 0, max: 4_000, step: 100, label: "base relief (m)" },
          // float32 world positions at 1.7e6 m resolve ~0.125 m, so level 15
          // (~1.4 m between vertices) is about as fine as the mesh can go.
          maxLevel: { value: 15, min: 6, max: 17, step: 1 },
          maxNodes: { value: 1024, min: 128, max: 2048, step: 1 },
          innerTileSegments: { value: 45, options: [13, 29, 45, 61], label: "tile segments" },
          skirtScale: { value: 500, min: 0, max: 5_000, step: 50 },
          distanceFactor: { value: 3, min: 0.5, max: 8, step: 0.1 },
          wireframe: { value: false },
        },
        { collapsed: true },
      ),
    },
    { store },
  );

  // Debounced: re-scattering a million craters on every slider tick would stall the drag.
  useEffect(() => {
    const next = {
      count: controls.count,
      minRadius: controls.minRadius,
      maxRadiusKm: controls.maxRadiusKm,
      sizeExponent: controls.sizeExponent,
      fieldFraction: controls.fieldFraction,
      fieldRadiusKm: controls.fieldRadiusKm,
      seed: controls.seed,
    };
    const timer = setTimeout(() => onFieldParams(next), 300);
    return () => clearTimeout(timer);
  }, [
    onFieldParams,
    controls.count,
    controls.minRadius,
    controls.maxRadiusKm,
    controls.sizeExponent,
    controls.fieldFraction,
    controls.fieldRadiusKm,
    controls.seed,
  ]);

  const topology = useMemo(() => createCubeSphereTopology({ radius: MOON_RADIUS }), []);

  // Upload the grid once per crater set; the nodes are shared by the compute
  // pass (elevation) and the fragment shader (overlay).
  const gridNodes = useMemo(() => createHexGridNodes(field.grid, "craterGrid"), [field]);

  const elevation = useMemo(
    () =>
      createCraterElevation({
        grid: gridNodes,
        innerTileSegments: controls.innerTileSegments,
        detailBias: controls.detailBias,
        baseRelief: controls.baseRelief,
        catalogueMinRadius: fieldMinRadius,
        fillDensity: controls.fillDensity,
      }),
    [
      gridNodes,
      controls.innerTileSegments,
      controls.detailBias,
      controls.baseRelief,
      controls.fillDensity,
      fieldMinRadius,
    ],
  );

  const overlay = useMemo(() => ({ level: uniform(int(4)), strength: uniform(0) }), []);
  overlay.level.value = controls.overlayLevel;
  overlay.strength.value = controls.showHexCells ? 1 : 0;

  const colorNode = useMemo(
    () =>
      createMoonColorNode({
        skirtScale: controls.skirtScale,
        innerTileSegments: controls.innerTileSegments,
        overlayLevel: overlay.level,
        overlayStrength: overlay.strength,
      }),
    [controls.skirtScale, controls.innerTileSegments, overlay],
  );

  const terrain = useTerrain({
    topology,
    radius: MOON_RADIUS,
    maxLevel: controls.maxLevel,
    maxNodes: controls.maxNodes,
    innerTileSegments: controls.innerTileSegments,
    skirtScale: controls.skirtScale,
    elevationScale: MOON_ELEVATION_SCALE,
    elevation,
  });

  const lod = useMemo<LodCriteria>(
    () => ({ mode: "distance", distanceFactor: controls.distanceFactor }),
    [controls.distanceFactor],
  );
  useEffect(() => {
    terrain.graph.set(quadtreeUpdate, (prev: UpdateParams) => ({ ...prev, ...lod }));
  }, [terrain.graph, lod]);

  // Changing `view` teleports the camera: orbit distance, or just above a field.
  const cameraPosition = useMemo(() => {
    const site = CRATER_SITES.find((candidate) => candidate.name === controls.view);
    if (!site) return new THREE.Vector3(1.25, 0.35, 1.25).multiplyScalar(MOON_RADIUS);
    return new THREE.Vector3(...site.direction)
      .normalize()
      .multiplyScalar(MOON_RADIUS + SITE_ALTITUDE);
  }, [controls.view]);

  return (
    <>
      <Terrain terrain={terrain} maxNodes={controls.maxNodes} frustumCulled={false}>
        {({ positionNode }) => (
          <meshStandardNodeMaterial
            positionNode={positionNode}
            colorNode={colorNode}
            wireframe={controls.wireframe}
            metalness={0}
            roughness={1}
          />
        )}
      </Terrain>
      {cameraMode === "orbit" ? (
        <SurfaceOrbitCamera
          terrain={terrain}
          worldRadius={MOON_RADIUS}
          surfaceClearance={5}
          defaultCameraPosition={cameraPosition}
        />
      ) : (
        <SurfaceFlyCamera terrain={terrain} worldRadius={MOON_RADIUS} />
      )}
    </>
  );
}

type FieldControls = {
  count: number;
  minRadius: number;
  maxRadiusKm: number;
  sizeExponent: number;
  fieldFraction: number;
  fieldRadiusKm: number;
  seed: number;
};

const DEFAULT_FIELD: FieldControls = {
  count: 1_000_000,
  minRadius: 850,
  maxRadiusKm: 200,
  sizeExponent: 2,
  fieldFraction: 0,
  fieldRadiusKm: 15,
  seed: 1969,
};

function sameField(a: FieldControls, b: FieldControls) {
  return (Object.keys(a) as (keyof FieldControls)[]).every((key) => a[key] === b[key]);
}

export default function CraterMoonScene() {
  const store = useCreateStore();
  const [cameraMode, setCameraMode] = useState<CameraMode>("orbit");
  const [fieldParams, setFieldParams] = useState(DEFAULT_FIELD);
  const updateFieldParams = useMemo(
    () => (next: FieldControls) => setFieldParams((prev) => (sameField(prev, next) ? prev : next)),
    [],
  );

  // Scattering and indexing a million craters takes several hundred ms; it
  // only reruns when a crater control changes. It lives in an effect so it
  // never runs during server rendering, and outside the Canvas so the stats
  // panel can read it.
  const [field, setField] = useState<{ field: CraterField; minRadius: number } | null>(null);
  useEffect(() => {
    setField({
      minRadius: fieldParams.minRadius,
      field: createCraterField({
        count: fieldParams.count,
        seed: fieldParams.seed,
        minRadius: fieldParams.minRadius,
        maxRadius: fieldParams.maxRadiusKm * 1000,
        sizeExponent: fieldParams.sizeExponent,
        fieldFraction: fieldParams.fieldFraction,
        fieldRadius: fieldParams.fieldRadiusKm * 1000,
      }),
    });
  }, [fieldParams]);

  return (
    <ExamplesCanvas store={store}>
      <div className="absolute z-10 top-12 left-2 md:top-16 md:left-4">
        <CameraModeToggle mode={cameraMode} onChange={setCameraMode} />
      </div>
      <div className="pointer-events-none absolute z-10 bottom-2 left-2 right-2 md:left-auto md:bottom-4 md:right-4 md:max-w-xs flex flex-col gap-1.5">
        {field && <CraterStats field={field.field} minRadius={field.minRadius} />}
        <FpsDebug />
      </div>
      <Canvas
        className="touch-none relative left-0 top-0 h-full w-full"
        renderer={{ alpha: true, antialias: true, logarithmicDepthBuffer: true }}
        camera={{ near: 0.1, far: Number.MAX_SAFE_INTEGER }}
        dpr={[1, 1]}
        performance={{ min: 0.5 }}
      >
        <ambientLight intensity={0.04} />
        {/* Sun well off to the side of the default view: long shadows are what
            make craters readable. */}
        <directionalLight intensity={Math.PI} position={[1, 0.2, -0.45]} />
        {field && (
          <CraterMoonSceneImpl
            store={store}
            cameraMode={cameraMode}
            field={field.field}
            fieldMinRadius={field.minRadius}
            onFieldParams={updateFieldParams}
          />
        )}
      </Canvas>
    </ExamplesCanvas>
  );
}
