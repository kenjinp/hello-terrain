import { quadtreeUpdate, type TerrainGraph } from "@hello-terrain/three";
import { useFrame, useThree, type RootState } from "@react-three/fiber";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Vector3 } from "three";
import type { WebGPURenderer } from "three/webgpu";
import type { TerrainOptions, TerrainTask, TerrainVector3Like } from "./types";

const WEBGPU_RENDERER_ERROR =
  "@hello-terrain/react requires a WebGPURenderer (R3F 10: the default <Canvas> or `@react-three/fiber/webgpu`; R3F 8/9: <Canvas gl={...}>).";
const GRAPH_RUN_ERROR = "@hello-terrain/react terrain graph run failed.";

export interface UseTerrainRunnerParams {
  graph: TerrainGraph;
  targets?: readonly TerrainTask[];
  getCameraOrigin?: TerrainOptions["getCameraOrigin"];
  cameraHysteresis?: number;
  priority?: number;
  frameloop?: TerrainOptions["frameloop"];
  onError?: TerrainOptions["onError"];
}

function toVector3Like(
  state: RootState,
  getCameraOrigin?: TerrainOptions["getCameraOrigin"],
): TerrainVector3Like {
  return getCameraOrigin?.(state) ?? state.camera.position;
}

function isWebGpuRenderer(renderer: unknown): renderer is WebGPURenderer {
  return typeof renderer === "object" && renderer !== null && "backend" in renderer;
}

