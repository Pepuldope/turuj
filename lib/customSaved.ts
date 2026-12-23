"use client";

import { useSyncExternalStore } from "react";

/**
 * Custom routes saved on this device (preview: localStorage only; syncing comes with accounts). Only the route's own
 * points and place names, nothing about the visitor. Read by the route page and by the trip's route list (option A,
 * Peter 23 Dec 2026: saved routes are rows of the list, "+ Vlastná trasa" the last row).
 */
export const SAVED_KEY = "turuj-custom-routes";

export interface SavedRoute {
  /** The trip page the route was made on. */
  place: string;
  mode: "car" | "bus";
  /** [lon, lat] */
  start: [number, number];
  points: [number, number][];
  closed: boolean;
  min: number;
  m: number;
  up?: number;
  /** Names of the picked places, in walking order. */
  names?: string[];
}

const isRoute = (e: unknown): e is SavedRoute => {
  const r = e as SavedRoute;
  return !!r && typeof r.place === "string" && Array.isArray(r.start) && Array.isArray(r.points) && typeof r.min === "number" && typeof r.m === "number";
};

/** Every saved route, oldest first, keeping their places in the list (a row links to its index). */
export function readSaved(): SavedRoute[] {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.map((e) => (isRoute(e) ? e : null)).filter((e): e is SavedRoute => e !== null) : [];
  } catch {
    return [];
  }
}

const subscribe = (on: () => void) => {
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
};
/** The saved list as stored (a string, so React can compare it); empty on the server and the first client draw. */
export function useSavedText(): string {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(SAVED_KEY) ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
}
