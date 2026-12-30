"use client";

import { UiIcon } from "@/components/UiIcon";
import { useEffect, useState } from "react";
import { useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";
import { EVE_MAX_AHEAD_MS, eveAtFor, eveJobFor, eveMessage, eveWanted } from "@/lib/eve";
import type { EveJob } from "@/lib/eve";
import { canWeatherAlerts, nativeApp, nativeNotifications, setNativeReminders } from "@/lib/nativeApp";
import { EVE_NATIVE_AHEAD_MS, cancelEveOnPhone, plantEveOnPhone } from "@/lib/eveNative";
import { weatherUrl } from "@/components/WeatherBlock";
import { buildIcs, googleCalendarUrl } from "@/lib/ics";
import type { IcsTrip } from "@/lib/ics";
import { dayEndMs } from "@/lib/ics";
import { track } from "@/lib/analytics";
import { currentSub, lastPushError, post, subscribe, support } from "@/components/TrailReminders";
import type { Support } from "@/components/TrailReminders";
import type { SavedTrip } from "@/lib/savedTrips";
import { planKey } from "@/lib/savedTrips";
import type { DayPlan } from "@/lib/dayPlan";
import type { Closure, LatLng } from "@/lib/types";
import { zonedDate } from "@/lib/zoned";
import { useEveHour, useEveReminders, useWeatherAlerts } from "@/lib/notifyPrefs";

// Under the saved trip: the switch for the evening-before reminder (a push at 19:00, lib/eve.ts) and
// "Pridať do kalendára" for everyone. An iPhone outside the installed app has no web push, so it only
// gets the calendar.

/** The same buttons as soft pills, for the rows in the saved card on a phone. */
const chip =
  "inline-flex min-h-9 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] px-3 text-[13.5px] font-semibold whitespace-nowrap";

type State = "idle" | "busy" | "denied" | "failed" | "noservice";

/** What was last sent to the server per trip, kept across the question and the switch below it (they mount in turn). */
const sentFor = new Map<string, string>();

export function EveReminder({
  trip,
  plan,
  sun,
  closures,
  where,
  onChange,
  ask = false,
  onAsked,
  rows = false,
  noLater = false,
  planSaved,
  step = false,
}: {
  trip: SavedTrip;
  plan: DayPlan | null;
  sun: LatLng | null;
  closures: Closure[];
  /** Where the walk starts (parking, stop or trailhead), for the event's place; the trip name without it. */
  where?: { name: string; location: LatLng } | null;
  onChange: (eve: boolean) => void;
  /** Right after saving: asked as a question in the green box ("Zapnúť pripomienku" / "Teraz nie") instead of the switch. */
  ask?: boolean;
  /** The question is answered (or there is nothing to ask). */
  onAsked?: () => void;
  /** Rows inside the saved card on a phone's "Váš deň" (Peter's pick P1, 22 Dec 2026): no boxes of its own. */
  rows?: boolean;
  /** In the sheet after saving: no "Teraz nie", the sheet's own "Hotovo" closes it. */
  noLater?: boolean;
  /**
   * The plan on the page is the saved one. False while it shows unsaved changes: the reminder is not written again
   * from them (outside review, Dec 2026: trying another time rewrote the reminder of the saved plan).
   */
  planSaved?: boolean;
  /** Question 1 of the window after saving (round 4, Peter 30 Dec 2026): the question with two side-by-side buttons; onAsked moves on. */
  step?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const [can, setCan] = useState<Support>("no");
  const [state, setState] = useState<State>("idle");
  const [now] = useState(() => Date.now());
  // Picked on /nastavenia: the evening hour and whether the forecast watch may alert.
  const hour = useEveHour();
  const wx = useWeatherAlerts();
  const time = `${hour}:00`;
  const [test, setTest] = useState<string | null>(null);
  const [detail, setDetail] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCan(support());
  }, []);

  /** Túruj itself can remind here: web push in a browser, or the iPhone app planning it on the phone. */
  // Switched off as a whole on the Upozornenia page: the calendar only, with a line saying where to switch back.
  const allOn = useEveReminders();
  const canRemind = (can === "ok" || can === "app") && allOn;
  // The forecast watch comes with the reminder on the web, and in app builds that get Apple push (C314).
  const aboutText =
    wx && (can !== "app" || canWeatherAlerts(nativeApp()))
      ? t("Napíšeme vám o {time} deň vopred: počasie a kedy vyraziť. Ak sa predpoveď výrazne zhorší, dáme vedieť aj skôr.", { time })
      : t("Napíšeme vám o {time} deň vopred: počasie a kedy vyraziť.", { time });
  const ahead = can === "app" ? EVE_NATIVE_AHEAD_MS : EVE_MAX_AHEAD_MS;
  const at = eveWanted(trip.date, now, ahead, hour);
  // The plan on the page is the saved one only while the day agrees.
  const job: EveJob | null = sun && plan && at !== null ? eveJobFor(trip, plan, sun, lang, closures) : null;
  // A new hour or weather choice sends the reminder again, like a change of the plan.
  const jobKey = job ? JSON.stringify([job, trip.date, at, wx]) : "";

  /**
   * In the iPhone app the reminder is planned on the phone, for the same 19:00. Its text is written now, from
   * the forecast as it stands; every later visit to the trip in the app writes it again with the newer forecast.
   * `soon`: a trial run a few seconds from now.
   */
  async function plantOnPhone(soon = false): Promise<"planned" | "denied" | "failed"> {
    if (!job || at === null) return "failed";
    const forecastUrl = weatherUrl({ lat: job.lat, lon: job.lon });
    if (!soon) return plantEveOnPhone(planKey(trip), job, at, forecastUrl);
    const m = eveMessage(job, null);
    return setNativeReminders(`test:${job.slug}`, [{ kind: "eve", at: Date.now() + 5000, title: m.title, body: m.body, url: m.url }]);
  }

  /** Tells the server (permission already given). */
  async function register(): Promise<boolean> {
    if (!job) return false;
    if (can === "app") {
      const got = await plantOnPhone();
      // Turned off in iPhone settings since: the row says so instead of showing a reminder that won't come.
      setState((s) => (got === "denied" ? "denied" : s === "denied" ? "idle" : s));
      return got === "planned";
    }
    const sub = await subscribe();
    return post({ action: "eve", sub: sub.toJSON(), slug: planKey(trip), name: trip.name, lang, date: trip.date, job, hour, watch: wx });
  }

  async function plant(): Promise<boolean> {
    if (can === "app") {
      // The app asks iPhone's own "allow notifications" question on the first reminder.
      const got = await plantOnPhone();
      if (got === "denied") setState("denied");
      return got === "planned";
    }
    if (Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") {
      setState("denied");
      return false;
    }
    return register();
  }

  // First time on a device that already allowed notifications: on by default. Later changes of the plan are sent again.
  useEffect(() => {
    const key = planKey(trip);
    if (!canRemind || !job || planSaved === false || trip.eve === false || sentFor.get(key) === jobKey) return;
    const send = () => {
      sentFor.set(key, jobKey);
      register().then(
        (ok) => {
          if (!ok) return;
          if (trip.eve !== true) {
            onChange(true);
            track("eve_planned", { trail: trip.slug, how: "auto" });
          }
        },
        () => {}
      );
    };
    if (trip.eve === undefined) {
      if (can === "app") {
        let gone = false;
        void nativeNotifications().then((allowed) => {
          if (!gone && allowed === "granted" && sentFor.get(key) !== jobKey) send();
        });
        return () => {
          gone = true;
        };
      }
      if (Notification.permission !== "granted") return;
    }
    send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can, jobKey, trip.eve, planSaved]);

  // Moved to a day whose evening before has passed: the old day's reminder must not come.
  const key = planKey(trip);
  useEffect(() => {
    if (can === "app" && trip.eve === true && at === null) void cancelEveOnPhone(key);
  }, [can, trip.eve, at, key]);

  /** Switches the reminder over; true when it is on afterwards. */
  async function toggle(): Promise<boolean> {
    setState("busy");
    try {
      if (trip.eve === true && !(can === "app" && state === "denied")) {
        if (can === "app") await cancelEveOnPhone(planKey(trip));
        else {
          const sub = await currentSub();
          if (sub) await post({ action: "eve-cancel", sub: sub.toJSON(), slug: planKey(trip) });
        }
        onChange(false);
        setState("idle");
        return false;
      }
      if (!(await plant())) {
        setDetail(lastPushError);
        setState((s) => (s === "denied" ? s : "failed"));
        return false;
      }
      sentFor.set(planKey(trip), jobKey);
      onChange(true);
      track("eve_planned", { trail: trip.slug, how: ask ? "ask" : "switch" });
      setState("idle");
      return true;
    } catch (err) {
      setDetail(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      // The browser could not reach its own push service (Brave and some others have none): trying again won't help.
      setState(err instanceof Error && err.name === "AbortError" && /push service/i.test(err.message) ? "noservice" : "failed");
      return false;
    }
  }

  async function sendTest() {
    if (!job) return;
    try {
      const ok =
        can === "app"
          ? (await plantOnPhone(true)) === "planned"
          : await post({ action: "eve-test", sub: (await subscribe()).toJSON(), slug: planKey(trip), name: trip.name, lang, job });
      setTest(ok ? t("Skúšobná pripomienka odoslaná.") : t("Skúšobnú pripomienku sa nepodarilo poslať."));
    } catch {
      setTest(t("Skúšobnú pripomienku sa nepodarilo poslať."));
    }
  }

  /** The event as the .ics and the Google link both write it. */
  function eventOf(): IcsTrip {
    const [y, m, d] = trip.date.split("-").map(Number);
    const [hh, mm] = trip.time.split(":").map(Number);
    const start = Number.isFinite(hh) ? zonedDate(y, m, d, hh, mm).getTime() : null;
    const end = plan && sameDay(plan.hikeStart, trip.date) ? dayEndMs(plan) : null;
    return {
      name: trip.name,
      url: `${window.location.origin}${langPath(lang, `/trasa/${trip.slug}`)}`,
      date: trip.date,
      startMs: start,
      endMs: end,
      lang,
      uid: `${planKey(trip)}-${trip.date}@turuj.sk`,
      stampMs: Date.now(),
      location: where?.name ?? trip.name,
      geo: where ? { lat: where.location.lat, lon: where.location.lon } : null,
    };
  }

  function download() {
    const ics = buildIcs(eventOf());
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `turuj-${trip.slug}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    track("ics_download", { trail: trip.slug });
  }

  const on = trip.eve === true && !(can === "app" && state === "denied");
  const showSwitch = canRemind && job !== null;
  // A day the reminder can't reach (19:00 the day before has passed, or more than 8 days ahead): the switch
  // stays, washed out and explained, instead of quietly missing (design brief: impossible choices are shown).
  const evening = eveAtFor(trip.date, hour);
  const offReason =
    !allOn && (can === "ok" || can === "app")
      ? t("Pripomienky večer pred výletom máte vypnuté v Nastaveniach, v časti Upozornenia.")
      : !canRemind || job !== null || evening === null
      ? null
      : evening <= now
        ? t("Pripomienka chodí o {time} deň pred výletom, na tento deň je už neskoro. Pridajte si výlet do kalendára.", { time })
        : evening >= now + ahead
          ? t("Pripomienku môžete zapnúť najskôr 8 dní pred výletom.")
          : null;
  const testing = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("eve-test") === "1";

  const warning =
    state === "denied"
      ? can === "app"
        ? t("Upozornenia sú pre Túruj vypnuté v nastaveniach telefónu.")
        : t("Upozornenia sú v prehliadači zakázané. Povoľte ich v nastaveniach stránky alebo použite kalendár.")
      : state === "noservice"
        ? t("Tento prehliadač teraz upozornenia nastaviť nevie. Použite kalendár alebo iný prehliadač.")
        : state === "failed"
          ? t("Pripomienku sa teraz nepodarilo nastaviť. Skúste to znova alebo použite kalendár.")
          : null;
  // Apple first (the iPhone app), then Google, then any other calendar, the same everywhere (Peter, 22 Dec 2026).
  // Apple and Iný both hand over the same .ics file: Apple's calendar opens it, others import it. Three equal
  // buttons in a row, lined up with the label above them.
  const calendarButtons = (
    <div className="grid grid-cols-3 gap-2">
      <button type="button" onClick={download} aria-label={t("Do Apple Kalendára")} className={chip}>
        Apple
      </button>
      <a
        // Built from the saved day and time on every render (this card only exists in the browser, after a save),
        // so a long-press or "open in new tab" carries the event too.
        href={typeof window === "undefined" ? "https://calendar.google.com/calendar/render" : googleCalendarUrl(eventOf())}
        target="_blank"
        rel="noopener"
        aria-label={t("Do Google Kalendára")}
        onClick={() => track("ics_download", { trail: trip.slug, to: "google" })}
        className={chip}
      >
        Google
      </a>
      <button type="button" onClick={download} aria-label={t("Do iného kalendára (súbor .ics)")} className={chip}>
        {t("Iný")}
      </button>
    </div>
  );
  const calendarRow = (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">{t("Pridať do kalendára")}</span>
      {calendarButtons}
    </div>
  );

  // The question in the green box right after saving (Peter, 18 Nov). Where Túruj can send the reminder: one big
  // button; where it can't (an iPhone outside the installed app, a day too near or too far): the calendar instead.
  if (ask && step) {
    const btn = "min-h-[52px] rounded-[14px] px-3 text-[16px] font-extrabold disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
    const soft = `${btn} bg-[var(--segment-bg)] text-[var(--foreground)]`;
    const main = `${btn} bg-[var(--accent)] text-[var(--accent-contrast)]`;
    const remind = showSwitch && !on;
    const title = on ? t("Pripomienka je zapnutá") : remind ? t("Pripomenúť večer pred?") : t("Pripomenúť výlet z kalendára?");
    const text = on || remind ? aboutText : offReason ?? (can === "iphone-browser" ? t("Na iPhone príde pripomienka z kalendára. Upozornenia od Túruja fungujú po pridaní na plochu.") : null);
    return (
      <div className="flex flex-col gap-3.5">
        <div className="flex items-start gap-3">
          <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <UiIcon name={remind || on ? "bell" : "cal"} size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-display block text-[20px] leading-tight font-bold">{title}</span>
            {text && <span className="mt-0.5 block text-[14.5px] leading-snug text-[var(--muted)]">{text}</span>}
          </span>
        </div>
        {warning && <p className="flex items-start gap-1.5 text-[13px] text-[var(--warn)]"><UiIcon name="warn" size={14} className="mt-px" /><span>{warning}</span></p>}
        {remind ? (
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={onAsked} className={soft}>
              {t("Teraz nie")}
            </button>
            <button type="button" disabled={state === "busy"} onClick={() => void toggle().then((ok) => ok && onAsked?.())} className={main}>
              {t("Pripomenúť")}
            </button>
          </div>
        ) : (
          <button type="button" onClick={onAsked} className={main}>
            {t("Ďalej")}
          </button>
        )}
        {remind || on ? (
          calendarOpen ? (
            calendarButtons
          ) : (
            <button type="button" onClick={() => setCalendarOpen(true)} className="min-h-10 self-center px-3 text-sm font-bold text-[var(--accent)]">
              {t("Radšej si to dám do kalendára")}
            </button>
          )
        ) : (
          calendarButtons
        )}
      </div>
    );
  }

  if (ask) {
    const later = noLater ? null : (
      <button type="button" onClick={onAsked} className="min-h-10 px-2 text-sm underline">
        {t("Teraz nie")}
      </button>
    );
    // Already on (this device allowed notifications before): say so, with the way out.
    if (on)
      return (
        <div className="flex flex-col gap-3">
        <p>
          {aboutText}{" "}
          <button type="button" disabled={state === "busy"} onClick={() => void toggle().then(() => onAsked?.())} className="underline">
            {t("Zrušiť pripomienku")}
          </button>
        </p>
        {calendarRow}
        </div>
      );
    if (showSwitch)
      return (
        <div className="flex flex-col gap-2">
          <p className="font-semibold">{t("Pripomenúť večer pred výletom?")}</p>
          <p>{aboutText}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={state === "busy"}
              onClick={() => void toggle().then((ok) => ok && onAsked?.())}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-contrast)] disabled:opacity-60"
            >
              <UiIcon name="clock" size={16} />
              {t("Zapnúť pripomienku")}
            </button>
            {later}
          </div>
          {warning && <p className="flex items-start gap-1.5 text-xs text-[var(--warn)]"><UiIcon name="warn" size={14} className="mt-px" /><span>{warning}</span></p>}
          {/* The calendar too, not only when the reminder fails (Peter, 22 Dec 2026: "add it to calendar AND add notification"). */}
          <div className="mt-1 border-t border-[var(--border)] pt-3">{calendarRow}</div>
        </div>
      );
    return (
      <div className="flex flex-col gap-2">
        <p className="font-semibold">{t("Pripomenúť výlet z kalendára?")}</p>
        {offReason ? <p>{offReason}</p> : can === "iphone-browser" && <p>{t("Na iPhone príde pripomienka z kalendára. Upozornenia od Túruja fungujú po pridaní na plochu.")}</p>}
        {calendarRow}
        <div>{later}</div>
      </div>
    );
  }

  if (rows) {
    const toggleKnob = (lit: boolean) => (
      <span aria-hidden className={`relative h-6 w-10 shrink-0 rounded-full ${lit ? "bg-[var(--accent)]" : "bg-[var(--muted)]"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-[var(--card-bg)] transition-all motion-reduce:transition-none ${lit ? "left-[18px]" : "left-0.5"}`} />
      </span>
    );
    const rowCls = "flex w-full min-h-14 items-center gap-3 px-3.5 py-2.5 text-left";
    return (
      <>
        {showSwitch && (
          <div>
            <button type="button" role="switch" aria-checked={on} onClick={toggle} disabled={state === "busy"} className={`${rowCls} disabled:opacity-60`}>
              <UiIcon name="cal" size={18} className="shrink-0 text-[var(--muted)]" />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block text-[15px] font-semibold">{t("Pripomenúť večer pred výletom")}</span>
                <span className="block text-[13px] text-[var(--muted)]">{t("o {time} počasie a kedy vyraziť", { time })}</span>
              </span>
              {toggleKnob(on)}
            </button>
            {warning && (
              <p className="flex items-start gap-1.5 px-3.5 pb-2.5 text-xs text-[var(--warn)]">
                <UiIcon name="warn" size={14} className="mt-px" />
                <span>{warning}</span>
              </p>
            )}
            {testing && on && (
              <button type="button" onClick={sendTest} className="mx-3.5 mb-2.5 text-xs underline">
                {t("Poslať skúšobnú pripomienku teraz")}
              </button>
            )}
            {test && <p className="px-3.5 pb-2.5 text-xs text-[var(--muted)]">{test}</p>}
          </div>
        )}
        {offReason && (
          <button type="button" role="switch" aria-checked={false} aria-disabled disabled className={`${rowCls} text-[var(--muted)]`}>
            <UiIcon name="cal" size={18} className="shrink-0" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[15px] font-semibold">{t("Pripomenúť večer pred výletom")}</span>
              <span className="block text-[13px]">{offReason}</span>
            </span>
            <span className="opacity-60">{toggleKnob(false)}</span>
          </button>
        )}
        <div className="flex items-start gap-3 px-3.5 py-3">
          <UiIcon name="cal" size={18} className="mt-px shrink-0 text-[var(--muted)]" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] leading-tight font-semibold">{t("Pridať do kalendára")}</p>
            <div className="mt-2.5">{calendarButtons}</div>
          </div>
        </div>
        {can === "iphone-browser" && (
          <p className="px-3.5 py-2.5 text-xs text-[var(--muted)]">{t("Na iPhone príde pripomienka z kalendára. Upozornenia od Túruja fungujú po pridaní na plochu.")}</p>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {showSwitch && (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            role="switch"
            aria-checked={on}
            onClick={toggle}
            disabled={state === "busy"}
            className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2.5 text-left text-sm font-semibold disabled:opacity-60"
          >
            <span
              aria-hidden
              className={`relative h-6 w-10 shrink-0 rounded-full ${on ? "bg-[var(--accent)]" : "bg-[var(--muted)]"}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-[var(--card-bg)] transition-all motion-reduce:transition-none ${on ? "left-[18px]" : "left-0.5"}`} />
            </span>
            <span>{t("Pripomenúť večer pred výletom")}</span>
          </button>
          {on && <p className="text-xs text-[var(--muted)]">{aboutText}</p>}
          {warning && <p className="flex items-start gap-1.5 text-xs text-[var(--warn)]"><UiIcon name="warn" size={14} className="mt-px" /><span>{warning}</span></p>}
          {testing && on && (
            <button type="button" onClick={sendTest} className="self-start text-xs underline">
              {t("Poslať skúšobnú pripomienku teraz")}
            </button>
          )}
          {test && <p className="text-xs text-[var(--muted)]">{test}</p>}
          {testing && detail && <p className="text-xs break-words text-[var(--muted)]">Detail: {detail}</p>}
        </div>
      )}
      {offReason && (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            role="switch"
            aria-checked={false}
            aria-disabled
            disabled
            className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2.5 text-left text-sm font-semibold text-[var(--muted)] line-through opacity-60"
          >
            <span aria-hidden className="relative h-6 w-10 shrink-0 rounded-full bg-[var(--muted)]">
              <span className="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[var(--card-bg)]" />
            </span>
            <span>{t("Pripomenúť večer pred výletom")}</span>
          </button>
          <p className="text-xs text-[var(--muted)]">{offReason}</p>
        </div>
      )}
      {calendarRow}
      {can === "iphone-browser" && (
        <p className="text-xs text-[var(--muted)]">{t("Na iPhone príde pripomienka z kalendára. Upozornenia od Túruja fungujú po pridaní na plochu.")}</p>
      )}
    </div>
  );
}

function sameDay(at: Date, iso: string): boolean {
  const w = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(at);
  return w === iso;
}
