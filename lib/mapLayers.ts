// Single source of truth for the map: base style, trail colours, and the URLs a
// saved trip needs offline (the map component and lib/tiles.ts both use these).
//
// Base map: OpenFreeMap vector tiles (free, no key, commercial use allowed).
// Marked trails: our own lines in the real KST colours, not a third-party overlay.
import type { TrailMarking } from "@/lib/types";

export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/** OpenFreeMap tiles stop at z14; MapLibre overzooms past that. */
export const VECTOR_MAX_ZOOM = 14;

/**
 * Pixels per screen point the maps draw at: the screen's own, up to 3. From 14 Oct to 30 Nov 2026 this
 * stopped at 2 to keep zooming smooth, but on a phone with 3 (most iPhones, many Androids at 2.6 to 3.5)
 * the map was then stretched by half and its names looked soft next to the page's text (Peter, 30 Nov 2026).
 */
export function mapPixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, 3);
}

/**
 * Pixels per point to draw the maps' own pictures at (trip squares, direction arrows): whole, at least 2,
 * and never fewer than the map draws, so a 3x phone doesn't get 2x pictures stretched by half.
 */
export function mapIconScale(): number {
  return Math.max(2, Math.ceil(mapPixelRatio() - 0.01));
}

/** KST colours as map line colours (brand tokens --trail-*). */
export const MARKING_COLOR: Record<TrailMarking, string> = {
  red: "#c4122f",
  blue: "#1d4fa0",
  green: "#1e7a3e",
  yellow: "#f2c200",
  black: "#1f2430",
};

/** Trails without a known marking: the brand's dusk blue. */
export const DEFAULT_TRACK_COLOR = "#2b4c9b";

export const MARKING_LABEL: Record<TrailMarking, string> = {
  red: "po červenej",
  blue: "po modrej",
  green: "po zelenej",
  yellow: "po žltej",
  black: "po čiernej",
};

export function trackColor(marking: TrailMarking | null | undefined): string {
  return marking ? MARKING_COLOR[marking] : DEFAULT_TRACK_COLOR;
}

/** A style expression or legacy "{name_en}" template, as maplibre's layout "text-field" takes it. */
type TextField = unknown;

/** Names in Slovak where the tiles have them, else the local name. */
export const SLOVAK_NAME: TextField = ["coalesce", ["get", "name:sk"], ["get", "name"]];

/**
 * The base style labels countries and cities in English ("Slovakia", "Budapest") on a Slovak site (night test 23 Dec 2026;
 * Peter agreed to Slovak names). A label field that reads an English or Latin name gets SLOVAK_NAME; any other (a road
 * number, our own layers' "n") is kept, so null.
 */
export function slovakTextField(field: TextField): TextField | null {
  const text = JSON.stringify(field ?? null);
  return /name_en|name:en|name:latin|name_int/.test(text) ? SLOVAK_NAME : null;
}

/** Switches the base map's labels to Slovak names once its style has loaded. Our own layers are left alone. */
export function slovakLabels(map: {
  on(type: "style.load", fn: () => void): unknown;
  getStyle(): { layers?: { id: string; type: string; layout?: Record<string, unknown> }[] } | undefined;
  setLayoutProperty(layer: string, name: string, value: unknown): unknown;
}) {
  map.on("style.load", () => {
    for (const layer of map.getStyle()?.layers ?? []) {
      if (layer.type !== "symbol") continue;
      const next = slovakTextField(layer.layout?.["text-field"]);
      if (next) map.setLayoutProperty(layer.id, "text-field", next);
    }
  });
}
