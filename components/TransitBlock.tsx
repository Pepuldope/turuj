"use client";

import { useState } from "react";
import type { DayPlan } from "@/lib/dayPlan";
import { approachMin } from "@/lib/dayPlan";
import { formatDuration, formatDurationShort, formatFromUser, formatTime, stopLabel, TRANSIT_LABEL } from "@/lib/format";
import { appleTransitUrl, cpSkBackUrl, cpSkUrl, googleTransitUrl, startTown } from "@/lib/links";
import { useTripDay, useTripSettings } from "@/lib/tripSettings";
import { useHomeStop } from "@/lib/useHomeStop";
import { useUserLocation } from "@/lib/userLocation";
import type { StartPoint } from "@/lib/userLocation";
import type { TransitStop } from "@/lib/types";
import { clock } from "@/lib/zoned";
import { focusOnMap } from "@/lib/mapFocus";
import { useTripAccess } from "@/components/TripAccess";
import { Reveal } from "@/components/Reveal";
import { ShowMore, shownRows } from "@/components/ShowMore";
import { UiIcon } from "@/components/UiIcon";
import { useLang, useT } from "@/lib/i18n";
import { decimal, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { usePinList } from "@/lib/pinHover";

const hhmm = clock;
const link = "w-fit text-sm font-semibold text-[var(--accent)] underline";

/** How many stops to offer; the rest are far or duplicates. */
export const MAX_OPTIONS = 4;

function walkLabel(s: TransitStop, lang: Lang): string {
  const m = s.join?.walk_m ?? s.distance_m;
  const min = approachMin(m);
  const walk =
    min > 0
      ? tr(lang, s.join ? "{m} pešo k trase (~{t})" : "{m} pešo k začiatku (~{t})", { m: formatFromUser(m, lang), t: formatDuration(min) })
      : tr(lang, s.join ? "priamo pri trase" : "pri začiatku trasy");
  return s.join && s.join.skip_m > 0 ? tr(lang, "{walk}, túra kratšia o {km} km", { walk, km: decimal(lang, s.join.skip_m / 1000) }) : walk;
}

export function StopIcon({ mode, size = 16 }: { mode: TransitStop["mode"]; size?: number }) {
  return <UiIcon name={mode === "vlak" ? "train" : "bus"} size={size} />;
}

/**
 * By train or bus: which stop near the trail to get off at, as the options of the "Ako pôjdete" step.
 * The walk to the trail, the plan and the cp.sk searches follow the pick.
 */
export function StopOptions() {
  const { stops, stopChoice, chooseStop, stopTotals, transit, trailStart } = useTripAccess();
  const t = useT();
  const lang = useLang();
  const [all, setAll] = useState(false);
  const pinRow = usePinList();
  if (!transit) return null;
  const options = stops.slice(0, MAX_OPTIONS);
  const rows = shownRows(options.length, all, [stopChoice]);
  const timed = options.some((_, i) => stopTotals[i]);

  return (
    <div className="flex flex-col gap-2">
      {options.length === 0 && <p className="text-sm">{t("Pri trase sme nenašli zastávku vlaku ani autobusu.")}</p>}
      {timed && <p className="text-xs text-[var(--muted)]">{t("Čas od vášho štartu po začiatok túry, najrýchlejšie prvé. ~ je odhad.")}</p>}
      {options.length > 0 && (
        <ul className="-mt-1.5 flex flex-col" role="radiogroup" aria-label={t("Zastávka")}>
          {options.map((s, i) => {
            const selected = i === stopChoice;
            const row = pinRow(`ts-${s.id}`);
            const total = stopTotals[i];
            return (
              // The extra rows roll out under "Zobraziť ďalšie" (Peter, 17 Nov); the gap above a row is inside the reveal.
              <Reveal as="li" key={s.id} open={rows.includes(i)}>
                <div className="pt-1.5">
                <button
                  {...row.handlers}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    chooseStop(i);
                    focusOnMap({ location: s.location, scope: "access", context: s.join?.location ?? trailStart ?? undefined });
                  }}
                  disabled={options.length === 1}
                  className={`flex min-h-11 w-full items-start gap-2.5 rounded-xl border px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-default ${
                    selected ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border)] hover:border-[var(--accent)]"
                  } ${row.hover}`}
                >
                  <span className="mt-pin mt-pin-transit shrink-0" aria-hidden>
                    <StopIcon mode={s.mode} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col leading-snug">
                    <span className="font-semibold">{stopLabel(s.name)}</span>
                    <span className="text-[13px] text-[var(--muted)]">
                      {t(TRANSIT_LABEL[s.mode])}, {walkLabel(s, lang)}
                    </span>
                  </span>
                  {total && (
                    <span className="font-data shrink-0 self-center text-lg leading-none font-semibold whitespace-nowrap">
                      {total.approx ? "~" : ""}
                      {formatDurationShort(total.totalMin)}
                    </span>
                  )}
                </button>
              </div>
              </Reveal>
            );
          })}
        </ul>
      )}
      <ShowMore kind="stops" hidden={options.length - rows.length} open={all} onToggle={() => setAll((v) => !v)} />
    </div>
  );
}

