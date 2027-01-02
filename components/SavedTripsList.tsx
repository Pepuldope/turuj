"use client";

import { PLAN_RESULT_HASH } from "@/lib/nextPlan";
import { useInstalled } from "@/lib/installApp";
import { useEffect, useRef, useState } from "react";
import type { DayPlan } from "@/lib/dayPlan";
import { useCachedJson } from "@/lib/useDriveRoute";
import { FORECAST_DAYS, forecastForDay, mergeForecast, tripWeatherReport, weatherNotes } from "@/lib/weather";
import type { WeatherForecast } from "@/lib/weather";
import { weatherUrl, wetText } from "@/components/WeatherBlock";
import type { Lang } from "@/lib/lang";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { activeClosures } from "@/lib/closures";
import { planDay } from "@/lib/dayPlan";
import { UiIcon } from "@/components/UiIcon";
import { FindTripCard } from "@/components/NextPlanStrip";
import { MoreButton, PILL_GO, PILL_MAIN, ROUND } from "@/components/ActionMenu";
import { thumbSrcSet, useThumb } from "@/components/TripCard";
import { photoFocus } from "@/lib/photoFocus";
import { cancelPlan, movePlan } from "@/lib/movePlan";
import { createPortal } from "react-dom";
import { isoDate, shareDay } from "@/lib/days";
import { sharePath, shareText } from "@/lib/links";
import { clock } from "@/lib/zoned";
import { useShareSend } from "@/components/ShareButton";
import { VERDICT_SHORT, formatDateSk, formatDuration, formatTime } from "@/lib/format";
import { useSavedTrips, keySlug, planKey } from "@/lib/savedTrips";
import { useVisits } from "@/lib/visits";
import type { SavedTrip } from "@/lib/savedTrips";
import { Reveal } from "@/components/Reveal";
import { VisitedList } from "@/components/VisitedList";
import { MoveSheet, PassedPlanAnswers } from "@/components/PassedPlanAnswers";
import { PlanDone, TripDone } from "@/components/TripDone";
import { SunArc } from "@/components/SunArc";
import { TrailMode, activeTrip, trackTrailStart } from "@/components/TrailMode";
import { START_PARAM } from "@/components/WalkRecorder";
import { useLang, useT } from "@/lib/i18n";
import { useApplySaved } from "@/components/useOpenSaved";
import { langPath } from "@/lib/lang";

function todayIso(): string {
  return isoDate(new Date());
}

/** Saved trips on this device. Renders from the saved snapshots alone, so it works offline. */
/** A plan by its key (?otvorit=, ?na-trase=); an address from before C235 names the slug: then the route's nearest plan. */
function byKey(trips: SavedTrip[], key: string): SavedTrip | undefined {
  return trips.find((x) => planKey(x) === key) ?? trips.filter((x) => x.slug === key).sort((a, b) => a.date.localeCompare(b.date))[0];
}

