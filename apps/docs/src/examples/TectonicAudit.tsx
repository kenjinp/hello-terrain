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
    const audit = mountAudit(holder.current, { level, end });
    return () => audit.dispose();
  }, [level, end]);
  return <div ref={holder} className="not-prose" />;
}
