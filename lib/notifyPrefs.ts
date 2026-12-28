import { useSyncExternalStore } from "react";
import { EVE_HOUR } from "@/lib/eve";

// Notification choices from /nastavenia (Peter 27 Dec 2026), kept on this device: the hour of the evening-before
// reminder and whether the forecast watch (lib/weatherWatch.ts) may alert. The server is told with each plan.

export const EVE_HOURS = [18, 19, 20, 21] as const;
const HOUR_KEY = "turuj-eve-hour";
const WX_KEY = "turuj-wx-off";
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

/** The start-time notification on or off, live. */
export function useStartReminders(): boolean {
  return useSyncExternalStore(subscribe, startRemindersOn, () => true);
}