export function SavedTripsList() {
  const { trips, remove } = useSavedTrips();
  const { visits } = useVisits();
  // Only the installed app talks about working without signal (Peter, 25 Nov 2026); in a browser tab it read as if the website needed no internet.
  const installed = useInstalled();
  // "Boli sme tu" on a plan whose day has passed: the same window as on the home strip and the trip page (C229).
  const [confirming, setConfirming] = useState<SavedTrip | null>(null);
  // A card leaving "Plánované" for "Navštívené" rolls out of its list and into the other (Peter, 17 Nov), but only
  // once the visitor has pressed something: the trips come out of storage right after hydration, and that is not an event.
  const [touched, setTouched] = useState(false);
  // Preview only (*.workers.dev, localhost): ?ukazka=po-vylete or ?ukazka=po-zazname opens the done screen with a
  // sample trip, so Peter can look at it without a passed plan (1 Jan 2027). Saves nothing; not on turuj.sk.
  const [demo, setDemo] = useState<"plan" | "walk" | null>(null);
  useEffect(() => {
    const host = window.location.hostname;
    if (!host.endsWith(".workers.dev") && host !== "localhost" && host !== "127.0.0.1") return;
    const kind = new URLSearchParams(window.location.search).get("ukazka");
    const pick = kind === "po-vylete" ? "plan" : kind === "po-zazname" ? "walk" : null;
    if (pick) queueMicrotask(() => setDemo(pick));
  }, []);
  const applySaved = useApplySaved();
  const router = useRouter();
  const t = useT();
  const lang = useLang();
  const today = todayIso();
  // "Začať výlet": the trail screen, in the address as ?na-trase=<slug> so Back closes it and a
  // reopened app finds it (offline, the saved page is served whatever the query).
  const [onTrail, setOnTrail] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setOnTrail(new URLSearchParams(window.location.search).get("na-trase"));
    // Opened the app again during a walk started today: straight back to it.
    const going = activeTrip();
    if (!new URLSearchParams(window.location.search).has("na-trase") && going && !going.left) {
      window.history.replaceState(null, "", `?na-trase=${encodeURIComponent(going.slug)}`);
    }
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const startTrip = (trip: SavedTrip) => {
    trackTrailStart(trip.slug);
    // "Začať výlet" also starts the recording in the iPhone app (Peter 1 Jan 2027: "start the trip and record it"):
    // WalkRecorder reads ?zaznam=1 once, and "Ukončiť záznam" stops it; a walk too short is not kept.
    window.history.pushState(null, "", `?na-trase=${encodeURIComponent(planKey(trip))}&${START_PARAM}=1`);
    setOnTrail(planKey(trip));
  };
  const closeTrip = () => {
    window.history.replaceState(null, "", window.location.pathname);
    setOnTrail(null);
  };
  const walking = onTrail ? byKey(trips, onTrail) : undefined;

  function open(trip: SavedTrip) {
    applySaved(trip);
    const href = langPath(lang, `/trasa/${trip.slug}`) + PLAN_RESULT_HASH;
    // Offline, a full page load lets the service worker serve the saved copy
    // (client-side navigation would need a network fetch).
    if (navigator.onLine) router.push(href);
    else window.location.assign(href);
  }

  // The evening-before reminder opens /ulozene?otvorit=<slug>: that saved trip with its own day, start and stops,
  // as a tap on it here would (Peter, 15 Nov, C167). Not saved on this device any more: the trip page as it is.
  const opened = useRef(false);
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("otvorit");
    if (!slug || opened.current) return;
    const trip = byKey(trips, slug);
    if (!trip && trips.length === 0) return; // the list may still be loading
    opened.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (trip) open(trip);
    else router.push(langPath(lang, `/trasa/${keySlug(slug)}`));
    // Once, when the list is there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trips]);

  // The preview sample (?ukazka=), on an empty list too: a preview has no saved trips.
  const sample = demo && (
    <TripDone
      slug="sitno"
      name="Sitno"
      date={todayIso()}
      numbers={demo === "walk" ? { distanceM: 5640, minutes: 168, ascentM: 412, from: "walk" } : { distanceM: 5400, minutes: 150, ascentM: 390, from: "plan" }}
      planned={demo === "walk" ? { distanceM: 5400, minutes: 150, ascentM: 390, from: "plan" } : null}
      reviewed={false}
      sample
      onClose={() => setDemo(null)}
    />
  );

  // No plan was ever saved: the note, and under it the places ticked by hand on their trip pages, if any.
  if (trips.length === 0) {
    return (
      <>
        {sample}
        <FindTripCard installed={installed} />
        <VisitedList />
      </>
    );
  }

  // Bol som tu (Peter, 2026-10-22): planned trips first, the places the group has been to below ("Navštívené",
  // from the visits, C213), then a quick review.
  const planned = trips.filter((x) => !x.doneAt);

  return (
    <>
      {walking && <TrailMode trip={walking} onClose={closeTrip} />}
      {sample}
      {/* "Áno, boli sme": the visit is saved and the done screen shows (Peter 1 Jan 2027, design A). */}
      {confirming && <PlanDone trip={confirming} how="list" onClose={() => setConfirming(null)} />}
      <div className="flex flex-col">
        {/* Nothing ahead, only trips already done: the same way back to finding one. */}
        {planned.length === 0 && (
          <div className="pb-5">
            <FindTripCard installed={installed} />
          </div>
        )}
        <Reveal open={planned.length > 0} className="roll-gap [--roll-gap:20px]" appear={touched} animate={touched}>
          <Reveal open={visits.length > 0} animate={touched} appear={touched}>
            <h2 className="pb-5 text-base font-bold">{t("Plánované")}</h2>
          </Reveal>
          <TripList trips={trips} today={today} open={open} remove={remove} ask={(trip) => {
              setTouched(true);
              setConfirming(trip);
            }} start={startTrip} animate={touched} />
        </Reveal>
        <VisitedList />
      </div>
    </>
  );
}

