"use client";

import { ExamplesCanvas, useExamplesCanvas } from "@/components/ExamplesCanvas";
import {
  ancestorChain,
  containedCells,
  createHighlightTable,
  createPlaygroundNodes,
  descendantTree,
  fillHighlightTable,
  locateJittered,
  neighbourRings,
  type Highlight,
} from "@/examples/hex/hexPlayground";
import { DEBUG_MONO_FONT } from "@/lib/debug-overlay";
import {
  hexCellArea,
  hexCellCount,
  hexCenter,
  hexChildren,
  hexHash,
  hexIsSingular,
  hexKey,
  hexLocate,
  hexNeighbors,
  hexSpacing,
} from "@hello-terrain/hex";
import { OrbitControls } from "@react-three/drei";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { useControls, useCreateStore } from "leva";
import { useCallback, useEffect, useMemo, useState } from "react";

type Tool = "neighbours" | "ancestors" | "children" | "inside";
type Direction = [number, number, number];
type Cell = { i: number; j: number; level: number };

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  {
    id: "neighbours",
    label: "Neighbours",
    hint: "Rings of neighbours, coloured by how many steps away they are.",
  },
  {
    id: "ancestors",
    label: "Ancestors",
    hint: "The cell's parent, grandparent and so on, each one level coarser.",
  },
  {
    id: "children",
    label: "Children",
    hint: "The cell's children, their children and so on, each one level finer.",
  },
  {
    id: "inside",
    label: "Inside",
    hint: "Finer cells centred in or on this cell. Compare with Children.",
  },
];

/** Gradient stops, matching the uniforms in hexPlayground.ts. */
const GRADIENT = "linear-gradient(90deg, #ffd166, #ef476f, #5a4fcf)";
const EARTH_RADIUS_KM = 6371;

const formatCell = (i: number, j: number) => `(${i}, ${j})`;

function formatDistance(km: number): string {
  if (km >= 100) return `${Math.round(km).toLocaleString("en-US")} km`;
  if (km >= 1) return `${km.toFixed(1)} km`;
  return `${Math.round(km * 1000)} m`;
}

function formatArea(km2: number): string {
  if (km2 >= 1e6) return `${(km2 / 1e6).toFixed(2)} M km²`;
  if (km2 >= 100) return `${Math.round(km2).toLocaleString("en-US")} km²`;
  return `${km2.toFixed(2)} km²`;
}

/** Everything the HUD shows about one cell, computed with the CPU library. */
function describeCell(cell: Cell) {
  const { i, j, level } = cell;
  const centre = hexCenter(i, j, level, [0, 0, 0]);
  const neighbours = new Int32Array(12);
  const neighbourCount = hexNeighbors(i, j, level, neighbours);
  const children = new Int32Array(8);
  const childCount = hexChildren(i, j, level, children);
  const pairs = (source: Int32Array, count: number) =>
    Array.from({ length: count }, (_, n) => formatCell(source[n * 2], source[n * 2 + 1]));
  return {
    key: hexKey(i, j, level),
    hash: hexHash(i, j, level).toString(16).padStart(8, "0"),
    square: hexIsSingular(i, j, level),
    latitude: (Math.asin(Math.max(-1, Math.min(1, centre[2]))) * 180) / Math.PI,
    longitude: (Math.atan2(centre[1], centre[0]) * 180) / Math.PI,
    neighbours: pairs(neighbours, neighbourCount),
    children: pairs(children, childCount),
    // Skip the cell itself (value 0); the rest are its ancestors, nearest first.
    ancestors: ancestorChain(i, j, level, level).slice(1),
  };
}

function HudRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-white/50">{label}</span>
      <span className="text-right text-white/90 tabular-nums">{children}</span>
    </div>
  );
}

function HudList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <div className="text-white/50">{label}</div>
      <div className="text-white/90 tabular-nums leading-4">
        {items.length > 0
          ? items.map((item) => (
              <span key={item} className="mr-2 inline-block whitespace-nowrap">
                {item}
              </span>
            ))
          : "—"}
      </div>
    </div>
  );
}

