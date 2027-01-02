"use client";

import { pickCustom } from "@/lib/customSaved";
import { noteOpenedPlan } from "@/lib/openPlan";
import type { SavedTrip } from "@/lib/savedTrips";
import { useTripSettings } from "@/lib/tripSettings";
import { setTripStops } from "@/lib/tripStops";
import { useUserLocation } from "@/lib/userLocation";

/**
 * Puts a saved plan's own day, time, start, stops and custom route back on the trip page, as a tap on it in Moje výlety
 * does. Shared by Moje výlety (then the page opens on Váš deň) and the intro page's "Môj plán" (Peter's pick P1, 2 Jan 2027).
 */
export function useApplySaved(): (trip: SavedTrip) => void {
  const { openPlan } = useTripSettings();
  const { setManualStart } = useUserLocation();
  return (trip) => {
    // openPlan, not update: the home list's own day comes back when the visitor returns to it (lib/tripSettings.tsx).
    openPlan({ date: trip.date, time: trip.time, ...(trip.travel ? { travel: trip.travel } : {}), ...(trip.withKids !== undefined ? { withKids: trip.withKids } : {}) });
    if (trip.start) setManualStart(trip.start, "remembered");
    setTripStops(trip.slug, trip.stops ?? []);
    noteOpenedPlan(trip);
    // A day on a custom route opens with that route picked again (kept in this list, or put back if it was deleted).
    if (trip.custom) pickCustom(trip.custom);
  };
}
