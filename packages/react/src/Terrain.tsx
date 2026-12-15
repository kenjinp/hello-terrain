import { TerrainMesh, terrainTasks } from "@hello-terrain/three";
import { useFrame } from "@react-three/fiber";
import {
  cloneElement,
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  type ForwardedRef,
  isValidElement,
  useEffect,
  useState,
} from "react";
import { TerrainProvider } from "./TerrainContext";
import type {
  TerrainHandle,
  TerrainProps,
  TerrainPropsWithHandle,
  TerrainPropsWithoutHandle,
  TerrainRenderProps,
} from "./types";
import { useTerrain } from "./useTerrain";

function useTerrainMesh(
  innerTileSegments: number | undefined,
  maxNodes: number | undefined,
  flipWinding: boolean,
) {
  const [mesh] = useState(
    () =>
      new TerrainMesh({
        ...(innerTileSegments !== undefined ? { innerTileSegments } : {}),
        maxNodes: maxNodes ?? 1024,
        flipWinding,
      }),
  );

  useEffect(() => {
    mesh.maxNodes = maxNodes ?? 1024;
  }, [mesh, maxNodes]);

  useEffect(() => {
    mesh.flipWinding = flipWinding;
  }, [mesh, flipWinding]);

  useEffect(() => {
    return () => {
      mesh.geometry.dispose();
    };
  }, [mesh]);

  return mesh;
}

function syncTerrainMesh(mesh: TerrainMesh, terrain: TerrainHandle) {
  const leaves = terrain.graph.peek(terrainTasks.quadtreeUpdate);
  if (leaves && mesh.count !== leaves.count) {
    mesh.count = leaves.count;
    mesh.instanceMatrix.needsUpdate = true;
  }

  // Keep the tile geometry resolution in sync with the effective
  // `innerTileSegments` param (prop-driven or set directly via `graph.set`).
  // The setter rebuilds the geometry only when the value actually changes.
  const uniforms = terrain.graph.peek(terrainTasks.updateUniforms);
  if (uniforms) {
    const segments = uniforms.uInnerTileSegments.value;
    if (typeof segments === "number") {
      mesh.innerTileSegments = segments;
    }
  }

  const raycast = terrain.runtime.raycast;
  if (mesh.terrainRaycast !== raycast) {
    mesh.terrainRaycast = raycast;
  }
}

function attachTerrainMaterial(
  node: ReturnType<TerrainRenderProps["children"]>,
  terrainNodes: Pick<TerrainHandle, "positionNode">,
) {
  if (!isValidElement<{ attach?: unknown }>(node)) return node;
  const nextKey = `terrain-material-${terrainNodes.positionNode?.id ?? "null"}`;
  if ("attach" in node.props && node.props.attach != null) {
    return cloneElement(node, { key: nextKey });
  }
  return cloneElement(node, { attach: "material", key: nextKey });
}

type MeshRefProps = { meshRef: ForwardedRef<TerrainMesh> };

function TerrainWithHandle({
  meshRef,
  terrain,
  children,
  innerTileSegments,
  maxNodes,
  ...primitiveProps
}: TerrainPropsWithHandle & MeshRefProps) {
  const flipWinding = terrain.topology?.projection?.faceOutward ?? false;
  const mesh = useTerrainMesh(innerTileSegments, maxNodes, flipWinding);
  const { runtime } = terrain;
  useLayoutEffect(() => {
    runtime.mesh = mesh;
    return () => {
      if (runtime.mesh === mesh) runtime.mesh = null;
    };
  }, [runtime, mesh]);
  useImperativeHandle(meshRef, () => mesh, [mesh]);
  const { visible: primitiveVisible = true, ...restPrimitiveProps } = primitiveProps;

  useFrame(() => {
    syncTerrainMesh(mesh, terrain);
  });

  return (
    <TerrainProvider value={terrain}>
      <primitive
        object={mesh}
        visible={terrain.ready && primitiveVisible !== false}
        {...restPrimitiveProps}
      >
        {terrain.ready
          ? attachTerrainMaterial(
              children({
                positionNode: terrain.positionNode,
              }),
              terrain,
            )
          : null}
      </primitive>
    </TerrainProvider>
  );
}

function InternalTerrain(props: TerrainPropsWithoutHandle & MeshRefProps) {
  const {
    children,
    rootSize,
    origin,
    maxLevel,
    innerTileSegments,
    skirtScale,
    elevationScale,
    radius,
    elevation,
    topology,
    terrainFieldFilter,
    getCameraOrigin,
    cameraHysteresis,
    lod,
    priority,
    frameloop,
    onError,
    tasks,
    maxNodes,
    ...primitiveProps
  } = props;

  const terrain = useTerrain({
    rootSize,
    origin,
    maxLevel,
    innerTileSegments,
    skirtScale,
    elevationScale,
    radius,
    elevation,
    topology,
    terrainFieldFilter,
    getCameraOrigin,
    cameraHysteresis,
    lod,
    priority,
    frameloop,
    onError,
    tasks,
    maxNodes,
  });

  return (
    <TerrainWithHandle
      terrain={terrain}
      innerTileSegments={innerTileSegments}
      maxNodes={maxNodes}
      {...primitiveProps}
    >
      {children}
    </TerrainWithHandle>
  );
}

export const Terrain = forwardRef<TerrainMesh, TerrainProps>(function Terrain(props, ref) {
  if (props.terrain) return <TerrainWithHandle {...props} meshRef={ref} />;
  return <InternalTerrain {...props} meshRef={ref} />;
});