export function useTerrainRunner({
  graph,
  targets,
  getCameraOrigin,
  priority = 0,
  frameloop = "always",
  onError,
  cameraHysteresis = 0.05,
}: UseTerrainRunnerParams) {
  const invalidateCanvas = useThree((state) => state.invalidate);
  const requested = useRef(true);
  const graphRef = useRef(graph);
  const targetsRef = useRef(targets);
  const getCameraOriginRef = useRef(getCameraOrigin);
  const lastCameraOriginRef = useRef<Vector3 | null>(null);
  const nextCameraOriginRef = useRef<Vector3 | null>(null);
  const runningRef = useRef(false);
  const generationRef = useRef(0);
  const runAbortControllerRef = useRef<AbortController | null>(null);
  const runPromiseRef = useRef<Promise<void> | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const onErrorRef = useRef(onError);
  const revision = useRef(0);
  const failedRevision = useRef<number | null>(null);
  const invalidRenderer = useRef(false);

  useLayoutEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const invalidate = useCallback(() => {
    requested.current = true;
    invalidateCanvas();
  }, [invalidateCanvas]);

  useLayoutEffect(() => {
    if (frameloop === "demand") invalidate();
  }, [graph, frameloop, invalidate]);

  function reportError(cause: unknown, task?: string) {
    const failure = cause instanceof Error ? cause : new Error(String(cause), { cause });
    setError(failure);
    if (onErrorRef.current) onErrorRef.current(failure, { task });
    else console.error(failure);
  }

  const stopCurrentRun = useCallback(async () => {
    const activeController = runAbortControllerRef.current;
    if (activeController && !activeController.signal.aborted) {
      activeController.abort(new Error("Terrain runner stopped"));
    }
    const activeRun = runPromiseRef.current;
    if (activeRun) {
      await activeRun.catch(() => {});
    }
  }, []);

  const updateCameraOrigin = useCallback(
    (state: RootState, activeGraph: TerrainGraph) => {
      const activeGetCameraOrigin = getCameraOriginRef.current;
      const cameraOrigin = toVector3Like(state, activeGetCameraOrigin);
      // Reuse one scratch vector per runner instead of allocating every frame.
      const nextOrigin = (nextCameraOriginRef.current ??= new Vector3());
      nextOrigin.set(cameraOrigin.x, cameraOrigin.y, cameraOrigin.z);
      const lastOrigin = lastCameraOriginRef.current;
      const hysteresisSq = cameraHysteresis * cameraHysteresis;

      if (
        !lastOrigin ||
        (!lastOrigin.equals(nextOrigin) && lastOrigin.distanceToSquared(nextOrigin) >= hysteresisSq)
      ) {
        const { x, y, z } = nextOrigin;
        // The first updater can receive the shared param default.
        activeGraph.set(quadtreeUpdate, (prev) => ({
          ...prev,
          cameraOrigin: { x, y, z },
        }));
        if (lastOrigin) {
          lastOrigin.copy(nextOrigin);
        } else {
          lastCameraOriginRef.current = nextOrigin.clone();
        }
      }
    },
    [cameraHysteresis],
  );

  const finishRun = useCallback(
    (activeRunController: AbortController, activeGeneration: number) => {
      if (runAbortControllerRef.current === activeRunController) {
        runAbortControllerRef.current = null;
        runPromiseRef.current = null;
      }
      if (generationRef.current === activeGeneration) {
        runningRef.current = false;
      }
    },
    [],
  );

  useLayoutEffect(() => {
    getCameraOriginRef.current = getCameraOrigin;
  }, [getCameraOrigin]);

  useLayoutEffect(() => {
    void stopCurrentRun();
    graphRef.current = graph;
    targetsRef.current = targets;
    lastCameraOriginRef.current = null;
    runningRef.current = false;
    generationRef.current += 1;
    setError(null);
    invalidRenderer.current = false;
    failedRevision.current = null;

    return () => {
      generationRef.current += 1;
      runningRef.current = false;
      void stopCurrentRun();
    };
  }, [graph, stopCurrentRun, targets]);

  useLayoutEffect(
    () =>
      graph.on("param:set", () => {
        revision.current++;
        if (frameloop === "demand") invalidate();
      }),
    [graph, frameloop, invalidate],
  );

  useFrame((state) => {
    if (runningRef.current || (frameloop === "demand" && !requested.current)) return;
    requested.current = false;

    // R3F 10 exposes the renderer as `state.renderer` and deprecates
    // `state.gl` (reading it in WebGPU mode logs a notice); R3F 8/9 only
    // have `state.gl`. Written to typecheck against either version's types.
    const renderer = ("renderer" in state ? state.renderer : undefined) ?? state.gl;
    if (!isWebGpuRenderer(renderer)) {
      if (!invalidRenderer.current) {
        invalidRenderer.current = true;
        reportError(new Error(WEBGPU_RENDERER_ERROR));
      }
      return;
    }
    if (invalidRenderer.current) {
      invalidRenderer.current = false;
      revision.current++;
    }

    const activeGraph = graphRef.current;
    try {
      updateCameraOrigin(state, activeGraph);
      // The camera write belongs to this run, not a pending demand run.
      requested.current = false;
    } catch (cause) {
      if (failedRevision.current !== revision.current) {
        failedRevision.current = revision.current;
        reportError(cause);
      }
      return;
    }
    const inputRevision = revision.current;
    if (failedRevision.current === inputRevision) return;

    const activeGeneration = generationRef.current;
    const activeRunController = new AbortController();
    runningRef.current = true;
    runAbortControllerRef.current = activeRunController;

    runPromiseRef.current = (async () => {
      // A task failure can also cancel sibling tasks. Preserve the first
      // cause for our run, even when work reports the run as cancelled.
      const failures = new Map<string, { error: unknown; taskId: string }>();
      const unsubscribe = activeGraph.on("task:error", (event) => {
        if (!failures.has(event.runId)) failures.set(event.runId, event);
      });
      let task: string | undefined;
      try {
        const report = await activeGraph.run({
          targets: targetsRef.current,
          signal: activeRunController.signal,
          resources: { renderer },
        });
        if (activeRunController.signal.aborted) return;
        const failure = failures.get(report.runId);
        if (failure) {
          task = failure.taskId;
          throw failure.error;
        }
        if (report.status !== "ok") throw new Error(GRAPH_RUN_ERROR);
        failedRevision.current = null;
        setError(null);
      } catch (cause) {
        if (activeRunController.signal.aborted) return;
        failedRevision.current = inputRevision;
        reportError(cause, task);
      } finally {
        unsubscribe();
        finishRun(activeRunController, activeGeneration);
        if (!activeRunController.signal.aborted && frameloop === "demand") invalidateCanvas();
      }
    })();
  }, priority);

  return { stopCurrentRun, error, invalidate };
}
