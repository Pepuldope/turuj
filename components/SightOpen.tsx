"use client";

import type { ReactNode } from "react";
import { openPlanPage } from "@/components/PlanStartButton";
import { focusOnMap } from "@/lib/mapFocus";
import type { Poi } from "@/lib/types";

/**
 * A "Na trase uvidíte" card as a button (a tester, 24 Dec 2026: the cards looked tappable and did nothing). It opens
 * the "Zastávky a prestávky" step, where the place can be added as a stop, and shows the place on that step's map
 * (the map replays a focus asked just before it mounts, lib/mapFocus.ts recentFocus).
 */
export function SightOpen({ poi, className, children }: { poi: Pick<Poi, "id" | "location">; className: string; children: ReactNode }) {
  const open = () => {
    openPlanPage("places");
    focusOnMap({ id: `poi-${poi.id}`, location: poi.location, scope: "places" });
  };
  return (
    <button type="button" data-sight-open onClick={open} className={className}>
      {children}
    </button>
  );
}
