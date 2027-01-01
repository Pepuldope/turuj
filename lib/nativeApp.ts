"use client";

import { useEffect, useState } from "react";

// The Túruj iPhone app (ios/) shows these same pages in its own window and adds what a browser can't do:
// recording the walk with the phone locked, reminders planned on the phone (they come without signal),
// keeping the screen on. The app puts `window.TurujApp` on every page before the page's own scripts run
// (ios/Turuj/Bridge.swift); in a browser it is simply not there and every helper here says "no app".

/** What the app puts on the page. `call` sends one command and resolves with the app's answer. */
export interface NativeApp {
  platform: "ios";
  version: string;
  /** Grows when the app learns a command, so a page can tell what an older app can't do. */
  api: number;
  /** What this app build can do ("reminders", "widget", "track"). 1.0 has only "reminders": the widget and walk recording come later (Peter 22 Dec 2026). */
  features?: readonly string[];
  call: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

export function nativeApp(): NativeApp | null {
  if (typeof window === "undefined") return null;
  const app = (window as unknown as { TurujApp?: NativeApp }).TurujApp;
  return app && typeof app.call === "function" ? app : null;
}

/** Whether this app build records walks (1.0 doesn't: the recording buttons and list stay hidden). */
export function canRecord(app: NativeApp | null): boolean {
  return !!app?.features?.includes("track");
}

/** Whether this app build can save a recorded walk to Apple Health (ios/HEALTH.md; off until the HealthKit capability is on). */
export function canSaveToHealth(app: NativeApp | null): boolean {
  return canRecord(app) && !!app?.features?.includes("health");
}

/**
 * Whether this app build shows the walk on the lock screen and in the Dynamic Island (a Live Activity, app 1.1 on).
 * The page then sends the walk's plan with "track.start" (lib/wayAhead.ts livePlan) and "live.turned" when the
 * group turns back early; the app ends the Live Activity with the recording.
 */
export function canLiveActivity(app: NativeApp | null): boolean {
  return canRecord(app) && !!app?.features?.includes("liveActivity");
}

/**
 * Whether this app build signs in with Apple and with Google (app 1.2 on, plan C301). They come together: App Review
 * 4.8 wants a private option such as Apple wherever Google is offered. Older builds keep email and password only.
 */
export function canSignIn(app: NativeApp | null): boolean {
  return !!app?.features?.includes("signin");
}

/** What Apple's sheet gave the app: the token to check, a code for deleting the account, and the name on first use. */
export interface AppleAnswer {
  identityToken: string;
  authorizationCode: string;
  name: string | null;
}

/** A random nonce: the app hands Apple its SHA-256, the server checks the token carries it. */
export function newNonce(): string {
  const a = crypto.getRandomValues(new Uint8Array(24));
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Apple's sign-in sheet. null when the person closed it; throws when the app could not show it. */
export async function askApple(nonce: string): Promise<AppleAnswer | null> {
  const got = (await nativeApp()?.call("signin.apple", { nonce })) as Partial<AppleAnswer> & { cancelled?: boolean } | null;
  if (!got || got.cancelled) return null;
  if (typeof got.identityToken !== "string") throw new Error("no token");
  return { identityToken: got.identityToken, authorizationCode: String(got.authorizationCode ?? ""), name: typeof got.name === "string" && got.name ? got.name : null };
}

/** Our Google sign-in in Apple's sheet; the ticket and verifier to swap for a session. null when closed. */
export async function askGoogle(lang: string): Promise<{ ticket: string; verifier: string } | { error: string } | null> {
  const got = (await nativeApp()?.call("signin.google", { lang })) as { ticket?: string; verifier?: string; error?: string; cancelled?: boolean } | null;
  if (!got || got.cancelled) return null;
  if (got.error) return { error: got.error };
  return typeof got.ticket === "string" && typeof got.verifier === "string" ? { ticket: got.ticket, verifier: got.verifier } : { error: "app" };
}

/**
 * Whether this app build can get forecast-got-worse alerts by Apple push (app 1.2 on, C314). The page then hands the
 * server the plan's watch with the app's push token (lib/eveNative.ts); the evening reminder itself stays on the phone.
 */
export function canWeatherAlerts(app: NativeApp | null): boolean {
  return !!app?.features?.includes("weatherAlerts");
}

/** The app's Apple push token, or null (notifications off, no signal, an older app). */
export async function nativePushToken(): Promise<{ apns: string; env: "production" | "sandbox" } | null> {
  const app = nativeApp();
  if (!canWeatherAlerts(app)) return null;
  try {
    const got = (await app!.call("push.token")) as { token?: unknown; env?: unknown } | null;
    if (typeof got?.token !== "string" || !/^[0-9a-f]{64,200}$/.test(got.token)) return null;
    return { apns: got.token, env: got.env === "sandbox" ? "sandbox" : "production" };
  } catch {
    return null;
  }
}

/** The app once the page knows it runs inside it; null on the server, in a browser, and for the first render. */
export function useNativeApp(): NativeApp | null {
  const [app, setApp] = useState<NativeApp | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setApp(nativeApp());
  }, []);
  return app;
}

