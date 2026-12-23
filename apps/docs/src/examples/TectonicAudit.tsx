"use client";

import { mountAudit } from "@/examples/hex/plateSim/scenarios/audit";
import { useEffect, useRef } from "react";

/**
 * The plate simulation's long-run audit (see `hex/plateSim/scenarios/audit.ts`):
 * whole planets run for a billion years and measured as they go.
 */
export default function TectonicAudit({ level = 8, end = 1000 }: { level?: number; end?: number }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!holder.current) return;
    // `?level=9&seeds=4&end=2000&every=250&auto=1` in the address runs one unattended.
    const query = new URLSearchParams(window.location.search);
    const seeds = query.get("seeds")?.split(",").map(Number).filter(Number.isFinite);
    const audit = mountAudit(holder.current, {
      level: Number(query.get("level")) || level,
      end: Number(query.get("end")) || end,
      every: Number(query.get("every")) || undefined,
      seeds: seeds?.length ? seeds : undefined,
    });
    if (query.has("auto")) void audit.start();
    return () => audit.dispose();
  }, [level, end]);
  return <div ref={holder} className="not-prose" />;
}
