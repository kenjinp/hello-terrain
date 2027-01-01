import { afterEach, describe, expect, it, vi } from "vitest";
import { graph, param, task } from "../index";
import { events } from "./events";
import type { GraphEvent } from "./events.types";

const sampleStartEvent: GraphEvent = {
  type: "task:start",
  runId: "run-1",
  taskId: "task-1",
  at: 1,
  lane: "cpu",
};

describe("events()", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("isolates a throwing catch-all listener and reports the error", () => {
    const reportError = vi.fn();
    vi.stubGlobal("reportError", reportError);

    const bus = events();
    const err = new Error("catch-all boom");
    const received: string[] = [];

    bus.on(() => {
      throw err;
    });
    bus.on(() => {
      received.push("catch-all");
    });
    bus.on("task:start", () => {
      received.push("exact");
    });
    bus.on("task:*", () => {
      received.push("wildcard");
    });

    expect(() => bus.emit(sampleStartEvent)).not.toThrow();
    expect(received).toEqual(["catch-all", "exact", "wildcard"]);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(err);
  });

  it("isolates a throwing exact listener and reports the error", () => {
    const reportError = vi.fn();
    vi.stubGlobal("reportError", reportError);

    const bus = events();
    const err = new Error("exact boom");
    const received: string[] = [];

    bus.on("task:start", () => {
      throw err;
    });
    bus.on("task:start", () => {
      received.push("exact");
    });
    bus.on("task:*", () => {
      received.push("wildcard");
    });

    expect(() => bus.emit(sampleStartEvent)).not.toThrow();
    expect(received).toEqual(["exact", "wildcard"]);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(err);
  });

  it("isolates a throwing wildcard listener and reports the error", () => {
    const reportError = vi.fn();
    vi.stubGlobal("reportError", reportError);

    const bus = events();
    const err = new Error("wildcard boom");
    const received: string[] = [];

    bus.on("task:*", () => {
      throw err;
    });
    bus.on("task:*", () => {
      received.push("wildcard");
    });

    expect(() => bus.emit(sampleStartEvent)).not.toThrow();
    expect(received).toEqual(["wildcard"]);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(err);
  });

  it("falls back to console.error when globalThis.reportError is unavailable", () => {
    vi.stubGlobal("reportError", undefined);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const bus = events();
    const err = new Error("no reportError");
    const received: string[] = [];

    bus.on("task:start", () => {
      throw err;
    });
    bus.on("task:start", () => {
      received.push("exact");
    });

    expect(() => bus.emit(sampleStartEvent)).not.toThrow();
    expect(received).toEqual(["exact"]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(err);
  });
});

describe("graph event isolation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not fail a task or run when lifecycle listeners throw", async () => {
    const reportError = vi.fn();
    vi.stubGlobal("reportError", reportError);

    const g = graph();
    const a = task(() => 42).displayName("a");
    g.add(a);

    const lifecycleEvents: GraphEvent["type"][] = [
      "run:start",
      "task:start",
      "task:finish",
      "run:finish",
    ];
    for (const type of lifecycleEvents) {
      g.on(type, () => {
        throw new Error(`${type} listener boom`);
      });
    }

    const seen: GraphEvent["type"][] = [];
    g.on((e) => {
      seen.push(e.type);
    });

    const report = await g.run({ targets: [a] });

    expect(report.status).toBe("ok");
    expect(g.get(a)).toBe(42);
    expect(seen).toEqual(lifecycleEvents);
    expect(reportError).toHaveBeenCalledTimes(lifecycleEvents.length);
  });

  it("does not break param updates or invalidation when a param:set listener throws", async () => {
    const reportError = vi.fn();
    vi.stubGlobal("reportError", reportError);

    const g = graph();
    const p = param(1).displayName("p");
    const doubled = task((get) => get(p) * 2).displayName("doubled");
    g.add(doubled);

    await g.run({ targets: [doubled] });
    expect(g.get(doubled)).toBe(2);

    const err = new Error("param listener boom");
    const seen: GraphEvent["type"][] = [];
    g.on("param:set", () => {
      throw err;
    });
    g.on("param:set", (e) => {
      seen.push(e.type);
    });

    expect(() => g.set(p, 5)).not.toThrow();
    expect(seen).toEqual(["param:set"]);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(err);

    await g.run({ targets: [doubled] });
    expect(g.get(doubled)).toBe(10);
  });

  it("preserves the task error and still notifies sibling listeners when a task:error listener throws", async () => {
    const reportError = vi.fn();
    vi.stubGlobal("reportError", reportError);

    const g = graph();
    const taskErr = new Error("task boom");
    const listenerErr = new Error("task:error listener boom");
    const failing = task(() => {
      throw taskErr;
    }).displayName("failing");
    g.add(failing);

    const seen: GraphEvent[] = [];
    g.on("task:error", () => {
      throw listenerErr;
    });
    g.on("task:error", (e) => {
      seen.push(e);
    });
    g.on("run:finish", (e) => {
      seen.push(e);
    });

    const report = await g.run({ targets: [failing] });

    expect(report.status).toBe("error");
    expect(seen.map((e) => e.type)).toEqual(["task:error", "run:finish"]);
    expect(seen[0]).toMatchObject({ type: "task:error", error: taskErr });
    expect(seen[1]).toMatchObject({ type: "run:finish", status: "error" });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(listenerErr);
  });
});
