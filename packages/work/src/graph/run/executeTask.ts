import type { TaskContext } from "../../tasks/task.types";
import { TASK_DEF } from "../../tasks/task.types";
import type { CacheStrategy, Lane } from "../../types";
import { createGet } from "./getters";
import type { RunContext, RunDeps, RunState, TaskNodeRuntime } from "./types";

function taskLane<L extends Lane, Res>(n: TaskNodeRuntime<L, Res>): L {
  return (n.ref[TASK_DEF].options.lane ?? "cpu") as unknown as L;
}

function taskCache<L extends Lane, Res>(n: TaskNodeRuntime<L, Res>): CacheStrategy {
  return (n.ref[TASK_DEF].options.cache ?? ("memo" as CacheStrategy)) as CacheStrategy;
}

function createWork<L extends Lane, Res>(
  task: TaskNodeRuntime<L, Res>,
  workCalled: { value: boolean },
) {
  const prev = task.value;
  return ((fn: (prev: unknown) => unknown) => {
    if (workCalled.value) {
      throw new Error(
        `Task "${task.ref.id}" called work() more than once. Only one work() call is allowed per task.`,
      );
    }
    workCalled.value = true;
    return fn(prev);
  }) as any;
}

function commitDeps<L extends Lane, Res>(
  state: RunState<L, Res>,
  taskId: string,
  nextDeps: Map<string, number>,
) {
  const prevDeps = state.dagGetIncomingIds(taskId);
  let changed = false;

  if (prevDeps) {
    // Remove stale edges
    const toRemove: string[] = [];
    for (const depId of prevDeps) {
      if (!nextDeps.has(depId)) toRemove.push(depId);
    }
    if (toRemove.length) {
      changed = true;
      for (const depId of toRemove) state.dagRemoveEdgeId(depId, taskId);
    }
  }

  // Add new edges
  if (prevDeps) {
    for (const depId of nextDeps.keys()) {
      if (!prevDeps.has(depId)) {
        changed = true;
        state.dagAddEdgeId(depId, taskId);
      }
    }
  } else if (nextDeps.size > 0) {
    changed = true;
    for (const depId of nextDeps.keys()) state.dagAddEdgeId(depId, taskId);
  }

  if (changed) state.markStructureChanged();
}

function finalizeSuccess<L extends Lane, Res>(
  state: RunState<L, Res>,
  ctx: RunContext<L, Res>,
  taskId: string,
  n: TaskNodeRuntime<L, Res>,
  output: unknown,
  versionsSeen: Map<string, number>,
  taskStartedAt: number,
) {
  n.depsKnown = true;
  commitDeps(state, taskId, versionsSeen);
  n.lastDepVersions = versionsSeen;

  n.value = output;
  n.error = undefined;
  n.state = "ready";
  n.version += 1;
  n.lastComputedRunId = ctx.runId;
  ctx.taskCount += 1;
  // During discovery the new edges may not have existed when set() propagated.
  // Keep consumers of a stale result dirty as well, even for a leaf-only run.
  state.dirtyTasks.delete(taskId);
  if (taskCache(n) !== "once") {
    for (const [id, version] of n.lastDepVersions) {
      if (state.currentVersion(id) !== version || state.dirtyTasks.has(id)) {
        state.dirtyTasks.add(taskId);
        break;
      }
    }
  }

  const finishedAt = ctx.nowMs();
  if (state.shouldEmit("task:finish")) {
    state.emit({
      type: "task:finish",
      runId: ctx.runId,
      taskId,
      at: finishedAt,
      durationMs: Math.max(0, finishedAt - taskStartedAt),
    });
  }
}

function finalizeError<L extends Lane, Res>(
  deps: RunDeps,
  state: RunState<L, Res>,
  ctx: RunContext<L, Res>,
  taskId: string,
  n: TaskNodeRuntime<L, Res>,
  error: unknown,
  taskStartedAt: number,
  abort: boolean,
) {
  const erroredAt = ctx.nowMs();
  if (state.shouldEmit("task:error")) {
    state.emit({
      type: "task:error",
      runId: ctx.runId,
      taskId,
      at: erroredAt,
      durationMs: Math.max(0, erroredAt - taskStartedAt),
      error,
    });
  }

  n.error = error;
  n.state = "error";
  ctx.status = ctx.signal.aborted ? "cancelled" : "error";
  if (abort) ctx.controller.abort(error);
}

