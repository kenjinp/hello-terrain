import {
  elevationFn,
  elevationScale,
  innerTileSegments,
  maxLevel,
  maxNodes,
  origin,
  quadtreeUpdate,
  radius,
  rootSize,
  skirtScale,
  terrainFieldFilter,
  topology,
  type LodCriteria,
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
  const position = useMemo(() => (hasOrigin ? { x, y, z } : undefined), [hasOrigin, x, y, z]);

  // The runner owns cameraOrigin on this same param. Replace only the
  // criteria, comparing scalar inputs so inline options don't dirty the graph.
  const previous = useRef<{ graph: TerrainGraph; lod: LodCriteria } | null>(null);
  const lod = options.lod;
  useLayoutEffect(() => {
    const last = previous.current?.graph === graph ? previous.current.lod : undefined;
    if (lod?.mode === "screen") {
      if (
        last?.mode === "screen" &&
        last.projectionFactor === lod.projectionFactor &&
        last.targetPixels === lod.targetPixels
      )
        return;
    } else if (lod) {
      if (last && last.mode !== "screen" && last.distanceFactor === lod.distanceFactor) return;
    } else if (!last) return;

    const criteria = lod ?? quadtreeUpdate.get();
    graph.set(quadtreeUpdate, ({ cameraOrigin }) => ({ ...criteria, cameraOrigin }));
    previous.current = lod ? { graph, lod } : null;
  }, [graph, lod]);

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
