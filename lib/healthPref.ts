import { useSyncExternalStore } from "react";
import { canSaveToHealth, nativeApp, saveToHealth } from "@/lib/nativeApp";
import type { NativeApp } from "@/lib/nativeApp";

// "Ukladať túry do Zdravia" on /nastavenia (Peter 28 Dec 2026: "should there not be an option in settings?").
// Kept on this device: the time it was turned on. Walks that end after that go to Apple Health by themselves;
// so does a walk from the last day when it is turned on, which also makes iPhone ask for Health access right away.

const KEY = "turuj-health-auto";
/** The one question after the first recorded walk ("Ukladať túry do Zdravia?") was answered or dismissed. */
const ASKED_KEY = "turuj-health-asked";
const EVENT = "turuj-health-pref";
/** Turning it on also saves walks that ended this long before, so the walk just done counts. */
export const HEALTH_LOOKBACK_MS = 24 * 3600_000;

/** Since when finished walks are saved by themselves (ms since 1970), or null when off. */
export function healthAutoSince(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function setHealthAuto(on: boolean, now = Date.now()): void {
  try {
    if (on) localStorage.setItem(KEY, String(now - HEALTH_LOOKBACK_MS));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the switch stays off and the button on each walk still works.
  }
  window.dispatchEvent(new Event(EVENT));
  void tellApp(on);
}

/**
 * App build 12 on ("healthAuto"): the app itself saves each walk when it ends and can show Apple's Health sheet
 * without a walk. Older builds: the page saves after the walk, and the first save is what asks.
 */
export function appSavesItself(app: NativeApp | null): boolean {
  return canSaveToHealth(app) && !!app?.features?.includes("healthAuto");
}

async function tellApp(on: boolean): Promise<void> {
  const app = nativeApp();
  if (!appSavesItself(app)) return;
  try {
    await app!.call("health.auto", { on });
  } catch {
    // The app did not answer: the page still saves after each walk.
  }
}

/** Keeps the app's own switch in step with this one (it was turned on before build 12, or storage was cleared). */
export function syncHealthAuto(): Promise<void> {
  return tellApp(healthAutoSince() !== null);
}

/** Apple's Health sheet now (build 12 on); the answer as health.status gives it, or null when this build can't ask. */
export async function askHealthAccess(): Promise<string | null> {
  const app = nativeApp();
  if (!appSavesItself(app)) return null;
  try {
    const got = (await app!.call("health.ask")) as { permission?: string } | null;
    return typeof got?.permission === "string" ? got.permission : null;
  } catch {
    return null;
  }
}

/** Ask "Ukladať túry do Zdravia?" after this walk? Only once, only when the switch is off. Pure, for the test. */
export function healthAskDue(canSave: boolean, since: number | null, asked: boolean): boolean {
  return canSave && since === null && !asked;
}

export function healthAsked(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return true;
  }
}

export function markHealthAsked(): void {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // Storage blocked: the question may come again after the next walk.
  }
}

/** Should this finished walk be saved by itself? Pure, for the test. */
export function autoSaves(since: number | null, endedAt: number | undefined): boolean {
  return since !== null && typeof endedAt === "number" && endedAt >= since;
}

/**
 * Saves the walk to Health when the switch is on and the app can; says what happened, or null when it didn't try.
 * Build 12 has already saved it when the walk ended: this answers "already" then (one workout only).
 */
export async function autoSaveToHealth(walk: { id?: unknown; endedAt?: unknown }) {
  const app = nativeApp();
  if (!canSaveToHealth(app) || typeof walk.id !== "string") return null;
  if (!autoSaves(healthAutoSince(), typeof walk.endedAt === "number" ? walk.endedAt : undefined)) return null;
  return saveToHealth(walk.id);
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export function useHealthAuto(): boolean {
  return useSyncExternalStore(subscribe, () => healthAutoSince() !== null, () => false);
}
