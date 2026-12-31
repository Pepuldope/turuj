"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { track } from "@/lib/analytics";
import { confirmPlanVisit } from "@/lib/confirmPlanVisit";
import { useReviewed } from "@/lib/reviewed";
import type { SavedTrip } from "@/lib/savedTrips";
import { VisitSheet } from "@/components/VisitSheet";
import { PassedPlanAnswers } from "@/components/PassedPlanAnswers";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";
import { nextPlan, planDay, planToAsk, PLAN_RESULT_HASH } from "@/lib/nextPlan";
import { thumbSrcSet, useThumb } from "@/components/TripCard";
import { photoFocus } from "@/lib/photoFocus";
import { usePutPlanBack } from "@/lib/openPlan";
import { useSavedTrips } from "@/lib/savedTrips";
import { useVisits } from "@/lib/visits";
import { myTripsCounts, myTripsParts } from "@/lib/myTripsCount";
import { useTripSettings } from "@/lib/tripSettings";
import { UiIcon } from "@/components/UiIcon";

/**
 * The way back to plans on the home page (C213, reworked as C318 on 30 Dec 2026): a plan whose day has passed asks
 * about it first, then MyTripsRow shows the next planned trips and the way into Moje výlety. A tap on a plan opens its
 * trip page with the plan's day, time, start and stops put back. The saved list lives on the device, so the row
 * appears only after the page has loaded.
 */
export function NextPlanStrip() {
  const { trips, patch } = useSavedTrips();
  const { visits } = useVisits();
  const reviewedMap = useReviewed();
  // The plan the window is open for: kept here, because confirming it takes the plan out of the question.
  const [confirming, setConfirming] = useState<SavedTrip | null>(null);
  const { today } = useTripSettings();
  const t = useT();
  const upNext = today ? nextPlan(trips, today) : null;
  const ask = today && upNext?.date !== today ? planToAsk(trips, today) : null;
  // On the page's body, not inside the strip: the strip sits in a low layer of the home page, and the search
  // box, the map's buttons and the top bar would otherwise be drawn over the window.
  const sheet = confirming && createPortal(
    <VisitSheet
      name={confirming.name}
      slug={confirming.slug}
      plan={{ date: confirming.date }}
      reviewed={!!confirming.reviewed || reviewedMap[confirming.slug] !== undefined}
      onSave={(date) => confirmPlanVisit(confirming, date, patch, "home")}
      onClose={() => setConfirming(null)}
    />,
    document.body
  );
  if (!today) return sheet || null;
  return (
    <>
      {ask && (
        // A plan whose day has passed (C229, Peter 26 Nov 2026): went, another day, or cancel, all three at once.
        <div className="flex flex-col gap-2.5 rounded-[var(--radius-card)] border-[1.5px] border-[var(--accent)] bg-[var(--card-bg)] px-3.5 py-3 shadow-[var(--shadow-float)]">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]">
              <UiIcon name="cal" size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] text-[var(--muted)]">{t("Váš plán")}</span>
              <strong className="block truncate text-lg leading-tight">{ask.name}</strong>
            </span>
          </div>
          <PassedPlanAnswers trip={ask} from="home" onWent={() => setConfirming(ask)} />
        </div>
      )}
      <MyTripsRow trips={trips} visits={visits} today={today} showEmpty={!ask} />
      {sheet}
    </>
  );
}

/**
 * Moje výlety on the home page (Peter 30 Dec 2026, C318): the next two planned trips as photo cards, then the way into
 * Moje výlety; with one plan the second tile is that way in; with none, a short card on what saving gives you
 * (his liked "Plánujete víkend?"), plus the way in when the device holds walks or visits. Phone and computer alike.
 */
function MyTripsRow({ trips, visits, today, showEmpty }: { trips: readonly SavedTrip[]; visits: ReturnType<typeof useVisits>["visits"]; today: string; showEmpty: boolean }) {
  const t = useT();
  const ahead = plansAhead(trips, today);
  const shown = ahead.slice(0, 2);
  const history = myTripsParts(myTripsCounts(trips, visits)).length > 0;
  if (shown.length === 0 && !showEmpty) return null;
  return (
    <section aria-labelledby="moje-vylety-home" className="flex flex-col gap-2.5 rounded-[var(--radius-card)] bg-[var(--card-bg)] p-3 shadow-[var(--shadow-float)]">
      <h2 id="moje-vylety-home" className="font-display px-0.5 text-[19px] leading-tight font-bold">
        {t("Moje výlety")}
      </h2>
      {shown.length === 0 ? (
        <>
          <div className="flex items-center gap-3.5">
            <EmptyPhotos />
            <span className="min-w-0 flex-1">
              <strong className="block text-[16px] leading-snug">{t("Plánujete víkend?")}</strong>
              <span className="block text-[13.5px] leading-snug text-[var(--muted)]">{t("Uložte si výlet a nájdete ho tu, s časom odchodu aj mapou bez signálu.")}</span>
            </span>
          </div>
          {history && <OpenMyTrips />}
        </>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-2.5">
            {shown.map((plan) => (
              <PlanCard key={plan.key ?? plan.slug} plan={plan} today={today} />
            ))}
            {shown.length === 1 && (
              <li>
                <LangLink
                  href="/ulozene"
                  onClick={() => track("my_trips_open", { from: "home" })}
                  className="flex h-[150px] flex-col items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-[var(--border)] px-2 text-center text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--accent-soft)]">
                    <UiIcon name="bookmark" size={22} />
                  </span>
                  <strong className="text-[15px] leading-tight">{t("Otvoriť Moje výlety")}</strong>
                </LangLink>
              </li>
            )}
          </ul>
          {shown.length > 1 && <OpenMyTrips />}
        </>
      )}
    </section>
  );
}