/** The app's news for the page ("track": a new point of the walk; "front": the app is on screen again). */
export function onNativeEvent(type: string, fn: (detail: Record<string, unknown>) => void): () => void {
  const listener = (e: Event) => {
    const detail = (e as CustomEvent<Record<string, unknown>>).detail;
    if (detail && detail.type === type) fn(detail);
  };
  window.addEventListener("turujapp", listener);
  return () => window.removeEventListener("turujapp", listener);
}

// Reminders planned on the phone itself.

export interface NativeReminder {
  /** One per kind in a group: planning the group again replaces them. */
  kind: string;
  /** When it comes, ms since 1970. Items in the past are dropped by the app. */
  at: number;
  title: string;
  body: string;
  /** The page of ours a tap opens ("/ulozene?na-trase=krivan"). */
  url: string;
}

/** The walk's two reminders and the evening-before one are separate groups, so each can be dropped on its own. */
export const walkGroup = (slug: string) => `walk:${slug}`;
export const eveGroup = (key: string) => `eve:${key}`;

/**
 * Replaces the group's reminders. The first call shows iPhone's "allow notifications" question.
 * "denied": notifications are off for Túruj; "failed": the app did not answer.
 */
export async function setNativeReminders(group: string, items: NativeReminder[]): Promise<"planned" | "denied" | "failed"> {
  const app = nativeApp();
  if (!app) return "failed";
  try {
    const got = (await app.call("reminders.set", { group, items })) as { permission?: string; planned?: number } | null;
    // Allowed, but the phone took none of them: not planned.
    if (got?.permission === "granted" && got.planned === 0 && items.length > 0) return "failed";
    return got?.permission === "granted" ? "planned" : got?.permission === "denied" ? "denied" : "failed";
  } catch {
    return "failed";
  }
}

export async function cancelNativeReminders(group: string, kind?: string): Promise<void> {
  try {
    await nativeApp()?.call("reminders.cancel", { group, ...(kind ? { kind } : {}) });
  } catch {
    // The app did not answer: the reminder may still come; it says "if you're already on the way back, all good".
  }
}

/** Has the person already allowed notifications for the app? "default": never asked. */
export async function nativeNotifications(): Promise<"granted" | "denied" | "default"> {
  try {
    const info = (await nativeApp()?.call("info")) as { notifications?: string } | undefined;
    return info?.notifications === "granted" ? "granted" : info?.notifications === "denied" ? "denied" : "default";
  } catch {
    return "default";
  }
}

// The recorded walk.

