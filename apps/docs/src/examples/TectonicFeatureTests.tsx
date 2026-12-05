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
    const tests = mountFeatureTests(holder.current, { level });
    return () => tests.dispose();
  }, [level]);
  return <div ref={holder} className="not-prose" />;
}