function Hud({
  tool,
  onTool,
  cell,
  pinned,
  highlights,
  amount,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  cell: Cell | null;
  pinned: boolean;
  highlights: Highlight[];
  amount: number;
}) {
  const { showUI } = useExamplesCanvas();
  const info = useMemo(() => (cell ? describeCell(cell) : null), [cell]);
  if (!showUI) return null;
  const active = TOOLS.find((candidate) => candidate.id === tool) ?? TOOLS[0];
  const surface = "bg-black/55 border border-white/10 backdrop-blur-sm rounded-md";

  return (
    <div
      className="absolute z-10 top-12 left-2 md:top-16 md:left-4 flex w-64 flex-col gap-1.5 text-[11px] leading-5"
      style={{ fontFamily: DEBUG_MONO_FONT }}
    >
      <div className={`${surface} p-1.5`}>
        <div className="grid grid-cols-2 gap-1">
          {TOOLS.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              onClick={() => onTool(candidate.id)}
              aria-pressed={candidate.id === tool}
              className={`rounded px-1.5 py-1 transition-colors ${
                candidate.id === tool
                  ? "bg-white/90 text-black"
                  : "bg-white/5 text-white/70 hover:bg-white/15"
              }`}
            >
              {candidate.label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 px-0.5 leading-4 text-white/60">{active.hint}</p>
        <div className="mt-1.5 px-0.5">
          <div className="h-1.5 rounded-full" style={{ background: GRADIENT }} />
          <div className="mt-0.5 flex justify-between text-white/50">
            <span>selected</span>
            <span>
              {tool === "neighbours"
                ? `${amount} ${amount === 1 ? "step" : "steps"} away`
                : tool === "ancestors"
                  ? "level 0"
                  : `${amount} ${amount === 1 ? "level" : "levels"} finer`}
            </span>
          </div>
        </div>
      </div>

      <div className={`${surface} pointer-events-none select-none px-2 py-1.5`}>
        {cell && info ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between">
              <span className="text-[13px] text-white">{formatCell(cell.i, cell.j)}</span>
              <span className="text-white/60">
                level {cell.level}
                {pinned ? " · pinned" : ""}
              </span>
            </div>
            <HudRow label="key">{info.key}</HudRow>
            <HudRow label="hash">0x{info.hash}</HudRow>
            <HudRow label="shape">{info.square ? "square (4 neighbours)" : "hexagon"}</HudRow>
            <HudRow label="centre">
              {info.latitude.toFixed(2)}°, {info.longitude.toFixed(2)}°
            </HudRow>
            <HudRow label="size on Earth">
              {formatDistance(hexSpacing(cell.level, EARTH_RADIUS_KM))} ·{" "}
              {formatArea(hexCellArea(cell.level, EARTH_RADIUS_KM, info.square))}
            </HudRow>
            <HudRow label="cells at level">
              {hexCellCount(cell.level).toLocaleString("en-US")}
            </HudRow>
            <div className="my-0.5 border-t border-white/10" />
            <HudRow label="parent">
              {info.ancestors.length > 0
                ? `${formatCell(info.ancestors[0].i, info.ancestors[0].j)} @ ${info.ancestors[0].level}`
                : "none (level 0)"}
            </HudRow>
            <HudList
              label={`ancestors (${info.ancestors.length})`}
              items={info.ancestors.map(
                (ancestor) => `${ancestor.level}:${formatCell(ancestor.i, ancestor.j)}`,
              )}
            />
            <HudList label={`children (${info.children.length})`} items={info.children} />
            <HudList label={`neighbours (${info.neighbours.length})`} items={info.neighbours} />
            <div className="my-0.5 border-t border-white/10" />
            <HudRow label="highlighted">
              {highlights.length.toLocaleString("en-US")}{" "}
              {highlights.length === 1 ? "cell" : "cells"}
            </HudRow>
          </div>
        ) : (
          <p className="leading-4 text-white/60">Hover the sphere to inspect a cell.</p>
        )}
      </div>
      <p className={`${surface} pointer-events-none select-none px-2 py-1 leading-4 text-white/50`}>
        hover: inspect · click: pin · drag: rotate
      </p>
    </div>
  );
}

function Globe({
  nodes,
  onHover,
  onPick,
}: {
  nodes: ReturnType<typeof createPlaygroundNodes>;
  onHover: (direction: Direction | null) => void;
  onPick: (direction: Direction) => void;
}) {
  // The sphere is a unit sphere at the origin, so a hit point is a direction.
  const toDirection = (event: ThreeEvent<PointerEvent | MouseEvent>): Direction => [
    event.point.x,
    event.point.y,
    event.point.z,
  ];
  return (
    <mesh
      onPointerMove={(event) => onHover(toDirection(event))}
      onPointerOut={() => onHover(null)}
      onClick={(event) => {
        // `delta` is how far the pointer travelled: ignore the end of a drag.
        if (event.delta < 5) onPick(toDirection(event));
      }}
    >
      <sphereGeometry args={[1, 160, 80]} />
      <meshBasicNodeMaterial colorNode={nodes.colorNode} />
    </mesh>
  );
}

/**
 * Interactive tour of `@hello-terrain/hex`.
 *
 * The CPU library finds the hovered cell and works out which cells to
 * highlight; the TSL library colours every pixel by finding its own cell and
 * looking it up in a small hash table. See `hexPlayground.ts`.
 */
export default function HexPlaygroundScene() {
  const store = useCreateStore();
  const [tool, setTool] = useState<Tool>("neighbours");
  const [hover, setHover] = useState<Direction | null>(null);
  const [pin, setPin] = useState<Direction | null>(null);

  const controls = useControls(
    "Hex Playground",
    {
      level: { value: 4, min: 0, max: 10, step: 1 },
      radius: { value: 5, min: 1, max: 16, step: 1, label: "neighbour steps" },
      depth: { value: 3, min: 1, max: 4, step: 1, label: "finer levels" },
      // Draw each cell around a randomly nudged centre. Cosmetic only.
      jitter: { value: 0, min: 0, max: 1, step: 0.05, label: "jitter cells" },
    },
    { store },
  );

  const nodes = useMemo(() => createPlaygroundNodes(), []);
  const table = useMemo(() => createHighlightTable(), []);

  // A pinned cell wins over the hovered one. Both are kept as directions so
  // they survive a change of level. The hover is located the way the shader
  // draws cells (jittered or not); a pin is stored as its cell's true centre,
  // which always lies in that cell however the cells are drawn.
  const located = pin
    ? hexLocate(pin[0], pin[1], pin[2], controls.level, [0, 0])
    : hover
      ? locateJittered(hover[0], hover[1], hover[2], controls.level, controls.jitter, [0, 0])
      : null;
  const cellI = located ? located[0] : null;
  const cellJ = located ? located[1] : null;
  const cell = useMemo<Cell | null>(
    () => (cellI === null || cellJ === null ? null : { i: cellI, j: cellJ, level: controls.level }),
    [cellI, cellJ, controls.level],
  );

  const highlights = useMemo<Highlight[]>(() => {
    if (!cell) return [];
    if (tool === "neighbours") return neighbourRings(cell.i, cell.j, cell.level, controls.radius);
    if (tool === "ancestors") return ancestorChain(cell.i, cell.j, cell.level, cell.level);
    if (tool === "children") return descendantTree(cell.i, cell.j, cell.level, controls.depth);
    return containedCells(cell.i, cell.j, cell.level, controls.depth);
  }, [cell, tool, controls.radius, controls.depth]);

  useEffect(() => {
    fillHighlightTable(table, highlights);
    nodes.upload(table);
    nodes.setSelected(cell);
    nodes.setGridLevel(controls.level);
    nodes.setJitter(controls.jitter);
  }, [nodes, table, highlights, cell, controls.level, controls.jitter]);

  const handleHover = useCallback((next: Direction | null) => setHover(next), []);
  const handlePick = useCallback(
    (picked: Direction) => {
      setPin((current) => {
        const level = controls.level;
        const clicked = locateJittered(
          picked[0],
          picked[1],
          picked[2],
          level,
          controls.jitter,
          [0, 0],
        );
        // Clicking the pinned cell again releases it; clicking another moves the pin.
        if (current) {
          const pinned = hexLocate(current[0], current[1], current[2], level, [0, 0]);
          if (pinned[0] === clicked[0] && pinned[1] === clicked[1]) return null;
        }
        const centre = hexCenter(clicked[0], clicked[1], level, [0, 0, 0]);
        return [centre[0], centre[1], centre[2]];
      });
    },
    [controls.level, controls.jitter],
  );

  const amount =
    tool === "neighbours"
      ? controls.radius
      : tool === "ancestors"
        ? controls.level
        : controls.depth;

  return (
    <ExamplesCanvas store={store}>
      <Hud
        tool={tool}
        onTool={setTool}
        cell={cell}
        pinned={pin !== null}
        highlights={highlights}
        amount={amount}
      />
      <Canvas
        className="touch-none relative left-0 top-0 h-full w-full"
        renderer={{ alpha: true, antialias: true }}
        // The grid's poles are on the Z axis, so make Z "up" for the orbit camera.
        camera={{ position: [2.5, -1.9, 1.5], up: [0, 0, 1], fov: 40, near: 0.01, far: 100 }}
        dpr={[1, 2]}
      >
        <Globe nodes={nodes} onHover={handleHover} onPick={handlePick} />
        <OrbitControls makeDefault enablePan={false} minDistance={1.1} maxDistance={8} />
      </Canvas>
    </ExamplesCanvas>
  );
}
