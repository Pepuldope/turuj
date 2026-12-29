import type { Map as MlMap } from "maplibre-gl";

/**
 * A finger on the map keeps moving it while the map's box changes size (Peter, 29 Dec 2026: on the phone steps the first
 * touch grows the map, and people's first drag then did nothing). MapLibre's resize() calls stop(), which ends any
 * drag or pinch under way; here a resize stops only an animation and leaves the gesture running. Covers MapLibre's own
 * size watcher too, since it calls the map's resize(). `_stop` is not public: without it the map resizes as before.
 */
export function keepGesturesOnResize(map: MlMap): void {
  const m = map as unknown as { stop: () => MlMap; _stop?: (allowGestures?: boolean) => MlMap };
  if (typeof m._stop !== "function") return;
  const own = map.resize.bind(map);
  map.resize = ((eventData?: unknown, constrainTransform?: boolean) => {
    m.stop = () => m._stop!(true);
    try {
      return own(eventData, constrainTransform);
    } finally {
      delete (m as { stop?: unknown }).stop;
    }
  }) as MlMap["resize"];
}

/** Sent on a phone step's map box just before a touch grows it, with the height it grows to. */
export const MAP_GROW = "turuj:map-grow";
