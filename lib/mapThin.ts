import type { LatLng, Poi } from "@/lib/types";

/** Places of one kind folded into a single "+N" pin on the map. */
export interface FoldedKind {
  kind: Poi["kind"];
  /** How many places it stands for. */
  n: number;
  /** Where its pin sits: the middle of those places. */
  location: LatLng;
  ids: string[];
}

/** Off-walk places of one kind shown on the map before the rest fold into a "+N" pin. */
export const SHOWN_PER_KIND = 3;

/**
 * Fewer pins on the trip map (Peter, 16 Dec 2026: "too many icons… Trenčiansky hrad has about 30 restaurants near it").
 * Places on the walk and the visitor's own stops always show. Of the places off the walk, the best known few of each
 * kind show (`pop`, then the shorter detour); the rest of that kind fold into one pin, unless that kind is opened.
 */
export function thinPois(pois: readonly Poi[], keep: ReadonlySet<string>, open: ReadonlySet<string>, perKind = SHOWN_PER_KIND): { shown: Poi[]; folded: FoldedKind[] } {
  const shown: Poi[] = [];
  const byKind = new Map<Poi["kind"], Poi[]>();
  for (const p of pois) {
    if (p.detour_min === null || keep.has(p.id) || open.has(p.kind)) shown.push(p);
    else byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
  }
  const folded: FoldedKind[] = [];
  for (const [kind, list] of byKind) {
    const ranked = [...list].sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0) || (a.detour_min ?? 0) - (b.detour_min ?? 0));
    const rest = ranked.slice(perKind);
    shown.push(...ranked.slice(0, perKind));
    // A single left-over place is shown as itself: a "+1" pin saves nothing.
    if (rest.length === 1) shown.push(rest[0]);
    else if (rest.length > 1)
      folded.push({
        kind,
        n: rest.length,
        location: { lat: rest.reduce((t, p) => t + p.location.lat, 0) / rest.length, lon: rest.reduce((t, p) => t + p.location.lon, 0) / rest.length },
        ids: rest.map((p) => p.id),
      });
  }
  return { shown, folded };
}
