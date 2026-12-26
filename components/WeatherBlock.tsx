"use client";

import { useState } from "react";
import type { DayPlan } from "@/lib/dayPlan";
import { useCachedJson } from "@/lib/useDriveRoute";
import { FORECAST_DAYS } from "@/lib/weather";
import type { WeatherForecast } from "@/lib/weather";
import type { LatLng } from "@/lib/types";

type Goal = (LatLng & { ele: number | null; name: string }) | null;

const DAY = 86400000;

/** The /api/weather address for a place (and its height), the same one the trip page and the saved trip use. */
export function weatherUrl(p: LatLng, alt?: number | null): string {
  return `/api/weather?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}${alt ? `&alt=${Math.round(alt)}` : ""}`;
}

export interface TripWeather {
  /** At the trail start (asked for at its height when known); null until loaded or out of range. */
  below: WeatherForecast | null;
  /** Up at the goal, for its height. */
  above: WeatherForecast | null;
  loading: boolean;
  /** The trail start's forecast whatever day is picked: the day strip marks the bad days in it even when a day past the forecast is picked. */
  strip: WeatherForecast | null;
  /** The forecast addresses (start, goal), kept with a saved trip so its page can load a fresh forecast. */
  urls: { below: string; above: string | null } | null;
  /** The forecast could not be loaded (MET Norway down or busy): said out loud, never read as "nothing to worry about" (review A23). */
  failed: boolean;
  /** The goal's forecast could not be loaded while the start's came: the summit's wind and cold are unknown (outside review, Dec 2026). */
  aboveFailed: boolean;
}

/** The forecast for the day of the walk, at the start and up at the goal; nothing beyond the forecast range. */
export function useTripWeather(plan: DayPlan | null, start: LatLng | null, goal: Goal, startEle: number | null): TripWeather {
  const [now] = useState(() => Date.now());
  const inRange = !!plan && !!start && plan.hikeStart.getTime() - now < FORECAST_DAYS * DAY && plan.hikeEnd.getTime() > now;
  // One request either way: the same URL is shared and cached.
  const belowUrl = start ? weatherUrl(start, startEle) : null;
  const aboveUrl = goal?.ele ? weatherUrl(goal, goal.ele) : null;
  const below = useCachedJson<WeatherForecast>(belowUrl);
  const above = useCachedJson<WeatherForecast>(inRange ? aboveUrl : null);
  return {
    below: inRange ? below.data : null,
    above: above.data,
    loading: inRange && below.status === "loading",
    strip: below.data,
    urls: belowUrl ? { below: belowUrl, above: aboveUrl } : null,
    failed: below.status === "error",
    aboveFailed: inRange && !!aboveUrl && above.status === "error" && below.status !== "error",
  };
}

export { wetText } from "@/lib/kedyWarnings";
