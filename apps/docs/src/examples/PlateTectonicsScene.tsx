"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import {
  DEFAULT_PARAMS,
  PLATE_SIM_FEATURES,
  PLATE_SIM_ROCKS,
  PLATE_SIM_VIEWS,
  createPlateSim,
  mercatorDirection,
  type PlateSimParams,
  type PlateSimStatus,
  type PlateSimView,
  type TileInfo,
} from "@/examples/hex/plateSim";
import { DEBUG_MONO_FONT } from "@/lib/debug-overlay";
import { hexCellCount } from "@hello-terrain/hex";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { button, folder, useControls, useCreateStore } from "leva";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { WebGPURenderer } from "three/webgpu";

type Report = PlateSimStatus & { level: number; stepsPerSecond: number };

const VIEW_NOTES: Record<PlateSimView, string> = {
  crust: "bare crust: new rock glows red and darkens as it cools",
  terrain: "land, sea and snow",
  plates: "one colour per plate, darker where it is sea floor",
  age: "sea floor age: red is new, blue is old, bands every 20 million years",
  elevation: "height above and below sea level",
  stress: "where the crust is being squeezed by a plate pushing in",
  features: "what tectonics is doing to each place",
  land: "everything above sea level; all sea one blue",
  volcanism:
    "volcanic rock: violet where old, orange to white where erupting, hotspots ringed cyan",
  mantle: "heat under the plates: orange where it is warm and rising, blue where cold and sinking",
  lithology: "the rock at the top of each column, read off what the column holds",
};

/** The views that are drawn in named colours, and the names. */
const LEGENDS: Partial<
  Record<PlateSimView, readonly { name: string; color: string; note: string }[]>
> = {
  features: PLATE_SIM_FEATURES,
  lithology: PLATE_SIM_ROCKS,
};