/** Planned and still ahead, nearest first (the same order as the plan the strip showed before). */
function plansAhead(trips: readonly SavedTrip[], today: string): SavedTrip[] {
  const out: SavedTrip[] = [];
  let rest = [...trips];
  for (let p = nextPlan(rest, today); p; p = nextPlan(rest, today)) {
    out.push(p);
    const picked = p;
    rest = rest.filter((x) => x !== picked);
  }
  return out;
}

// No count of the other plans here: counts read as notifications (Peter 31 Dec 2026); only Nastavenia shows one.
function OpenMyTrips() {
  const t = useT();
  return (
    <LangLink
      href="/ulozene"
      onClick={() => track("my_trips_open", { from: "home" })}
      className="flex min-h-12 items-center gap-3 rounded-2xl bg-[var(--segment-bg)] px-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
    >
      <UiIcon name="bookmark" size={19} className="shrink-0 text-[var(--accent)]" />
      <strong className="min-w-0 flex-1 text-[15px]">{t("Otvoriť Moje výlety")}</strong>
      <UiIcon name="chev" size={18} className="shrink-0 text-[var(--accent)]" />
    </LangLink>
  );
}

/** One planned trip: the place's photo (or a calm tile), the day on a chip, the name and the leave time; opens the plan's day. */
function PlanCard({ plan, today }: { plan: SavedTrip; today: string }) {
  const t = useT();
  const lang = useLang();
  const putBack = usePutPlanBack();
  const thumb = useThumb(plan.slug) ?? null;
  const placeThumb = useThumb(plan.place ?? plan.slug);
  const photo = thumb ?? placeThumb;
  const day = planDay(plan.date, today, lang);
  const href = `/trasa/${plan.slug}${PLAN_RESULT_HASH}`;
  return (
    <li>
      <LangLink
        href={href}
        onClick={(e) => {
          putBack(plan);
          track("plan_open", { from: "home" });
          // Without signal a full page load lets the service worker serve the saved copy.
          if (!navigator.onLine) {
            e.preventDefault();
            window.location.assign(langPath(lang, href));
          }
        }}
        className="relative block h-[150px] overflow-hidden rounded-[18px] bg-[var(--accent)] text-white transition-transform duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} {...thumbSrcSet(photo)} style={{ objectPosition: photoFocus(photo) }} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <UiIcon name="peak" size={64} className="absolute top-3 right-3 opacity-25" />
        )}
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0)_35%,rgba(10,20,35,.8)_100%)]" />
        <span className="absolute top-2.5 left-2.5 rounded-full bg-white px-2.5 py-1 text-[12.5px] leading-none font-extrabold text-[#14233b]">
          {day.word} <span className="font-data">{day.date}</span>
        </span>
        <span className="absolute inset-x-2.5 bottom-2 leading-tight">
          <strong className="line-clamp-2 block text-[16px]">{plan.name}</strong>
          <span className="block text-[13px]">
            {t("odchod")} <span className="font-data">{plan.time}</span>
          </span>
        </span>
      </LangLink>
    </li>
  );
}

/** Two tilted trip photos for the empty card; quiet tiles while the photo list loads. */
/**
 * Moje výlety with nothing planned (Peter 31 Dec 2026): say so plainly and give two ways to go and find a trip, the home
 * list and the trips from your town.
 */
export function FindTripCard({ installed }: { installed: boolean }) {
  const t = useT();
  const btn = "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[14px] px-3 text-[15px] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";
  return (
    <div data-find-trip className="rounded-[20px] bg-[var(--card-bg)] p-4 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-3.5">
        <EmptyPhotos />
        <div className="min-w-0 flex-1">
          <strong className="block text-[16.5px] leading-tight">{t("Zatiaľ nemáte naplánovaný výlet")}</strong>
          <span className="mt-0.5 block text-[13.5px] leading-snug text-[var(--muted)]">
            {installed ? t("Vyberte si jeden a uložte ho, nájdete ho tu aj s mapou bez signálu.") : t("Vyberte si jeden a uložte ho, nájdete ho tu.")}
          </span>
        </div>
      </div>
      <div className="mt-3.5 flex gap-2.5">
        <LangLink href="/" className={`${btn} bg-[var(--accent)] text-[var(--accent-contrast)]`}>
          <UiIcon name="compass" size={19} />
          {t("Nájsť výlet")}
        </LangLink>
        <LangLink href="/vylety-z" className={`${btn} bg-[var(--segment-bg)] text-[var(--foreground)]`}>
          <UiIcon name="pin" size={19} />
          {t("Z môjho mesta")}
        </LangLink>
      </div>
    </div>
  );
}

function EmptyPhotos() {
  const a = useThumb("devinska-kobyla");
  const b = useThumb("kamzik");
  const tile = "absolute h-[54px] w-[54px] overflow-hidden rounded-xl border-2 border-[var(--card-bg)] bg-[var(--accent-soft)] object-cover";
  return (
    <span aria-hidden className="relative block h-16 w-[74px] shrink-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a ? <img src={a} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" className={`${tile} top-1.5 left-0 -rotate-6`} /> : <span className={`${tile} top-1.5 left-0 -rotate-6`} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {b ? <img src={b} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" className={`${tile} top-0 right-0 rotate-6`} /> : <span className={`${tile} top-0 right-0 rotate-6`} />}
    </span>
  );
}
