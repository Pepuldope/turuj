import { useSyncExternalStore } from "react";
import { EVE_HOUR } from "@/lib/eve";

// Notification choices from /nastavenia (Peter 27 Dec 2026), kept on this device: the hour of the evening-before
// reminder and whether the forecast watch (lib/weatherWatch.ts) may alert. The server is told with each plan.
// All of them are changed on /nastavenia/upozornenia (components/NotificationsPage.tsx).

export const EVE_HOURS = [18, 19, 20, 21] as const;
const HOUR_KEY = "turuj-eve-hour";
const WX_KEY = "turuj-wx-off";
/** Upozornenia page (Peter 28 Dec 2026, option A): the evening reminders and the walk reminders can be switched off as a whole. */
const EVE_OFF_KEY = "turuj-eve-off";
const WALK_OFF_KEY = "turuj-walk-off";
const START_KEY = "turuj-start-off";
export const NOTIFY_EVENT = "turuj-notify-prefs";

/** The hour the evening reminder comes at on this device (19 unless changed). */
export function eveHour(): number {
  try {
    const h = Number(localStorage.getItem(HOUR_KEY));
    return (EVE_HOURS as readonly number[]).includes(h) ? h : EVE_HOUR;
  } catch {
    return EVE_HOUR;
  }
}

/** Weather alerts are on unless turned off here. */
export function weatherAlertsOn(): boolean {
  try {
    return localStorage.getItem(WX_KEY) !== "1";
  } catch {
    return true;
  }
}

/** "Ste na štarte?" at a plan's start time (lib/eveNative.ts startReminder) is on unless turned off here. */
export function startRemindersOn(): boolean {
  try {
    return localStorage.getItem(START_KEY) !== "1";
  } catch {
    return true;
  }
}

/** After a change, plan saved trips again (SettingsPage replanAll -> lib/movePlan.ts replantEve), as for the hour. */
export function setStartReminders(on: boolean): void {
  try {
    if (on) localStorage.removeItem(START_KEY);
    else localStorage.setItem(START_KEY, "1");
  } catch {
    // Storage blocked.
  }
  window.dispatchEvent(new Event(NOTIFY_EVENT));
}

export function setEveHour(h: number): void {
  try {
    if (h === EVE_HOUR) localStorage.removeItem(HOUR_KEY);
    else localStorage.setItem(HOUR_KEY, String(h));
  } catch {
    // Storage blocked: the reminder stays at 19:00.
  }
  window.dispatchEvent(new Event(NOTIFY_EVENT));
}

export function setWeatherAlerts(on: boolean): void {
  try {
    if (on) localStorage.removeItem(WX_KEY);
    else localStorage.setItem(WX_KEY, "1");
  } catch {
    // Storage blocked.
  }
  window.dispatchEvent(new Event(NOTIFY_EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(NOTIFY_EVENT, cb);
  return () => window.removeEventListener(NOTIFY_EVENT, cb);
}

/** The evening hour, live (19 on the server and before hydration). */
export function useEveHour(): number {
  return useSyncExternalStore(subscribe, eveHour, () => EVE_HOUR);
}

/** Weather alerts on or off, live. */
export function useWeatherAlerts(): boolean {
  return useSyncExternalStore(subscribe, weatherAlertsOn, () => true);
}

function flagOn(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "1";
  } catch {
    return true;
  }
}

function setFlag(key: string, on: boolean): void {
  try {
    if (on) localStorage.removeItem(key);
    else localStorage.setItem(key, "1");
  } catch {
    // Storage blocked: stays on.
  }
  window.dispatchEvent(new Event(NOTIFY_EVENT));
}

/** The evening-before reminders come, unless switched off on the Upozornenia page. Each trip keeps its own switch too. */
export const eveRemindersOn = (): boolean => flagOn(EVE_OFF_KEY);
export const setEveReminders = (on: boolean): void => setFlag(EVE_OFF_KEY, on);
/** The trail screen offers its reminders (time to turn back, sunset), unless switched off. */
export const walkRemindersOn = (): boolean => flagOn(WALK_OFF_KEY);
export const setWalkReminders = (on: boolean): void => setFlag(WALK_OFF_KEY, on);

export function useEveReminders(): boolean {
  return useSyncExternalStore(subscribe, eveRemindersOn, () => true);
}

export function useWalkReminders(): boolean {
  return useSyncExternalStore(subscribe, walkRemindersOn, () => true);
}

/** The start-time notification on or off, live. */
export function useStartReminders(): boolean {
  return useSyncExternalStore(subscribe, startRemindersOn, () => true);
}