/** A walk the app recorded, or is recording (no `endedAt`). Distances in metres, times in ms since 1970. */
export interface NativeTrack {
  id: string;
  slug: string;
  name: string;
  startedAt: number;
  endedAt?: number;
  points: number;
  distanceM: number;
  ascentM: number;
}

export type RecordingStatus = (NativeTrack & { recording: true }) | { recording: false };

function asTrack(v: unknown): NativeTrack | null {
  const t = v as Partial<NativeTrack> | null;
  if (!t || typeof t.id !== "string" || typeof t.startedAt !== "number") return null;
  return {
    id: t.id,
    slug: String(t.slug ?? ""),
    name: String(t.name ?? ""),
    startedAt: t.startedAt,
    ...(typeof t.endedAt === "number" ? { endedAt: t.endedAt } : {}),
    points: Number(t.points) || 0,
    distanceM: Number(t.distanceM) || 0,
    ascentM: Number(t.ascentM) || 0,
  };
}

/** What the app says about the walk being recorded, from an answer or from a "track" event. */
export function asRecording(v: unknown): RecordingStatus {
  const t = (v as { recording?: boolean } | null)?.recording === true ? asTrack(v) : null;
  return t ? { ...t, recording: true } : { recording: false };
}

export function asTracks(v: unknown): NativeTrack[] {
  return Array.isArray(v) ? v.map(asTrack).filter((t): t is NativeTrack => t !== null) : [];
}

/** A recording that was just ended: its numbers, and whether the app kept it (too short ones are dropped). */
export type EndedWalk = NativeTrack & { kept: boolean };

/**
 * Ends the recording if it is this trip's (the walker tapped "Ukončiť" on the trail screen) and says what was walked,
 * for the done screen. Another trip's goes on (null), and so does nothing when nothing was recording (null).
 */
export async function stopRecordingOf(slug: string): Promise<EndedWalk | null> {
  const app = nativeApp();
  if (!app) return null;
  try {
    const now = asRecording(await app.call("track.status"));
    if (now.recording && now.slug === slug) {
      const got = (await app.call("track.stop")) as { kept?: boolean; id?: string; endedAt?: number } | null;
      // "Ukladať túry do Zdravia" on: straight to Health (lib/healthPref.ts; imported late to keep this file's imports light).
      if (got?.kept) void import("@/lib/healthPref").then((m) => m.autoSaveToHealth(got));
      const { recording: _r, ...walk } = now;
      void _r;
      return { ...walk, id: typeof got?.id === "string" ? got.id : walk.id, endedAt: typeof got?.endedAt === "number" ? got.endedAt : Date.now(), kept: got?.kept === true };
    }
  } catch {
    // The app did not answer: the recording goes on and can be ended from the trail screen.
  }
  return null;
}

/** How long a recorded walk took, in minutes (a running one: up to `now`). */
export function trackMinutes(t: NativeTrack, now: number): number {
  return Math.max(0, Math.round(((t.endedAt ?? now) - t.startedAt) / 60_000));
}

// Apple Health (write only: the app never reads from Health).

export type HealthSave = "saved" | "already" | "denied" | "unavailable" | "empty" | "running" | "error";

/** Saves a finished walk to Health as a hike. The first call shows iPhone's Health permission sheet. */
export async function saveToHealth(id: string): Promise<HealthSave> {
  try {
    const got = (await nativeApp()?.call("health.save", { id })) as { state?: string } | undefined;
    const known: HealthSave[] = ["saved", "already", "denied", "unavailable", "empty", "running", "error"];
    return known.includes(got?.state as HealthSave) ? (got!.state as HealthSave) : "error";
  } catch {
    return "error";
  }
}

/** Is this walk already in Health? False when the app can't tell. */
export async function savedInHealth(id: string): Promise<boolean> {
  try {
    const got = (await nativeApp()?.call("health.status", { id })) as { saved?: boolean } | undefined;
    return got?.saved === true;
  } catch {
    return false;
  }
}
