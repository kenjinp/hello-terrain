import {
  elevationFn,
  elevationScale,
  innerTileSegments,
  maxLevel,
  maxNodes,
  origin,
  radius,
  rootSize,
  skirtScale,
  terrainFieldFilter,
  topology,
  type TerrainGraph,
} from "@hello-terrain/three";
import type { ParamRef } from "@hello-terrain/work";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { TerrainOptions } from "./types";

function useParam<T>(graph: TerrainGraph, ref: ParamRef<T>, value: T | undefined) {
  const last = useRef<{ graph: TerrainGraph; value: T } | null>(null);

  useLayoutEffect(() => {
    if (value === undefined) {
      if (last.current?.graph === graph) graph.reset(ref);
      last.current = null;
      return;
    }
    if (last.current?.graph === graph && Object.is(last.current.value, value)) return;
    // Wrap function values like elevation so the graph doesn't invoke them as updaters.
    graph.set(ref, () => value);
    last.current = { graph, value };
  }, [graph, ref, value]);
}

export function useTerrainParams(graph: TerrainGraph, options: TerrainOptions) {
  const hasOrigin = options.origin !== undefined;
  const { x = 0, y = 0, z = 0 } = options.origin ?? {};
  const position = useMemo(
    () => (hasOrigin ? { x, y, z } : undefined),
    [hasOrigin, x, y, z],
  );

  useParam(graph, rootSize, options.rootSize);
  useParam(graph, origin, position);
  useParam(graph, maxLevel, options.maxLevel);
  useParam(graph, maxNodes, options.maxNodes);
  useParam(graph, innerTileSegments, options.innerTileSegments);
  useParam(graph, skirtScale, options.skirtScale);
  useParam(graph, elevationScale, options.elevationScale);
  useParam(graph, radius, options.radius);
  useParam(graph, topology, options.topology);
  useParam(graph, terrainFieldFilter, options.terrainFieldFilter);
  useParam(graph, elevationFn, options.elevation);
}
