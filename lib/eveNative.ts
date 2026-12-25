import { eveMessage } from "@/lib/eve";
import type { EveJob } from "@/lib/eve";
import { cancelNativeReminders, eveGroup, setNativeReminders } from "@/lib/nativeApp";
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
  const set = (forecast: WeatherForecast | null) => {
    const m = eveMessage(job, forecast);
    return setNativeReminders(eveGroup(key), [{ kind: "eve", at, title: m.title, body: m.body, url: m.url }]);
  };
  const got = await set(null);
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

export function cancelEveOnPhone(key: string): Promise<void> {
  next(key);
  return cancelNativeReminders(eveGroup(key));
}
