"use client";

import { useMemo } from "react";
import { estimateDriveMin, transitMinutes } from "@/lib/drive";
import type { StopRide } from "@/lib/stopPick";
import { useTripDay } from "@/lib/tripSettings";
import { useDriveRoute } from "@/lib/useDriveRoute";
import { useUserLocation } from "@/lib/userLocation";
import type { LatLng, TransitStop } from "@/lib/types";

/**
 * The ride from the visitor's start to each stop of the trip (same order as `stops`): an estimate from the road time,
 * for a bus and a train alike. Túruj keeps no timetable of its own; cp.sk and the maps show the exact connection
 * (Peter, 10 Dec 2026). Null while it is unknown: no start, or the route is still loading, so nothing shows a
 * stand-in that then jumps. The estimate uses the road time to the trail start, as the stops all stand within a
 * short walk of it.
 */
export function useStopRides(stops: readonly TransitStop[], trailStart: LatLng | null): (StopRide | null)[] | null {
  const { start } = useUserLocation();
  const { date, time } = useTripDay();
  const target = trailStart ?? stops[0]?.location ?? null;
  const road = useDriveRoute(start && stops.length ? start : null, target);
  const roadMin = road.route?.durationMin ?? (road.status === "error" && start && target ? estimateDriveMin(start, target) : null);

  return useMemo(() => {
    if (!start || !stops.length || roadMin === null || !date || !time) return null;
    const estimate: StopRide = { rideMin: transitMinutes(roadMin), approx: true };
    return stops.map(() => estimate);
  }, [start, stops, roadMin, date, time]);
}