/**
 * The start as cp.sk can find it. cp.sk finds connections between stops; the start's own stop beats the
 * town name, unless it is a city-bus stop named without its town ("Hodžovo nám."), which cp.sk can't place: then the town.
 */
function useCpHome(start: StartPoint | null, town: string | null | undefined) {
  const homeStop = useHomeStop(start);
  const place = startTown(start, town);
  const home = homeStop && (homeStop.mode === "vlak" || homeStop.name.includes(",") || !place) ? homeStop.name : (place ?? homeStop?.name ?? null);
  return { homeStop, home };
}

const primary =
  "flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 text-[15px] font-bold whitespace-nowrap text-[var(--accent-contrast)] no-underline";

/**
 * Right under the stop list when going by bus or train: one big button that opens the search for the
 * connection, with the start and the stop filled in.
 *
 * Túruj keeps no timetable of its own (Peter, 10 Dec 2026: only link to the sites that plan the way
 * to the trail). cp.sk is the big button, the official search with every Slovak bus and train. Google
 * Maps lacks many regional buses and then says "no route", so it is a small link here, with Apple Maps.
 * We don't check that a connection runs, so the page says so and gives the way out: by car (C220).
 */
export function TransitHandoff({ plan }: { plan: DayPlan | null }) {
  const { stop, noCar } = useTripAccess();
  const { start, fix } = useUserLocation();
  const { date } = useTripDay();
  const { update } = useTripSettings();
  const { home } = useCpHome(start, fix?.town);
  const t = useT();
  if (!stop) return null;
  const to = stop.join?.location ?? stop.location;
  const out = { target: "_blank", rel: "noopener noreferrer", "data-umami-event": "transit_open" };

  const bus = stop.mode !== "vlak";
  return (
    <div className="flex flex-col gap-2.5">
      <a href={cpSkUrl(stop.name, home, date, plan ? hhmm(plan.hikeStart) : null, true)} data-umami-event-leg="cp-top" {...out} className={primary}>
        <StopIcon mode={stop.mode} /> {t("Nájsť spoj na cp.sk")} ↗
      </a>
      <div className="flex flex-wrap justify-center gap-x-5 gap-y-1">
        <a href={googleTransitUrl(to, start)} data-umami-event-leg="google" {...out} className={link}>
          {t("Google Mapy")} ↗
        </a>
        <a href={appleTransitUrl(to, start)} data-umami-event-leg="apple" {...out} className={link}>
          {t("Apple Mapy")} ↗
        </a>
      </div>
      {/* Not a warning: nothing is known to be wrong. Grey like "Stav chodníka neoverený", with its next step. */}
      <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--neutral-bg)] px-3 py-2.5 text-sm">
        <p>
          <strong>{t(bus ? "Autobus sme neoverili." : "Vlak sme neoverili.")}</strong>{" "}
          {t(bus ? "Zastávka pri trase je. Či na ňu v tento deň ide spoj, ukáže cp.sk." : "Stanica pri trase je. Či na ňu v tento deň ide spoj, ukáže cp.sk.")}
        </p>
        {noCar ? (
          <p>{t("Ak spoj nenájdete, skúste iný deň alebo inú túru.")}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p>{t("Ak spoj nenájdete, táto túra je lepšia autom.")}</p>
            <button
              type="button"
              onClick={() => update({ travel: "car" })}
              className="rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2.5 text-sm font-semibold hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              {t("Naplánovať autom")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The trip by train or bus, without a timetable of our own (Peter, 10 Dec 2026): the stop near the start, the stop
 * by the trail, when to be there and back (the ride is an estimate from the road time, shown with "~"), and the
 * links to cp.sk for the exact connections. The search for the way there and Google / Apple Maps are under the big
 * button above (TransitHandoff), once.
 */
export function TransitLegs({ plan }: { plan: DayPlan }) {
  const { stop } = useTripAccess();
  const { start, fix } = useUserLocation();
  const { date } = useTripDay();
  const { homeStop, home } = useCpHome(start, fix?.town);
  const t = useT();
  const lang = useLang();

  if (!stop) {
    return (
      // A warning item of its own, with its sign (Peter, 2026-11-12); it says the way out: go by car.
      <p className="flex items-start gap-1.5 rounded-xl bg-[var(--warn-bg)] px-3 py-2.5 text-sm font-semibold text-[var(--warn)]">
        <UiIcon name="warn" size={16} className="mt-0.5" />
        <span>{t("Pri začiatku trasy sme nenašli zastávku vlaku ani autobusu. Táto túra je lepšia autom.")}</span>
      </p>
    );
  }

  const back = hhmm(plan.hikeEnd);
  const walkM = stop.join?.walk_m ?? stop.distance_m;
  const walk = t(stop.join ? "{m} pešo k trase" : "{m} pešo k začiatku trasy", { m: formatFromUser(walkM, lang) });
  const rideMin = plan.segments[0].kind === "drive-there" ? Math.round((plan.hikeStart.getTime() - plan.segments[0].start.getTime()) / 60000) : null;

  return (
    <section aria-label={t("Cesta vlakom a autobusom")} className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-3 py-3 text-sm">
      <div className="flex flex-col gap-1.5">
        <p className="flex items-center gap-2 text-base font-bold">
          <StopIcon mode={stop.mode} /> {t(stop.mode === "vlak" ? "Vlakom" : "Autobusom")}
          {rideMin !== null && <span className="font-data text-lg leading-none">~{formatDuration(rideMin)}</span>}
        </p>
        <p>
          {homeStop ? (
            <>
              {t("Zo zastávky")} <strong>{stopLabel(homeStop.name)}</strong> ({t(TRANSIT_LABEL[homeStop.mode]).toLowerCase()},{" "}
              <span className="font-data leading-none">{formatFromUser(homeStop.distance_m, lang)}</span> {t("od štartu")})
            </>
          ) : home ? (
            <>
              {t("Z")} <strong>{stopLabel(home)}</strong>
            </>
          ) : (
            t("Zo štartu")
          )}{" "}
          {t("na zastávku")} <strong>{stopLabel(stop.name)}</strong>, {t("buďte tam okolo")} <span className="font-data text-base leading-none">{formatTime(plan.hikeStart)}</span>.{" "}
          {t("Odtiaľ {walk}.", { walk })}
        </p>
        <p className="text-xs text-[var(--muted)]">{t("Čas je odhad podľa cesty autom s rezervou na zastávky a čakanie. Presný spoj nájdete na cp.sk vyššie.")}</p>
        <p className="pt-1">
          <span className="font-semibold">{t("Späť:")}</span> {t("na zastávke budete okolo")} <span className="font-data text-base leading-none">{formatTime(plan.hikeEnd)}</span>
          {rideMin !== null && (
            <>
              {t(", doma približne o")} <span className="font-data text-base leading-none">{formatTime(plan.segments[plan.segments.length - 1].end)}</span>
            </>
          )}
          .
        </p>
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
        <p className="font-semibold">{t("Presné spoje a prestupy")}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <a href={cpSkBackUrl(stop.name, home, date, back)} data-umami-event="transit_open" data-umami-event-leg="back" target="_blank" rel="noopener noreferrer" className={link}>
            {t("Spoje späť na cp.sk")} ↗
          </a>
        </div>
      </div>
      {!start && <p className="text-xs text-[var(--muted)]">{t("Vyberte, odkiaľ cestujete, a nájdeme vám najbližšiu zastávku.")}</p>}
    </section>
  );
}
