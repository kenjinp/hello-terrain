import type {
  ElevationCallback,
  LodCriteria,
  TerrainGraph,
  TerrainMesh,
  TerrainQuery,
  TerrainRaycast,
  TerrainSphereQuery,
  TerrainSurfaceQuery,
  TerrainTasks,
  Topology,
} from "@hello-terrain/three";
import type { Task } from "@hello-terrain/work";
import type { RootState, ThreeElements } from "@react-three/fiber";
import type { ReactNode } from "react";
import type { ShaderCallNodeInternal } from "three/src/nodes/TSL.js";
import type { WebGPURenderer } from "three/webgpu";

export type TerrainVector3Like = {
  x: number;
  y: number;
  z: number;
};

export type TerrainTask = Task<unknown, string, { renderer: WebGPURenderer }>;

export interface TerrainNodes {
  positionNode: ShaderCallNodeInternal | null;
}

export interface TerrainRuntime {
  mesh: TerrainMesh | null;
  query: TerrainQuery | null;
  /** Generic closed-surface query; `null` on flat surfaces. */
  surfaceQuery: TerrainSurfaceQuery | null;
  /** Cube-sphere query; `null` unless the topology uses the cubeSphere projection. */
  sphereQuery: TerrainSphereQuery | null;
  raycast: TerrainRaycast | null;
}

export interface TerrainHandle extends TerrainNodes {
  readonly mesh: TerrainMesh | null;
  graph: TerrainGraph;
  tasks: TerrainTasks;
  runtime: TerrainRuntime;
  ready: boolean;
  error: Error | null;
  invalidate: () => void;
  topology?: Topology | null;
}

export interface TerrainOptions {
  lod?: LodCriteria;
  priority?: number;
  frameloop?: "always" | "demand";
  onError?: (error: Error, context: { task?: string }) => void;
  rootSize?: number;
  origin?: TerrainVector3Like;
  maxLevel?: number;
  maxNodes?: number;
  innerTileSegments?: number;
  skirtScale?: number;
  elevationScale?: number;
  radius?: number;
  elevation?: ElevationCallback;
  topology?: Topology | null;
  terrainFieldFilter?: "nearest" | "linear";
  getCameraOrigin?: (state: RootState) => TerrainVector3Like;
  cameraHysteresis?: number;
  tasks?: readonly TerrainTask[];
}

// React's PropsWithoutRef would erase the render prop and options if
// primitive's catch-all string index reached forwardRef.
type Primitive = ThreeElements["primitive"];
export type TerrainPrimitiveProps = {
  [K in keyof Primitive as string extends K
    ? never
    : number extends K
      ? never
      : K extends "object" | "children" | "onError" | "ref"
        ? never
        : K]: Primitive[K];
};

export type TerrainRenderProps = {
  children: (nodes: TerrainNodes) => ReactNode;
};

/** Props when a pre-built terrain handle is supplied via `useTerrain`. */
export type TerrainPropsWithHandle = TerrainPrimitiveProps &
  TerrainRenderProps & {
    terrain: TerrainHandle;
    innerTileSegments?: number;
    maxNodes?: number;
  };

/** Props when `<Terrain>` should construct the handle internally. */
export type TerrainPropsWithoutHandle = TerrainPrimitiveProps &
  TerrainOptions &
  TerrainRenderProps & {
    terrain?: undefined;
  };

export type TerrainProps = TerrainPropsWithHandle | TerrainPropsWithoutHandle;
