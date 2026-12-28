"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { closedOn, todayIsoDate } from "@/lib/closedToday";
import type { ClosedRange } from "@/lib/closedToday";

const noop = () => () => {};
/** Today's Slovak date in the browser; null while the page is still the cached HTML. */
const useToday = () => useSyncExternalStore(noop, () => todayIsoDate(), () => null);

/**
 * One tile of a town row. The page is built once in rank order; here the browser moves a trip whose
 * closure covers today to the end of the row (flex `order`, same order among the rest). The
 * tile stays in the HTML and keeps its closure pill, nothing is hidden.
 */
export function ClosedSinks({ range, children }: { range: ClosedRange[] | null; children: ReactNode }) {
  const today = useToday();
  const closed = today !== null && closedOn(range, today);
  const ref = useRef<HTMLDivElement>(null);

  // The row snaps (`snap-mandatory`), and the browser keeps the snapped tile in view when it moves:
  // when the first tile sinks to the end, the row followed it and opened scrolled to the far right.
  // Once the tiles have moved, put the row back at its start.
  useEffect(() => {
    if (!closed) return;
    const row = ref.current?.parentElement;
    if (!row) return;
    const id = requestAnimationFrame(() => row.scrollTo({ left: 0, behavior: "instant" }));
    return () => cancelAnimationFrame(id);
  }, [closed]);

  return (
    <div ref={ref} className="flex-none snap-start" style={closed ? { order: 1 } : undefined}>
      {children}
    </div>
  );
}