function Hud({
  view,
  onView,
  report,
  paused,
  onPaused,
  map,
  onMap,
}: {
  view: PlateSimView;
  onView: (view: PlateSimView) => void;
  report: Report | null;
  paused: boolean;
  onPaused: (paused: boolean) => void;
  map: boolean;
  onMap: (map: boolean) => void;
}) {
  const { showUI } = useExamplesCanvas();
  if (!showUI) return null;
  const surface = "bg-black/55 border border-white/10 backdrop-blur-sm rounded-md";
  return (
    <div
      className="absolute z-10 top-12 left-2 md:top-16 md:left-4 flex w-64 flex-col gap-1.5 text-[11px] leading-5"
      style={{ fontFamily: DEBUG_MONO_FONT }}
    >
      <button
        type="button"
        onClick={() => onPaused(!paused)}
        className={`${surface} px-2 py-1.5 text-left text-[12px] transition-colors ${
          paused ? "text-amber-200 hover:bg-black/70" : "text-white/90 hover:bg-black/70"
        }`}
      >
        {paused ? "▶ Start" : "❚❚ Stop"}
        <span className="float-right text-white/45">{paused ? "paused" : "running"}</span>
      </button>
      <div className={`${surface} grid grid-cols-2 gap-1 p-1.5`}>
        {[false, true].map((flat) => (
          <button
            key={String(flat)}
            type="button"
            onClick={() => onMap(flat)}
            className={`rounded px-1.5 py-1 transition-colors ${
              map === flat
                ? "bg-white/90 text-black"
                : "bg-white/10 text-white/85 hover:bg-white/20"
            }`}
          >
            {flat ? "Mercator map" : "Globe"}
          </button>
        ))}
      </div>
      <div className={`${surface} p-1.5`}>
        <div className="grid grid-cols-3 gap-1">
          {PLATE_SIM_VIEWS.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onView(name)}
              className={`rounded px-1.5 py-1 capitalize transition-colors ${
                view === name
                  ? "bg-white/90 text-black"
                  : "bg-white/10 text-white/85 hover:bg-white/20"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="mt-1 leading-4 text-white/55">{VIEW_NOTES[view]}</p>
      </div>
      {LEGENDS[view] && (
        <div className={`${surface} pointer-events-none select-none px-2 py-1.5 leading-4`}>
          {LEGENDS[view]?.map((feature) => (
            <div key={feature.name} className="flex items-start gap-2 py-0.5">
              <span
                className="mt-0.5 h-3 w-3 shrink-0 rounded-sm border border-white/20"
                style={{ background: feature.color }}
              />
              <span>
                <span className="text-white/90">{feature.name}</span>
                <span className="block text-white/45">{feature.note}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      {report && (
        <div className={`${surface} pointer-events-none select-none px-2 py-1.5 tabular-nums`}>
          <Row label="time">{Math.round(report.time).toLocaleString("en-US")} million years</Row>
          <Row label="plates">{report.plates}</Row>
          <Row label="continent">{(report.land * 100).toFixed(0)}% of the surface</Row>
          <Row label="cells">
            {hexCellCount(report.level).toLocaleString("en-US")} (level {report.level})
          </Row>
          <Row label="steps / second">{Math.round(report.stepsPerSecond)}</Row>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-white/50">{label}</span>
      <span className="text-right text-white/90">{children}</span>
    </div>
  );
}

const metres = (value: number) =>
  Math.abs(value) >= 1000
    ? `${(value / 1000).toFixed(1)} km`
    : `${Math.round(value).toLocaleString("en-US")} m`;

/**
 * What to say about a tile, most relevant first for the view being looked
 * at. Every view gets the tile's identity; the rest depends on the view.
 */
function tileRows(tile: TileInfo, view: PlateSimView): [string, string][] {
  const land = tile.kind !== "sea floor";
  const height: [string, string] = land
    ? ["height", `${metres(tile.elevationMetres)} above sea level`]
    : ["depth", `${metres(-tile.elevationMetres)} below sea level`];
  const kind: [string, string] = ["crust", tile.kind];
  const age: [string, string] = [
    "age",
    `${tile.ageMillionYears >= 10 ? Math.round(tile.ageMillionYears) : tile.ageMillionYears.toFixed(1)} million years`,
  ];
  const heat: [string, string] = [
    "heat",
    tile.heat > 0.6 ? "glowing" : tile.heat > 0.15 ? "warm" : "cold",
  ];
  const plate: [string, string] = ["plate", `#${tile.plate}`];
  const speed: [string, string] = [
    "plate speed",
    `${tile.plateSpeedCmPerYear.toFixed(1)} cm / year`,
  ];
  const squeeze: [string, string] = ["squeeze", `${Math.round(tile.squeeze * 100)}%`];
  const cause: [string, string] = ["from", tile.cause ?? "nothing"];
  const thickness: [string, string] = ["crust thickness", `${Math.round(tile.crustKm)} km`];
  const sediment: [string, string] = [
    "sediment",
    tile.sedimentMetres < 1 ? "none" : metres(tile.sedimentMetres),
  ];
  const pile: [string, string] = [
    "volcanic rock",
    tile.volcanicPileMetres < 1 ? "none" : `${Math.round(tile.volcanicPileMetres)} m`,
  ];
  const feature: [string, string] = [
    "feature",
    tile.feature ?? (land ? "quiet continent" : "quiet sea floor"),
  ];
  switch (view) {
    case "crust":
      return [kind, heat, age];
    case "terrain":
    case "land":
    case "elevation":
      return [height, kind];
    case "plates":
      return [plate, speed, kind];
    case "age":
      return land ? [kind, age] : [age, height];
    case "stress":
      return [squeeze, cause, kind];
    case "features":
      return [feature, squeeze, cause, kind];
    case "mantle":
      return [plate, speed, kind];
    case "lithology":
      return land || tile.crustKm >= 15
        ? [kind, thickness, sediment, pile, age]
        : [kind, sediment, pile, age];
    case "volcanism":
      return [
        pile,
        ["activity", tile.erupting ? "erupting" : tile.volcanicPileMetres < 1 ? "none" : "extinct"],
        ["over a hotspot", tile.hotspot ? "yes" : "no"],
        kind,
      ];
  }
}

/**
 * The tooltip is plain HTML, written to directly. Pointer moves and tile
 * read-backs happen many times a second, and sending each through React
 * re-rendered the whole example; this way React never hears about them.
 */
const TOOLTIP_SELECTOR = "[data-plate-tooltip]";

function Tooltip({ tooltip }: { tooltip: RefObject<HTMLDivElement | null> }) {
  return (
    <div
      ref={tooltip}
      data-plate-tooltip
      className="pointer-events-none absolute left-0 top-0 z-20 hidden w-60 rounded-md border border-white/15 bg-black/75 px-2 py-1.5 text-[11px] leading-5 backdrop-blur-sm"
      style={{ fontFamily: DEBUG_MONO_FONT, willChange: "transform" }}
    >
      <div data-rows />
      <div data-tile className="mt-1 border-t border-white/10 pt-1 text-white/45" />
    </div>
  );
}

/** Move the tooltip to follow the pointer. */
function moveTooltip(element: HTMLElement | null, x: number, y: number) {
  if (element) element.style.transform = `translate(${x + 16}px, ${y + 16}px)`;
}

function hideTooltip(element: HTMLElement | null) {
  element?.classList.add("hidden");
}

/** Fill the tooltip in for a tile, reusing the rows that are already there. */
function writeTooltip(element: HTMLElement | null, tile: TileInfo, view: PlateSimView) {
  if (!element) return;
  const rows = element.querySelector<HTMLElement>("[data-rows]");
  const footer = element.querySelector<HTMLElement>("[data-tile]");
  if (!rows || !footer) return;
  const content = tileRows(tile, view);
  while (rows.children.length > content.length) rows.lastElementChild?.remove();
  while (rows.children.length < content.length) {
    const row = document.createElement("div");
    row.className = "flex items-baseline justify-between gap-3";
    const label = document.createElement("span");
    label.className = "shrink-0 text-white/50";
    const value = document.createElement("span");
    value.className = "text-right text-white/90";
    row.append(label, value);
    rows.append(row);
  }
  content.forEach(([label, value], index) => {
    const [labelElement, valueElement] = rows.children[index].children;
    if (labelElement.textContent !== label) labelElement.textContent = label;
    if (valueElement.textContent !== value) valueElement.textContent = value;
  });
  const where = `tile (${tile.cell.i}, ${tile.cell.j}) · level ${tile.cell.level}${
    view === "plates" ? "" : ` · plate #${tile.plate}`
  }`;
  if (footer.textContent !== where) footer.textContent = where;
  element.classList.remove("hidden");
}

/** Globe or map: put the camera where that wants it. */
function Framing({ map }: { map: boolean }) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as {
    target: { set: (x: number, y: number, z: number) => void };
    update: () => void;
  } | null;
  useEffect(() => {
    if (map) camera.position.set(0, -3.6, 0);
    else camera.position.set(2.5, -1.9, 1.5);
    controls?.target.set(0, 0, 0);
    controls?.update();
  }, [map, camera, controls]);
  return null;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function Planet({
  level,
  plates,
  land,
  seed,
  speed,
  paused,
  view,
  jitter,
  params,
  map,
  onReport,
}: {
  level: number;
  plates: number;
  land: number;
  seed: number;
  speed: number;
  paused: boolean;
  view: PlateSimView;
  jitter: boolean;
  params: PlateSimParams;
  map: boolean;
  onReport: (report: Report | null) => void;
}) {
  const renderer = useThree((state) => state.renderer) as unknown as WebGPURenderer;
  const sim = useMemo(() => createPlateSim(level), [level]);
  useEffect(() => () => sim.dispose(), [sim]);

  useEffect(() => {
    sim.setView(view);
    sim.setJitter(jitter);
  }, [sim, view, jitter]);

  const {
    mountainRate,
    crumpleDepthKm,
    arcRate,
    erosionRate,
    slopeWidthKm,
    hotspots,
    hotspotRate,
    slabPull,
    collisionGrip,
    mantleDrive,
  } = params;
  useEffect(() => {
    sim.setParams({
      mountainRate,
      crumpleDepthKm,
      arcRate,
      erosionRate,
      slopeWidthKm,
      hotspots,
      hotspotRate,
      slabPull,
      collisionGrip,
      mantleDrive,
    });
  }, [
    sim,
    mountainRate,
    crumpleDepthKm,
    arcRate,
    erosionRate,
    slopeWidthKm,
    hotspots,
    hotspotRate,
    slabPull,
    collisionGrip,
    mantleDrive,
  ]);

  // The tile under the pointer. The tooltip is found on the page and written
  // to directly (see `Tooltip`), so none of this goes through React.
  const pointer = useRef<{ cell: ReturnType<typeof sim.pick> } | null>(null);
  const tooltip = () => document.querySelector<HTMLElement>(TOOLTIP_SELECTOR);
  const clearPointer = () => {
    pointer.current = null;
    sim.setHover(null);
    hideTooltip(tooltip());
  };
  const pointAt = (direction: [number, number, number], x: number, y: number) => {
    const cell = sim.pick(direction);
    pointer.current = { cell };
    sim.setHover(cell);
    moveTooltip(tooltip(), x, y);
  };

  // Read every frame by the loop below, so changing them does not restart it.
  const live = useRef({ speed, paused, view });
  live.current = { speed, paused, view };

  useEffect(() => {
    let cancelled = false;
    sim.reset({ plates, land, seed });

    const run = async () => {
      let last = performance.now();
      let frame = 0;
      let stepsBefore = 0;
      let reportedAt = last;
      let inspectedAt = 0;
      for (;;) {
        await nextFrame();
        if (cancelled) return;
        const now = performance.now();
        // A tab left in the background must not come back and leap ahead.
        const seconds = Math.min((now - last) / 1000, 0.1);
        last = now;
        if (!live.current.paused) sim.advance(renderer, seconds * live.current.speed);
        frame++;
        // Plate bookkeeping needs numbers back from the GPU; a few times a second is plenty.
        if (frame % 12 === 0) {
          await sim.reorganise(renderer);
          if (cancelled) return;
        }
        // The hovered tile is read back a few times a second: it changes as
        // the simulation runs, and as the pointer moves.
        const hovered = pointer.current;
        if (hovered && now - inspectedAt > 120) {
          inspectedAt = now;
          const tile = await sim.inspect(renderer, hovered.cell);
          if (cancelled) return;
          if (pointer.current) writeTooltip(tooltip(), tile, live.current.view);
        }
        if (now - reportedAt > 250) {
          const status = sim.status();
          onReport({
            ...status,
            level,
            stepsPerSecond: ((status.steps - stepsBefore) * 1000) / (now - reportedAt),
          });
          stepsBefore = status.steps;
          reportedAt = now;
        }
      }
    };
    run().catch((error) => console.error("plate simulation failed", error));
    return () => {
      cancelled = true;
    };
  }, [sim, renderer, level, plates, land, seed, onReport]);

  if (map)
    return (
      // A square facing the camera: east to the right, north up.
      <mesh
        key={`map${level}`}
        rotation={[Math.PI / 2, 0, 0]}
        onPointerMove={(event) => {
          if (!event.uv) return;
          pointAt(
            mercatorDirection(event.uv.x, event.uv.y),
            event.nativeEvent.offsetX,
            event.nativeEvent.offsetY,
          );
        }}
        onPointerOut={clearPointer}
      >
        <planeGeometry args={[2.4, 2.4]} />
        <meshBasicNodeMaterial colorNode={sim.mapColorNode} />
      </mesh>
    );
  return (
    <mesh
      key={level}
      onPointerMove={(event) => {
        const { x, y, z } = event.point;
        const length = Math.hypot(x, y, z) || 1;
        pointAt(
          [x / length, y / length, z / length],
          event.nativeEvent.offsetX,
          event.nativeEvent.offsetY,
        );
      }}
      onPointerOut={clearPointer}
    >
      <sphereGeometry args={[1, 160, 80]} />
      <meshBasicNodeMaterial colorNode={sim.colorNode} />
    </mesh>
  );
}

/**
 * Plate tectonics running live on the hex grid: sea floor spreading at
 * ridges, subduction, continents colliding, welding and rifting apart.
 * See `hex/plateSim/`.
 */
export default function PlateTectonicsScene() {
  const store = useCreateStore();
  const [view, setView] = useState<PlateSimView>("crust");
  const [report, setReport] = useState<Report | null>(null);
  const [seed, setSeed] = useState(9);
  const [paused, setPaused] = useState(false);
  const [map, setMap] = useState(false);
  const tooltip = useRef<HTMLDivElement>(null);

  const controls = useControls(
    "Plate Tectonics",
    {
      "new planet": button(() => setSeed((value) => value + 1)),
      speed: { value: 6, min: 0.5, max: 60, step: 0.5, label: "million years / s" },
      level: { value: 7, min: 5, max: 9, step: 1 },
      plates: { value: 10, min: 2, max: 32, step: 1 },
      land: { value: 0.3, min: 0.05, max: 0.7, step: 0.05, label: "starting continent" },
      jitter: { value: true, label: "jitter cells" },
      geology: folder({
        mountainRate: {
          value: DEFAULT_PARAMS.mountainRate,
          min: 0,
          max: 0.3,
          step: 0.005,
          label: "mountain building",
        },
        crumpleDepthKm: {
          value: DEFAULT_PARAMS.crumpleDepthKm,
          min: 100,
          max: 4000,
          step: 50,
          label: "crumple depth (km)",
        },
        arcRate: {
          value: DEFAULT_PARAMS.arcRate,
          min: 0,
          max: 0.3,
          step: 0.005,
          label: "island arcs",
        },
        erosionRate: {
          value: DEFAULT_PARAMS.erosionRate,
          min: 0,
          max: 0.03,
          step: 0.0005,
          label: "erosion",
        },
        slopeWidthKm: {
          value: DEFAULT_PARAMS.slopeWidthKm,
          min: 25,
          max: 500,
          step: 25,
          label: "continental slope (km)",
        },
        hotspots: { value: DEFAULT_PARAMS.hotspots, min: 0, max: 12, step: 1 },
        hotspotRate: {
          value: DEFAULT_PARAMS.hotspotRate,
          min: 0,
          max: 0.5,
          step: 0.01,
          label: "hotspot strength",
        },
        slabPull: {
          value: DEFAULT_PARAMS.slabPull,
          min: 0,
          max: 3,
          step: 0.05,
          label: "slab pull",
        },
        collisionGrip: {
          value: DEFAULT_PARAMS.collisionGrip,
          min: 0,
          max: 3,
          step: 0.05,
          label: "collision grip",
        },
        mantleDrive: {
          value: DEFAULT_PARAMS.mantleDrive,
          min: 0,
          max: 1,
          step: 0.05,
          label: "mantle drive",
        },
      }),
    },
    { store },
  );

  return (
    <ExamplesCanvas store={store}>
      <Hud
        view={view}
        onView={setView}
        report={report}
        paused={paused}
        onPaused={setPaused}
        map={map}
        onMap={setMap}
      />
      <Tooltip tooltip={tooltip} />
      <Canvas
        className="touch-none relative left-0 top-0 h-full w-full"
        renderer={{ alpha: true, antialias: true }}
        camera={{ position: [2.5, -1.9, 1.5], up: [0, 0, 1], fov: 40, near: 0.01, far: 100 }}
        dpr={[1, 2]}
      >
        <Planet
          level={controls.level}
          plates={controls.plates}
          land={controls.land}
          seed={seed}
          speed={controls.speed}
          paused={paused}
          view={view}
          jitter={controls.jitter}
          params={{
            mountainRate: controls.mountainRate,
            crumpleDepthKm: controls.crumpleDepthKm,
            arcRate: controls.arcRate,
            erosionRate: controls.erosionRate,
            slopeWidthKm: controls.slopeWidthKm,
            hotspots: controls.hotspots,
            hotspotRate: controls.hotspotRate,
            slabPull: controls.slabPull,
            collisionGrip: controls.collisionGrip,
            mantleDrive: controls.mantleDrive,
          }}
          map={map}
          onReport={setReport}
        />
        <Framing map={map} />
        <OrbitControls
          makeDefault
          enableRotate={!map}
          enablePan={map}
          minDistance={1.1}
          maxDistance={8}
        />
      </Canvas>
    </ExamplesCanvas>
  );
}