function TripList({
  trips,
  today,
  open,
  remove,
  ask,
  start,
  animate,
}: {
  animate: boolean;
  trips: SavedTrip[];
  today: string;
  open: (trip: SavedTrip) => void;
  remove: (slug: string) => void;
  ask: (trip: SavedTrip) => void;
  start: (trip: SavedTrip) => void;
}) {
  return (
    <ul className="flex flex-col">
      {trips.map((trip) => (
        <Reveal as="li" key={planKey(trip)} open={!trip.doneAt} className="roll-gap [--roll-gap:12px]" appear={animate} animate={animate}>
          <TripCard trip={trip} today={today} open={open} remove={remove} ask={ask} start={start} />
        </Reveal>
      ))}
    </ul>
  );
}

const DAY = 86400000;

/** The saved copy's age, said plainly: "14. 11. o 18:05". */
function copyTime(iso: string, lang: Lang): string {
  const d = new Date(iso);
  return `${formatDateSk(isoDate(d), lang).replace(/\s?\d{4}$/, "")} ${lang === "en" ? "at" : "o"} ${formatTime(d)}`;
}

/**
 * The trip day's forecast for a saved trip: a fresh one when there is signal (and the copy is updated with it),
 * otherwise the copy saved with the trip. Old trips without a copy ask at the sun's place (the trail start or parking).
 * A fresh forecast only adds to the copy: MET's starts at the current hour, so on the trip day the hours already gone
 * stay as they were kept. Once the trip is over the copy is frozen and shown as it is (Peter, 20 Nov: past trips
 * showed no weather at all).
 */
