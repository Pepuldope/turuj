import { eveMessage } from "@/lib/eve";
import { startRemindersOn, weatherAlertsOn } from "@/lib/notifyPrefs";
import type { EveJob } from "@/lib/eve";
import { canRecord, cancelNativeReminders, eveGroup, nativeApp, nativePushToken, setNativeReminders } from "@/lib/nativeApp";
import type { NativeReminder } from "@/lib/nativeApp";
import { tr } from "@/lib/lang";
import type { WeatherForecast } from "@/lib/weather";

// The evening-before reminder in the iPhone app: planned on the phone itself, so it comes without signal.

/** The phone keeps its own reminders, so in the app a trip can be far ahead; the forecast is added on a later visit. */
export const EVE_NATIVE_AHEAD_MS = 370 * 24 * 3600_000;
/**
 * The phone shows the text as written, maybe days later: weather goes in only when the reminder comes within this
 * time (outside review, Dec 2026: a forecast up to 9 days old read as tomorrow's weather). Later visits add it.
 */
export const EVE_WEATHER_FRESH_MS = 36 * 3600_000;
/** A forecast that takes longer than this is not worth holding on for. */
const FORECAST_WAIT_MS = 15_000;

/** The latest change per plan: a forecast that arrives after the reminder was cancelled or set again is dropped. */
const latest = new Map<string, number>();

const next = (key: string) => {
  const n = (latest.get(key) ?? 0) + 1;
  latest.set(key, n);
  return n;
};

/**
 * Plans the reminder at once, then writes it again with the weather when the forecast arrives. It used to wait for
 * the forecast first: with a weak signal and the phone locked meanwhile, nothing was planned (22 Dec 2026).
 */
export async function plantEveOnPhone(key: string, job: EveJob, at: number, forecastUrl: string): Promise<"planned" | "denied" | "failed"> {
  const mine = next(key);
  const start = canRecord(nativeApp()) && startRemindersOn() ? startReminder(key, job) : null;
  const set = (forecast: WeatherForecast | null) => {
    const m = eveMessage(job, forecast);
    return setNativeReminders(eveGroup(key), [{ kind: "eve", at, title: m.title, body: m.body, url: m.url }, ...(start ? [start] : [])]);
  };
  const got = await set(null);
  // Weather alerts turned off on /nastavenia: no watch, and an earlier one goes.
  if (got === "planned") void (weatherAlertsOn() ? watchOnServer("watch", key, job) : watchOnServer("watch-cancel", key));
  if (got === "planned" && at - Date.now() <= EVE_WEATHER_FRESH_MS) {
    void (async () => {
      try {
        const res = await fetch(forecastUrl, { signal: AbortSignal.timeout(FORECAST_WAIT_MS) });
        if (!res.ok) return;
        const forecast = (await res.json()) as WeatherForecast;
        if (latest.get(key) === mine) await set(forecast);
      } catch {
        // No signal: the reminder stands, without the weather line.
      }
    })();
  }
  return got;
}

/**
 * "Sitno: ste na štarte?" at the plan's start time (Peter 28 Dec 2026 picked the planned time over sensing the place,
 * which needs "Always" location). A tap opens the trail screen and starts recording (components/WalkRecorder.tsx).
 * It rides with the evening reminder: same switch, moved and cancelled with it. The plan's start already keeps the
 * walk out of the dark (lib/dayPlan.ts), so the time is never a new one.
 */
export function startReminder(key: string, job: EveJob, now = Date.now()): NativeReminder | null {
  if (!(job.from > now)) return null;
  const lang = job.lang;
  return {
    kind: "start",
    at: job.from,
    title: tr(lang, "{name}: ste na štarte?", { name: job.name }),
    body: tr(lang, "Ťuknite a záznam túry sa spustí."),
    url: `${lang === "en" ? "/en" : ""}/ulozene?na-trase=${encodeURIComponent(key)}&zaznam=1`,
  };
}

export function cancelEveOnPhone(key: string): Promise<void> {
  next(key);
  void watchOnServer("watch-cancel", key);
  return cancelNativeReminders(eveGroup(key));
}

/**
 * The forecast watch for an app plan (lib/weatherWatch.ts): only the server can look at the forecast again while the
 * phone sleeps, so it gets the plan's walk hours and place with the app's push token. Nothing when this app build has
 * no weather alerts. A failure costs only the alert: the evening reminder is already on the phone.
 */
async function watchOnServer(action: "watch" | "watch-cancel", key: string, job?: EveJob): Promise<void> {
  try {
    const sub = await nativePushToken();
    if (!sub) return;
    await fetch("/api/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, sub, slug: key, ...(job ? { name: job.name, lang: job.lang, job } : {}) }),
    });
  } catch {
    // No signal: no watch this time; the next visit that plans the reminder again tries again.
  }
}