export async function executeTaskDiscovery<L extends Lane, Res>(
  deps: RunDeps,
  state: RunState<L, Res>,
  ctx: RunContext<L, Res>,
  n: TaskNodeRuntime<L, Res>,
  computeMissing: (taskId: string) => Promise<void>,
): Promise<void> {
  const taskId = n.ref.id;
  const lane = taskLane(n);

  const cache = taskCache(n);
  if (cache !== "none" && n.state === "ready" && !state.isTaskDirty(n)) {
    ctx.cacheHits += 1;
    if (state.shouldEmit("task:cacheHit"))
      state.emit({ type: "task:cacheHit", runId: ctx.runId, taskId, at: ctx.nowMs() });
    return;
  }

  // Retry loop for MissingTaskValueError: compute upstream, then retry.
  while (true) {
    if (ctx.signal.aborted) throw ctx.signal.reason ?? new deps.CancelledError();

    const versionsSeen = new Map<string, number>();
    const workCalled = { value: false };
    const get = createGet({
      deps,
      state,
      ctx,
      taskId,
      versionsSeen,
      workCalled,
    });
    const work = createWork(n, workCalled);

    const sema = ctx.getSemaphore(lane);
    const release = sema ? await sema.acquire() : undefined;
    let releasedEarly = false;
    const taskStartedAt = ctx.nowMs();
    try {
      n.state = "running";
      if (state.shouldEmit("task:start"))
        state.emit({ type: "task:start", runId: ctx.runId, taskId, at: taskStartedAt, lane });

      const taskCtx: TaskContext<L, Res> = {
        lane,
        signal: ctx.signal,
        now: ctx.nowMs,
        resources: ctx.options?.resources as Res | undefined,
      };

      const output = await n.ref[TASK_DEF].compute(get as any, work as any, taskCtx);
      finalizeSuccess(state, ctx, taskId, n, output, versionsSeen, taskStartedAt);
      return;
    } catch (error) {
      if (error instanceof deps.MissingTaskValueError) {
        if (release) {
          releasedEarly = true;
          release();
        }
        await computeMissing(error.taskId);
        continue;
      }

      finalizeError(deps, state, ctx, taskId, n, error, taskStartedAt, true);
      throw error;
    } finally {
      if (release && !releasedEarly) release();
    }
  }
}

export async function executeTaskCompiled<L extends Lane, Res>(
  deps: RunDeps,
  state: RunState<L, Res>,
  ctx: RunContext<L, Res>,
  n: TaskNodeRuntime<L, Res>,
  onUnblockDependent: (dependentId: string) => void,
  onMissing: () => void,
): Promise<void> {
  const taskId = n.ref.id;
  const lane = taskLane(n);

  const sema = ctx.getSemaphore(lane);
  const release = sema ? await sema.acquire() : undefined;
  const taskStartedAt = ctx.nowMs();
  try {
    if (ctx.signal.aborted) throw ctx.signal.reason ?? new deps.CancelledError();

    const versionsSeen = new Map<string, number>();
    const workCalled = { value: false };
    const get = createGet({
      deps,
      state,
      ctx,
      taskId,
      versionsSeen,
      workCalled,
    });
    const work = createWork(n, workCalled);

    n.state = "running";
    if (state.shouldEmit("task:start"))
      state.emit({ type: "task:start", runId: ctx.runId, taskId, at: taskStartedAt, lane });

    const taskCtx: TaskContext<L, Res> = {
      lane,
      signal: ctx.signal,
      now: ctx.nowMs,
      resources: ctx.options?.resources as Res | undefined,
    };

    const output = await n.ref[TASK_DEF].compute(get as any, work as any, taskCtx);
    finalizeSuccess(state, ctx, taskId, n, output, versionsSeen, taskStartedAt);

    const dependents = state.dagGetAdjacenciesIds(taskId);
    if (dependents) for (const dependentId of dependents) onUnblockDependent(dependentId);
  } catch (error) {
    if (error instanceof deps.MissingTaskValueError) {
      // Leave dependents blocked until discovery can resolve the new edge.
      onMissing();
      return;
    }
    finalizeError(deps, state, ctx, taskId, n, error, taskStartedAt, true);
  } finally {
    release?.();
  }
}
