"use client";

import { mountFeatureTests } from "@/examples/hex/plateSim/scenarios/page";
import { useEffect, useRef } from "react";

/**
 * The plate simulation's feature tests (see `hex/plateSim/scenarios`): each
 * of Earth's tectonic features set up alone and measured. The page is plain
 * DOM with a renderer of its own, so this component only gives it a place
 * to live.
 */
export default function TectonicFeatureTests({ level = 7 }: { level?: number }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!holder.current) return;
    // `?level=8&only=rift,margin&auto=1` in the address runs a chosen few unattended.
    const query = new URLSearchParams(window.location.search);
    const tests = mountFeatureTests(holder.current, {
      level: Number(query.get("level")) || level,
      only: query.get("only")?.split(",").filter(Boolean),
      autoStart: query.has("auto"),
      openReport: query.has("auto"),
    });
    return () => tests.dispose();
  }, [level]);
  return <div ref={holder} className="not-prose" />;
}