function useSavedWeather(trip: SavedTrip, plan: DayPlan | null, past: boolean) {
  const { patch } = useSavedTrips();
  const [now] = useState(() => Date.now());
  const saved = trip.weather;
  const over = past || (!!plan && plan.segments[plan.segments.length - 1].end.getTime() < now);
  const inRange = !!plan && !over && plan.hikeStart.getTime() - now < FORECAST_DAYS * DAY;
  const url = saved?.url ?? weatherUrl(trip.sun);
  const live = useCachedJson<WeatherForecast>(inRange ? url : null);
  const liveTop = useCachedJson<WeatherForecast>(inRange ? (saved?.topUrl ?? null) : null);
  const below = live.data ? mergeForecast(saved?.below, forecastForDay(live.data, trip.date)) : null;
  const above = liveTop.data ? mergeForecast(saved?.above, forecastForDay(liveTop.data, trip.date)) : null;
  const key = `${live.data?.updated}|${liveTop.data?.updated}`;
  useEffect(() => {
    if (!below) return;
    if (saved && saved.below?.updated === below.updated && (above === null || saved.above?.updated === above.updated)) return;
    patch(planKey(trip), {
      weather: { url, topUrl: saved?.topUrl ?? null, below, above: above ?? saved?.above ?? null, at: new Date().toISOString() },
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = { below: null, above: null, copyAt: null };
  if (over) {
    if (saved?.below?.steps.length) return { below: saved.below, above: saved.above, copyAt: saved.at, missing: null };
    return { ...none, missing: plan ? ("lost" as const) : null };
  }
  if (!inRange) return { ...none, missing: plan ? ("far" as const) : null };
  if (below) return { below, above: above ?? saved?.above ?? null, copyAt: null, missing: null };
  const loading = live.status === "loading" || live.status === "idle";
  if (saved?.below) return { below: saved.below, above: saved.above, copyAt: loading ? null : saved.at, missing: null };
  return { ...none, missing: loading ? null : ("signal" as const) };
}

/** The weather lines under the dial: the day in words and temperatures, rain, storm/wind/frost notes, and how old a saved copy is. */
function SavedWeatherLines({ plan, below, above, copyAt, missing }: { plan: DayPlan; below: WeatherForecast | null; above: WeatherForecast | null; copyAt: string | null; missing: "far" | "signal" | "lost" | null }) {
  const t = useT();
  const lang = useLang();
  if (!below) {
    if (!missing) return null;
    const text =
      missing === "far" ? t("Predpoveď na tento deň ešte nie je.") : missing === "lost" ? t("Predpoveď na tento deň sa neuložila.") : t("Predpoveď počasia sa načíta, keď budete mať signál.");
    return <p className="text-[13px] text-[var(--muted)]">{text}</p>;
  }
  const from = plan.segments[0].start;
  const to = plan.segments[plan.segments.length - 1].end;
  const report = tripWeatherReport(below, above, from, to, { from: plan.hikeStart, to: plan.hikeEnd }, lang);
  if (!report) return <p className="text-[13px] text-[var(--muted)]">{t("Predpoveď na tento deň ešte nie je.")}</p>;
  const notes = weatherNotes(below, above, plan.hikeStart, plan.hikeEnd, lang);
  const stormy = notes.some((n) => n.strong);
  const temp = report.tempMin === report.tempMax ? `${report.tempMax}` : t("{a} až {b}", { a: report.tempMin, b: report.tempMax });
  const worst = report.worst.charAt(0).toUpperCase() + report.worst.slice(1);
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p>
        <span className="opacity-70">{t("Počasie")}: </span>
        <span className="font-medium">
          {worst}, {temp.replaceAll("-", "−")}&nbsp;°C
        </span>
        {report.topMin !== null && <span className="opacity-70">, {t("na vrchole až {t} °C", { t: String(report.topMin).replace("-", "−") }).replace(" °C", "\u00a0°C")}</span>}
      </p>
      {report.wet && !stormy && <p className="text-[13px] font-semibold text-[var(--warn)]">{wetText(report.wet, lang)}</p>}
      {notes.map((n) => (
        <p key={n.text} className={`flex items-start gap-1.5 text-[13px] font-semibold ${n.strong ? "text-[var(--danger)]" : "text-[var(--warn)]"}`}>
          {n.strong && <UiIcon name="warn" size={16} className="mt-0.5 shrink-0" />}
          <span>{n.text}</span>
        </p>
      ))}
      {copyAt && <p className="text-[13px] text-[var(--muted)]">{t("Uložená predpoveď z {when}.", { when: copyTime(copyAt, lang) })}</p>}
    </div>
  );
}

function TripCard({
  trip,
  today,
  open,
  remove,
  ask,
  start,
}: {
  trip: SavedTrip;
  today: string;
  open: (trip: SavedTrip) => void;
  remove: (slug: string) => void;
  ask: (trip: SavedTrip) => void;
  start: (trip: SavedTrip) => void;
}) {
  const t = useT();
  const lang = useLang();
  const transit = trip.transit ?? false;
  const byTrain = transit && !!trip.fixed;
  const plan = planDay({
    date: trip.date,
    start: trip.time,
    driveMin: trip.driveMin,
    hikeMin: trip.hikeMin,
    location: trip.sun,
    travelMode: transit ? "transit" : "auto",
    approx: transit && !trip.fixed,
    fixed: trip.fixed ?? null,
  });
  const past = trip.date < today;
  const onDay = trip.date === today;
  const [now] = useState(() => Date.now());
  // On the trip day, once the walk should be over, "Začať výlet" stays (Peter 1 Jan 2027: after the 31 Dec change
  // there was no way to start a trip in the evening or later than planned, so no recording either); a quiet line
  // under it asks "Už ste tam boli?". Only a passed day turns into the "Boli ste tam?" box.
  const walkOver = onDay && !!plan && plan.hikeEnd.getTime() < now;
  const asked = past;
  const { patch } = useSavedTrips();
  const [moving, setMoving] = useState(false);
  const thumb = useThumb(trip.slug);
  const [noPhoto, setNoPhoto] = useState(false);
  const good = plan?.verdict === "ok" || plan?.verdict === "close";
  const weather = useSavedWeather(trip, plan, past);
  const installed = useInstalled();
  const sender = useShareSend();
  // "Poslať" right from the list (Peter's testers, 29 Nov 2026), the same message and link as the trip page sends:
  // the day and the meeting time at the car park or stop, never the sender's start (the main car park: the list keeps no pick).
  const send = () => {
    if (!plan) return;
    const byStop = transit && trip.driveMin !== null;
    const url = new URL(sharePath(trip.slug, { date: trip.date, meet: clock(plan.hikeStart), transit: byStop, withKids: !!trip.withKids, pick: 0 }, lang), window.location.origin).toString();
    const text = shareText({ name: trip.name, dayLabel: shareDay(trip.date, today, lang), withKids: !!trip.withKids, closedOnDay: activeClosures(trip.closures ?? [], trip.date).length > 0, url }, lang);
    sender.send({ text, url, slug: trip.slug });
  };
  return (
          <div
            // A tap anywhere on the card that is not one of its buttons opens the planned trip, as "Otvoriť" does
            // (Peter, 26 Nov 2026). Not while text is being selected. The keyboard has the "Otvoriť" button.
            onClick={(e) => {
              // A window opened from the card (the calendar of "Iný deň") is drawn on the page's body, but React still
              // passes its clicks up to here: only clicks inside the card itself open the trip.
              if (!e.currentTarget.contains(e.target as Node)) return;
              if ((e.target as Element).closest("button, a, input, select, label, summary, [role='button']")) return;
              if (window.getSelection()?.toString()) return;
              open(trip);
            }}
            data-plan-card
            className="flex cursor-pointer flex-col gap-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--card-bg)] p-3.5 shadow-[var(--shadow-float)] transition-colors hover:border-[var(--accent)] md:p-4"
          >
            {/* Photo first, as on the home cards (Peter 30 Dec 2026, option A design); no photo or no signal: none. */}
            <div className="flex items-start gap-3">
              {/* The photo opens the trip's intro page (Peter's pick, 2 Jan 2027): its main button then leads back to this plan
                  ("Môj plán", components/PlanStartButton.tsx). No photo or no signal: the mountain sign. */}
              <Link
                href={langPath(lang, `/trasa/${trip.slug}`)}
                aria-label={t("O výlete")}
                title={t("O výlete")}
                className="relative grid h-16 w-16 shrink-0 place-items-center rounded-[14px] bg-[var(--segment-bg)] text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                {thumb && !noPhoto ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a remote Wikimedia thumb, as on the home cards
                  <img
                    src={thumb}
                    {...thumbSrcSet(thumb)}
                    sizes="64px"
                    style={{ objectPosition: photoFocus(thumb) }}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setNoPhoto(true)}
                    className="h-16 w-16 shrink-0 rounded-[14px] bg-[var(--segment-bg)] object-cover"
                  />
                ) : (
                  <UiIcon name="peak" size={24} />
                )}
                <span aria-hidden className="absolute -right-1 -bottom-1 grid h-6 w-6 place-items-center rounded-full border-2 border-[var(--card-bg)] bg-[var(--accent)] text-[13px] leading-none font-extrabold text-[var(--accent-contrast)]">
                  i
                </span>
              </Link>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h2 className="font-display text-[19px] leading-tight font-extrabold break-words">{trip.name}</h2>
                <span className="text-sm tabular-nums">
                  {formatDateSk(trip.date, lang)}
                  {past ? ` · ${t("už prebehol")}` : (
                    // When to leave, said in words: "o 7:40" alone read as any time of the day (Peter's testers, 29 Nov 2026).
                    <>
                      {" · "}
                      <span className="font-bold">
                        {t(trip.driveMin !== null ? "Vyrazte o" : "Začnite o")} {trip.time}
                      </span>
                    </>
                  )}
                </span>
              </div>
            </div>
            {trip.custom && (
              <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                <span aria-hidden className="h-3 w-3 shrink-0 rounded-full border-[3px] border-[#7b3fb0] bg-[var(--card-bg)]" />
                <span className="truncate">
                  {t("Vlastná trasa")}
                  {trip.custom.names?.length ? `: ${t("Body: {names}", { names: trip.custom.names.slice(0, 3).join(" → ") })}` : ""}
                </span>
              </p>
            )}
            <p className="text-sm opacity-70">
              {trip.start ? t("Štart: {name}", { name: t(trip.start.label) }) : t("Bez miesta štartu")}
              {trip.driveMin !== null && ` · ${t(byTrain ? "vlakom" : transit ? "autobusom" : "autom")} ${formatDuration(trip.driveMin)}`}
              {` · ${t("túra")} ${formatDuration(trip.hikeMin)}`}
              {trip.withKids && ` · ${t("s deťmi")}`}
              {installed && ` · ${trip.offline === "ok" ? t("funguje bez signálu") : t("len so signálom")}`}
            </p>
            {!past && trip.closures && activeClosures(trip.closures, trip.date).length > 0 && (
              <p className="flex items-start gap-1.5 text-[13px] font-semibold text-[var(--danger)]">
                <UiIcon name="warn" size={16} className="mt-0.5 shrink-0" />
                <span>{t("V deň výletu ({date}) je tu zatvorené", { date: formatDateSk(trip.date, lang) })}</span>
              </p>
            )}
            {plan && (
              <>
                <div className="-mx-3.5 overflow-hidden border-y border-[var(--border)] md:-mx-4">
                  <SunArc plan={plan} profile={trip.profile ?? null} sun={trip.sun} hasDrive={trip.driveMin !== null} byBus={transit} byTrain={byTrain} weather={weather.below} />
                </div>
                <p className="text-sm">
                  <span className="opacity-70">{t("koniec túry")} {formatTime(plan.hikeEnd)} </span>
                  {/* No green "you'll make it" (decided 21 Oct, outside review A55): a fitting plan shows the sunset plainly. */}
                  {good ? (
                    <span className="opacity-70">
                      · {t("západ slnka")} {formatTime(plan.sunset)}
                    </span>
                  ) : (
                    <span className="font-medium text-[var(--warn)]">{t(VERDICT_SHORT[plan.verdict])}</span>
                  )}
                </p>
                <SavedWeatherLines plan={plan} below={weather.below} above={weather.above} copyAt={weather.copyAt} missing={weather.missing} />
              </>
            )}
            {asked ? (
              // The day has passed (C229), or the walk on the trip day is over (Peter 30 Dec 2026, option A: no
              // separate "Boli sme tu? Zapísať" button): went, another day, or cancel, as on the home strip.
              <div className="flex flex-col gap-2.5 pt-1">
                <PassedPlanAnswers trip={trip} from="list" onWent={() => ask(trip)} />
              </div>
            ) : (
              // One blue button that fits the day, share, and the rarer actions behind "⋯" (Peter 30 Dec 2026, design
              // option A in story/2026-12-30-saved-trips-buttons-canvas). The trail screen only on the trip day itself.
              <div className="flex gap-2 pt-1">
                {onDay ? (
                  <button type="button" onClick={() => start(trip)} className={`${PILL_GO} flex-1`}>
                    <UiIcon name="play" size={16} />
                    {t("Začať výlet")}
                  </button>
                ) : (
                  <button type="button" onClick={() => open(trip)} className={`${PILL_MAIN} flex-1`}>
                    <UiIcon name="map" size={18} />
                    {t("Zobraziť plán")}
                  </button>
                )}
                {plan && (
                  <button type="button" onClick={send} aria-label={t("Zdieľať")} className={ROUND}>
                    <UiIcon name="share" size={20} />
                  </button>
                )}
                <MoreButton
                  title={trip.name}
                  items={[
                    ...(onDay ? [{ label: t("Zobraziť plán"), icon: "map" as const, onPick: () => open(trip) }] : []),
                    // A plan for another day can be walked today (Peter 1 Jan 2027): it moves to today and the trail screen opens.
                    ...(!onDay
                      ? [
                          {
                            label: t("Začať dnes"),
                            icon: "play" as const,
                            onPick: () => {
                              movePlan(trip, today, patch, lang, "list");
                              start(trip);
                            },
                          },
                        ]
                      : []),
                    { label: t("Presunúť na iný deň"), icon: "cal" as const, onPick: () => setMoving(true) },
                    {
                      label: t("Zrušiť plán"),
                      icon: "trash" as const,
                      onPick: () => cancelPlan(trip, remove, "list"),
                      danger: { question: t("Zrušiť tento plán? Výlet zmizne z Moje výlety aj s pripomienkou."), yes: t("Áno, zrušiť plán") },
                    },
                  ]}
                />
              </div>
            )}
            {walkOver && (
              <p className="text-[14px]">
                {t("Už ste tam boli?")}{" "}
                <button type="button" onClick={() => ask(trip)} className="font-semibold text-[var(--accent)] underline underline-offset-[3px]">
                  {t("Zapísať")}
                </button>
              </p>
            )}
            {moving && createPortal(<MoveSheet trip={trip} from="list" onClose={() => setMoving(false)} />, document.body)}
            {!asked && sender.box}
          </div>
  );
}
