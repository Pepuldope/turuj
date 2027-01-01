"use client";

import type { SavedRoute } from "@/lib/customSaved";
import { Reveal } from "@/components/Reveal";
import { UiIcon } from "@/components/UiIcon";
import { APP_BAR_KEY } from "@/components/AppBar";
import { useTripStops } from "@/lib/tripStops";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { replantEve } from "@/lib/movePlan";
import { createPortal } from "react-dom";
import { reducedMotion } from "@/lib/motion";
import { usePlanSteps } from "@/components/PlanStep";
import type { ReactNode } from "react";
import type { BBox, Closure, LatLng } from "@/lib/types";
import type { TripProfile } from "@/lib/tripProfile";
import { makeOfflineCopy, pageBuildFiles } from "@/lib/offlineCopy";
import { newPlanKey, planKey, sameAccess, useSavedTrips } from "@/lib/savedTrips";
import { openedPlanKey } from "@/lib/openPlan";
import { nextPlan } from "@/lib/nextPlan";
import type { SavedAccess, SavedTrail, SavedTrip } from "@/lib/savedTrips";
import { useInstalled, useIosBrowser } from "@/lib/installApp";
import { APP_STORE_URL } from "@/lib/appStore";
import { useTripSettings } from "@/lib/tripSettings";
import type { TripPlan } from "@/lib/useTripPlan";
import { useUserLocation } from "@/lib/userLocation";
import { sinceArrival, track } from "@/lib/analytics";
import { ShareButton } from "@/components/ShareButton";
import { activeClosures } from "@/lib/closures";
import { ClosureGuard } from "@/components/ClosureGuard";
import { HeardFrom } from "@/components/HeardFrom";
import { thumbSrcSet, useThumb } from "@/components/TripCard";
import { photoFocus } from "@/lib/photoFocus";
import { usePresence } from "@/lib/usePresence";
import { EveReminder } from "@/components/EveReminder";
import type { ShareInfo } from "@/components/ShareButton";
import type { TripWeather } from "@/components/WeatherBlock";
import { forecastForDay, mergeForecast } from "@/lib/weather";

import { shortDate } from "@/lib/days";
import { planDay } from "@/lib/nextPlan";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";
/** What saving a trip needs from its page. */
interface SaveInput {
  /** The car park or stop, "Pešo" and the own stay at the goal (put back on Otvoriť). */
  access: SavedAccess;
  slug: string;
  /** The main trip's slug of the place, and the route as step 1 names it (the slug, or `<slug>/okruh` on the loop page); kept so a visit knows both. */
  place?: string;
  route?: string;
  name: string;
  gpxUrl: string | null;
  bbox: BBox | null;
  sun: LatLng | null;
  /** The trip page's plan (with real train times), so the saved and shared day match what the page shows. */
  tripPlan: TripPlan;
  profile: TripProfile | null;
  /** The walk, kept with the saved trip for the trail screen. */
  trail?: SavedTrail;
  /** The custom route the day is planned on, if one is picked. */
  custom?: SavedRoute | null;
  /** The trail's closure rules, for the evening-before reminder (empty when none is known). */
  closures?: Closure[];
  /** The trip page's forecast: the trip day's part is kept with the saved trip, so its card shows the weather offline. */
  weather?: TripWeather | null;
}

/** Where on the page the save was tapped: the save block of the day card, or the box of a friend's shared plan. */
type SaveFrom = "card" | "shared";

interface Props {
  sun: LatLng | null;
  tripPlan: TripPlan;
  closures?: Closure[];
  /** The page's one save (useTripSave), shared with the box of a friend's plan. */
  saving: TripSave;
  /** Where the walk starts (parking, stop or trailhead), as the calendar event's place. */
  where?: { name: string; location: LatLng } | null;
  /** The trip for "Zdieľať", which sits next to Save (Peter's testers, 29 Nov 2026: share was hard to find further down). */
  share?: ShareInfo;
}

interface HandoffProps {
  /** The navigation buttons. */
  nav?: ReactNode;
  /** The GPX download, the last action of the card. */
  gpx?: ReactNode;
}

type Status = "idle" | "saving" | "error";

/** Build assets this page is running on, so the offline copy can still hydrate. */
function loadedAssetUrls(): string[] {
  return performance
    .getEntriesByType("resource")
    .map((e) => e.name)
    .filter((u) => new URL(u).pathname.startsWith("/_next/static/"));
}

const primary =
  "w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-base font-bold text-[var(--accent-contrast)] disabled:opacity-60";
const secondary =
  "rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2.5 text-sm font-semibold hover:border-[var(--accent)] disabled:opacity-60";

/**
 * Saving one trip, once per trip page: the page has two places to tap it (the save block at the end of the day card and,
 * on a friend's shared link, the box at the top; C91), and both show the same progress and result.
 */
export function useTripSave({ slug, place, route, name, gpxUrl, bbox, sun, tripPlan, profile, trail, custom = null, closures = [], weather = null, access }: SaveInput) {
  const { trips, save, patch, remove } = useSavedTrips();
  const { start } = useUserLocation();
  const { travel, today } = useTripSettings();
  const { date, time, hikeMin, driveMin, transit, withKids, loading } = tripPlan;
  const { stops } = useTripStops(slug);
  const lang = useLang();
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  // Right after saving, the green box asks about the evening-before reminder (Peter, 18 Nov: the switch further down
  // wasn't seen); sharing is the plain button under it. It asks where the save was tapped.
  const [askEve, setAskEve] = useState<SaveFrom | null>(null);
  // The two boxes under the button swap by rolling (Peter, 17 Nov), but only after the visitor pressed something: a saved
  // trip is read from storage right after hydration, and that is not an event.
  const [touched, setTouched] = useState(false);
  // The first trip saved on this device: ask once how they heard of us (after the share offer).
  const [askHeard, setAskHeard] = useState(false);
  // How many times the plan itself was stored, counted when it is: the note or questions after a save come up then, not after the offline copy
  // (Peter 1 Jan 2027: the window after saving showed up late, while the map was still being copied).
  const [storedAt, setStoredAt] = useState(0);

  // A route can hold several plans (C235, Peter's pick B, 27 Nov 2026): the day picked on the page decides which one
  // this is. The same day changes that plan; another day saves one more, and the other plans stay.
  const own = trips.filter((t) => t.slug === slug);
  // The saved plan being edited (shown exactly as saved first, see `editing` below): changing its day MOVES it (Peter
  // 1 Jan 2027: "I dont like how a saved trip when editing and changing the day makes it save separately"). Only when
  // the new day already has its own plan of this route does the page show that one instead.
  const [editing, setEditing] = useState<string | null>(null);
  const editingTrip = editing ? own.find((t) => planKey(t) === editing) : undefined;
  const dayTrip = date ? own.find((t) => t.date === date) : undefined;
  const saved = (editingTrip && (!dayTrip || dayTrip === editingTrip) ? editingTrip : dayTrip) ?? null;
  // The plan "Radšej ho presunúť sem" moves: the one opened from Moje výlety or the plan row, else the nearest ahead, else the newest.
  const opened = openedPlanKey();
  const others = own.filter((t) => t !== saved);
  const movable = saved ? null : (others.find((t) => planKey(t) === opened) ?? (today ? nextPlan(others, today) : null) ?? others[0] ?? null);
  // A closed day: Save steps back to the secondary look; the one primary button is "Nájsť iný výlet" in the red closure box.
  const closedDay = date !== null && activeClosures(closures, date).length > 0;
  // Another route than the saved plan's (a custom route picked, or back to a main one): "Uložiť zmeny" saves the whole
  // trip again; it never autosaves, which would keep the old route's line and name (review 23 Dec 2026).
  const routeChanged =
    saved !== null && ((saved.route !== undefined && saved.route !== route) || JSON.stringify(saved.custom?.line ?? null) !== JSON.stringify(custom?.line ?? null));
  const changed =
    saved !== null &&
    (routeChanged ||
      saved.date !== date ||
      saved.time !== time ||
      (saved.start?.label ?? null) !== (start?.label ?? null) ||
      (saved.transit ?? false) !== transit ||
      (saved.withKids ?? false) !== withKids ||
      !sameAccess(saved.access, access) ||
      saved.hikeMin !== hikeMin);

  // A saved plan saves its own changes while it is edited (C234, Peter 26 + 29 Nov 2026: "only if its already been saved
  // and you are just editing it"). It starts only once the page has shown this plan exactly as saved (opened with
  // "Otvoriť", or the same choices), so a trip opened fresh from the home list with other defaults never overwrites a
  // plan: that one keeps "Uložiť zmeny". A new day moves the plan being edited (Peter 1 Jan 2027, replacing C235's "a new day is
  // another plan"); a fresh page on another day still saves one more plan.
  const savedKey = saved ? planKey(saved) : null;
  const sameStops = saved !== null && JSON.stringify(saved.stops ?? []) === JSON.stringify(stops);
  if (savedKey && !changed && sameStops && !loading && editing !== savedKey) setEditing(savedKey);
  const [autoSaved, setAutoSaved] = useState(0);
  // Not held back while the offline copy is still being made: that copy only marks the plan "offline" when done.
  const autoKey = saved && editing === savedKey && !routeChanged && (changed || !sameStops) && !loading ? savedKey : null;
  useEffect(() => {
    if (!autoKey || !time) return;
    const id = window.setTimeout(() => {
      const moved = saved && date && saved.date !== date ? { ...saved, date } : null;
      patch(autoKey, {
        ...(moved ? { date: moved.date, skipAsk: false } : {}),
        time,
        start: start ? { lat: start.lat, lon: start.lon, label: start.label } : null,
        driveMin,
        hikeMin,
        travel,
        transit,
        withKids,
        // No own train times any more (10 Dec 2026): a re-saved plan drops an old saved train ride.
        fixed: null,
        profile,
        stops,
        access,
      });
      setAutoSaved(Date.now());
      track("plan_autosave", { trail: slug });
      // A new day: the evening-before reminder moves with the plan, as "Presunúť" does (lib/movePlan.ts).
      if (moved) {
        track("plan_moved", { from: "edit" });
        if (moved.eve === true) void replantEve(moved, lang);
      }
    }, 600);
    return () => window.clearTimeout(id);
  }, [autoKey, date, saved, lang, time, start, driveMin, hikeMin, travel, transit, withKids, profile, stops, access, patch, slug]);
  // The green box says "Zmena uložená" for a few seconds after a change was saved by itself.
  useEffect(() => {
    if (!autoSaved) return;
    const id = window.setTimeout(() => setAutoSaved(0), 4000);
    return () => window.clearTimeout(id);
  }, [autoSaved]);

  /** `then` gets the saved plan's key right after it is stored ("Začať výlet" opens the trail screen with it). */
  async function onSave(from: SaveFrom = "card", move = false, then?: (key: string) => void) {
    setTouched(true);
    // While the drive or the trains load, the plan is still missing them: saving now would keep a wrong day.
    if (!date || !time || !sun || loading) return;
    setStatus("saving");
    track("trip_saved", { trail: slug, took: sinceArrival(), ...(from === "shared" ? { from } : {}), ...(move ? { how: "move" } : movable ? { how: "another" } : {}) });
    // The plan this save writes: the one for this day, the one being moved here, or a new one beside the others.
    const base = saved ?? (move ? movable : null);
    const key = base ? base.key : own.some((t) => planKey(t) === slug) ? newPlanKey(slug, own.map(planKey)) : undefined;
    const thisKey = key ?? slug;
    if (trips.length === 0) setAskHeard(true);
    // The kept forecast counts only for the same day and the same place.
    const keep = base?.date === date && base.weather?.url === weather?.urls?.below ? base.weather : null;
    save({
      slug,
      ...(key ? { key } : {}),
      place,
      route,
      name,
      date,
      time,
      start: start ? { lat: start.lat, lon: start.lon, label: start.label } : null,
      driveMin,
      hikeMin,
      travel,
      transit,
      withKids,
      fixed: null,
      sun,
      profile,
      stops,
      access,
      trail,
      ...(custom ? { custom } : {}),
      gpx: custom ? null : gpxUrl,
      closures,
      eve: base?.eve,
      weather: weather?.urls
        ? {
            url: weather.urls.below,
            topUrl: weather.urls.above,
            // Saved again for the same day: the hours already gone stay from the kept copy (lib/weather.ts mergeForecast).
            below: weather.below ? mergeForecast(keep?.below, forecastForDay(weather.below, date)) : (keep?.below ?? null),
            above: weather.below && weather.above ? mergeForecast(keep?.above, forecastForDay(weather.above, date)) : (keep?.above ?? null),
            at: weather.below ? new Date().toISOString() : (keep?.at ?? null),
          }
        : base?.date === date ? base.weather : undefined,
      savedAt: new Date().toISOString(),
      offline: "pending",
    });
    if (then) then(thisKey);
    else {
      setAskEve(from);
      setStoredAt((n) => n + 1);
    }

    if (!("serviceWorker" in navigator)) {
      patch(thisKey, { offline: "failed" });
      setStatus("idle");
      return;
    }
    try {
      const pagePath = langPath(lang, `/trasa/${slug}`);
      // What the page has loaded so far misses the map's code when save is tapped before the map came into view
      // (the box on a shared link, a quick tap): with no signal the saved page then broke at the map. So the copy
      // also takes every build file the page names. If that list can't be read, it is as before.
      const named = await pageBuildFiles(pagePath).then((f) => f.assets, () => [] as string[]);
      const assets = [...new Set([...loadedAssetUrls(), ...named].map((u) => new URL(u, window.location.origin).href))];
      await makeOfflineCopy({ slug, pagePath, gpxUrl, bbox, assets, onProgress: (d, t) => setProgress({ done: d, total: t }) });
      patch(thisKey, { offline: "ok" });
      setStatus("idle");
    } catch {
      patch(thisKey, { offline: "failed" });
      setStatus("error");
    }
  }

  return {
    saved,
    /** Changed but not saved by itself: the plan was not shown as saved first (opened fresh with other choices). */
    changed: changed && editing !== savedKey,
    /** A change was just saved by itself (C234): the green box says so for a moment. */
    autoSaved: autoSaved > 0,
    /** The page shows another plan than the saved one (also while a change waits to save itself): the reminder isn't rewritten from it. */
    unsaved: changed || !sameStops,
    /** How many plans this route has (this day's included). */
    plans: own.length,
    closedDay,
    status,
    progress,
    askEve,
    askHeard,
    touched,
    /** Saving can't start yet: no day or time, or the drive or the trains are still loading. */
    notReady: !date || !time || loading,
    onSave,
    patch: (change: Partial<SavedTrip>) => {
      if (saved) patch(planKey(saved), change);
    },
    remove: () => {
      setTouched(true);
      if (saved) remove(planKey(saved));
    },
    /** Another plan of this route that "Radšej ho presunúť sem" would move to the picked day; null when this day has its plan. */
    movable,
    /** This route already has a plan for today: "Začať teraz" on another day's plan would make a second one. */
    todayTaken: !!today && own.some((t) => t.date === today),
    /** Moves a plan to today ("Ideme hneď dnes? Začať teraz"); train times belong to the old day, as in movePlan. */
    moveToToday: (key: string) => {
      if (today) patch(key, { date: today, skipAsk: false, fixed: null });
    },
    storedAt,
    doneAskEve: () => setAskEve(null),
    doneAskHeard: () => setAskHeard(false),
  };
}

export type TripSave = ReturnType<typeof useTripSave>;

/**
 * The save block at the end of the day card (Peter's pick, 26 Nov 2026). "Uložiť výlet" is the main button (PD2): it
 * remembers the trip on this device and stores it for offline use. Top to bottom: the trail-status line (always
 * directly above), the button, the green "Uložené" block with the way to Moje výlety, the reminder question,
 * then HeardFrom and the error line, and the reminder switch.
 */
export function SaveTripButton({ sun, tripPlan, closures = [], saving, where = null, share }: Props) {
  const { plan, date, time, hikeMin, driveMin, route, loading } = tripPlan;
  const { saved, changed, closedDay, status, progress, askHeard, touched, onSave, patch, remove } = saving;
  // The reminder question shows where the save was tapped: here, or in the box of a friend's plan.
  const askEve = saving.askEve === "card";
  const t = useT();
  // Only the installed app says the saved trip works without signal (Peter, 25 Nov 2026): in a browser tab that promise
  // reads as if the website needed no internet. The copy is made either way, and Moje výlety shows its state.
  const installed = useInstalled();
  const lang = useLang();
  const { today } = useTripSettings();
  const router = useRouter();

  // "Začať výlet" right on the plan (Peter 1 Jan 2027, option B): a plan for today starts from here, not only from Moje
  // výlety. It saves the plan first (changes too) and opens the trail screen, where the app records the walk.
  const startable = !!date && date === today && !closedDay && !!share;
  const go = (key: string) => {
    track("on_trail", { trail: saved?.slug ?? share?.slug ?? key, from: "plan" });
    router.push(langPath(lang, `/ulozene?na-trase=${encodeURIComponent(key)}&zaznam=1`));
  };
  const onStart = () => {
    if (saved && !changed && status !== "saving") return go(planKey(saved));
    void onSave("card", false, go);
  };
  // Another day's plan can be walked today too: saved (or kept) as it is, moved to today, then the trail screen.
  const laterDay = !!date && !!today && date > today && !closedDay && !!share && !saving.todayTaken;
  const onStartToday = () => {
    const moveGo = (key: string) => {
      saving.moveToToday(key);
      go(key);
    };
    if (saved && !changed && status !== "saving") return moveGo(planKey(saved));
    void onSave("card", false, moveGo);
  };
  const startTodayLink = laterDay && status !== "saving" && (
    <button
      type="button"
      onClick={onStartToday}
      disabled={saving.notReady}
      className="self-center px-2 py-2 text-[14.5px] font-semibold text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    >
      {t("Ideme hneď dnes? Začať teraz")}
    </button>
  );
  const startButton = startable && (
    <button type="button" onClick={onStart} disabled={status === "saving" || saving.notReady} className={`inline-flex items-center justify-center gap-2 ${primary} !bg-[var(--go)] !text-[var(--go-contrast)]`}>
      <UiIcon name="play" size={17} />
      {t("Začať výlet")}
    </button>
  );

  // "pending" while this page isn't saving: the save was cut off (page closed, phone asleep).
  const showButton = !saved || changed || saved.offline === "failed" || saved.offline === "pending" || saved.offline === "none" || status === "saving";
  const day = saved && today ? planDay(saved.date, today, lang) : null;

  const saveButton = (
        <button type="button" onClick={() => onSave()} disabled={status === "saving" || saving.notReady} className={`inline-flex items-center justify-center gap-2 ${closedDay || startable ? `${secondary} min-h-12 w-full !text-base` : primary}`}>
          {status !== "saving" && <UiIcon name="bookmark" size={19} />}
          {status === "saving"
            ? // The raw counter "(0/?)" looked like an error next to "Uložené" (report 38, J21): only the installed app, which keeps the
              // map for offline use, shows how far it got, and only once the total is known.
              installed && progress.total
                ? t("Ukladám mapu na cestu bez signálu… ({done}/{total})", { done: progress.done, total: progress.total })
                : t("Ukladám…")
            : saved
              ? // Nothing changed, only the offline copy didn't finish: "Uložiť zmeny" read as if something was lost (night test 23 Dec 2026).
                !changed && saved.offline !== "ok"
                ? saved.offline === "none"
                  ? t("Uložiť offline")
                  : t("Skúsiť znova uložiť offline")
                : t("Uložiť zmeny")
              : saving.movable && date
                ? t("Uložiť aj na {date}", { date: shortDate(date, lang) })
                : startable
                  ? t("Len uložiť")
                  : t("Uložiť výlet")}
        </button>
  );
  // Another plan of this route is on another day (C235, pick B): saving adds this day; one tap moves that plan here instead.
  const keepLine = saving.movable && status !== "saving" && (
    <p className="-mt-1 text-[13.5px] text-[var(--muted)]">
      {t("Plán na {date} zostane.", { date: shortDate(saving.movable.date, lang) })}{" "}
      <button
        type="button"
        onClick={() => onSave("card", true)}
        disabled={saving.notReady}
        className="font-semibold text-[var(--accent)] underline underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {t("Radšej ho presunúť sem")}
      </button>
    </p>
  );

  // "Zdieľať" next to Save (C247, Peter 29 Nov 2026): the two things you do with a finished plan, side by side.
  const shareButton = (wide: boolean) =>
    share && (
      <ShareButton
        {...share}
        plan={loading ? null : plan}
        date={date}
        time={time}
        hikeMin={hikeMin}
        hasDrive={route !== null || driveMin !== null}
        closures={closures}
        label="Zdieľať"
        className={`${secondary} inline-flex min-h-12 items-center justify-center gap-2 !text-base ${wide ? "w-full" : "shrink-0 px-5"}`}
      />
    );
  const withButton = showButton && !(saved && status === "saving");
  // A phone's "Váš deň" (Peter's pick S2, 22 Dec 2026): right after saving, the reminder question and "Ako ste sa o Túruj
  // dozvedeli?" come up once in a sheet from the bottom, instead of piling up as boxes under the button; "Hotovo" closes it.
  const paged = usePlanSteps()?.paged ?? false;
  // Once up, the sheet stays until "Hotovo" or a tap beside it (Peter, 22 Dec 2026: answering the reminder must not
  // close it before the feedback question), so it remembers what it opened with.
  const wantSheet = paged && !!saved && (askEve || askHeard);
  const [held, setHeld] = useState<{ eve: boolean; heard: boolean } | null>(null);
  if (wantSheet && !held) setHeld({ eve: askEve, heard: askHeard });
  // Round 4 (Peter 30 Dec 2026): one question at a time, the reminder first, then "Ako ste sa o Túruj dozvedeli?";
  // the window closes after the last answer and the page stays on Váš deň.
  const stepNow: "eve" | "heard" | null = held?.eve && askEve ? "eve" : held?.heard && askHeard ? "heard" : null;
  const steps = held ? Number(held.eve) + Number(held.heard) : 0;
  const stepNo = stepNow === "heard" && held?.eve ? 1 : 0;
  const thumb = useThumb(saved?.slug ?? "");
  const placeThumb = useThumb(saved?.place ?? saved?.slug ?? "");
  const photo = thumb ?? placeThumb;
  // The short dark note at the bottom after a save (Peter liked it in design A, 30 Dec 2026): says once where Moje
  // výlety is, then goes; it never takes you there. It sits over the "Viac nižšie" pill, and on a computer it is a
  // little bigger (Peter 30 Dec 2026: bigger, then 20:15 not as big as the full column).
  // Centred with `left`, never a translate: the slide-in animation (.pres-bar) owns `translate`, and a translate here
  // made it fly in from the middle of the screen (Peter 30 Dec 2026 20:59).
  const [note, setNote] = useState(false);
  const notePresence = usePresence(note, 220);
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => setNote(false), 4500);
    return () => clearTimeout(id);
  }, [note]);
  // Right when the plan is stored, not once the offline copy is done (Peter 1 Jan 2027: it came up late).
  const [seenStored, setSeenStored] = useState(saving.storedAt);
  if (saving.storedAt !== seenStored) {
    setSeenStored(saving.storedAt);
    if (saved && paged && !wantSheet) setNote(true);
  }
  const sheet = held !== null && !!saved;
  // Closing slides the sheet down (a box on a computer shrinks away) and fades the backdrop before it goes, like the
  // other sheets (Peter 26 Dec 2026: this one popped in and out).
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const closeSheet = () => {
    if (closing) return;
    saving.doneAskEve();
    saving.doneAskHeard();
    setNote(true);
    if (reducedMotion()) return setHeld(null);
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setHeld(null);
      setClosing(false);
    }, 230);
  };
  // Keyboard and screen readers (night test 22 Dec 2026): focus goes into the sheet when it opens, Tab stays inside it,
  // Escape closes it like a tap beside it, and focus goes back where it was.
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(closeSheet);
  useEffect(() => {
    closeRef.current = closeSheet;
  });
  useEffect(() => {
    if (sheet && !closing && stepNow === null) closeRef.current();
  }, [sheet, closing, stepNow]);
  useEffect(() => {
    if (!sheet) return;
    const back = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex='-1'])")];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      back?.focus?.({ preventScroll: true });
    };
  }, [sheet]);

  return (
    <div className="flex flex-col gap-3">
      {/* A closed day says so right above the button or the saved block (the closure warning moves with Save). Without a closure nothing stands here: "Stav chodníka neoverený" has its own box near the top of the page (Peter, 27 Nov 2026: a grey line here looked like part of the button). */}
      <ClosureGuard closures={closures} date={date} />
      {/* A plan for today (option B): "Začať výlet" takes the main place (also in the phone's bottom bar, which presses this
          row's first button) and saving steps back to a quiet button under it. */}
      {startable ? (
        <>
          {share ? (
            <div data-save-row className="flex items-stretch gap-2 [&>button:first-child]:min-w-0 [&>button:first-child]:flex-1">
              {startButton}
              {shareButton(false)}
            </div>
          ) : (
            startButton
          )}
          {withButton && saveButton}
        </>
      ) : (
        withButton &&
        (share ? (
          <div data-save-row className="flex items-stretch gap-2 [&>button:first-child]:min-w-0 [&>button:first-child]:flex-1">
            {saveButton}
            {shareButton(false)}
          </div>
        ) : (
          saveButton
        ))
      )}
      {showButton && !saved && keepLine}
      {startTodayLink}

      {/* Order: the green saved block, the reminder question under it, then the first-save question, the error, the switch. */}
      {/* A phone's "Váš deň" (Peter's pick P1, 22 Dec 2026: the green box, reminder box and calendar buttons looked
          blocky): one quiet card with rows, like the day card above it; removing is a small line under it. */}
      {paged && saved && status !== "saving" && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col divide-y divide-[var(--card-edge)] overflow-hidden rounded-2xl border-[1.5px] border-[var(--card-edge)] bg-[var(--card-bg)]">
            <div className="flex items-center gap-3 px-3.5 py-3">
              <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--ok-bg)] text-[var(--ok)]">
                <UiIcon name="check" size={16} />
              </span>
              <div className="min-w-0 flex-1 leading-tight">
                <p role="status" className="text-[16px] font-bold">
                  {saving.autoSaved ? t("Zmena uložená") : t("Uložené")}
                </p>
                <p className="text-[13.5px] text-[var(--muted)]">
                  <span className="whitespace-nowrap">{day ? `${day.word} ${day.date}` : shortDate(saved.date, lang)}</span> ·{" "}
                  <span className="whitespace-nowrap">
                    {t(saved.driveMin !== null ? "vyraziť o" : "začať o")} {saved.time}
                  </span>
                </p>
                {saved.offline === "ok" && installed && <p className="mt-0.5 text-[13px] text-[var(--muted)]">{t("Funguje aj bez signálu.")}</p>}
              </div>
            </div>
            <LangLink
              href="/ulozene"
              onClick={() => track("my_trips_open", { from: "saved" })}
              className="flex min-h-14 items-center gap-3 px-3.5 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <UiIcon name="bookmark" size={18} className="shrink-0 text-[var(--muted)]" />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block text-[15px] font-semibold">{t("Moje výlety")}</span>
                <span className="block text-[13px] text-[var(--muted)]">{t("všetky uložené výlety")}</span>
              </span>
              <UiIcon name="chev" size={18} className="shrink-0 text-[var(--muted)]" />
            </LangLink>
            {!askEve && <EveReminder planSaved={!saving.unsaved} rows trip={saved} plan={plan} sun={sun} closures={closures} where={where} onChange={(eve) => patch({ eve })} />}
          </div>
          <p className="text-center text-[13px] text-[var(--muted)]">
            {t("Zmenili ste plány?")}{" "}
            <button type="button" onClick={remove} className="min-h-10 font-semibold underline underline-offset-[3px]">
              {t("Odstrániť z Mojich výletov")}
            </button>
          </p>
        </div>
      )}

      <Reveal open={!paged && !!saved && (askEve || status !== "saving")} className="roll-flex-gap" appear animate={touched}>
        {saved && (
          <div className="overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--ok)_35%,transparent)]">
            <div className="flex items-center gap-2.5 bg-[var(--ok-bg)] px-3 py-2.5 text-[var(--ok)]">
              <span aria-hidden="true" className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-[var(--ok)] text-[var(--ok-bg)]">
                <UiIcon name="check" size={15} />
              </span>
              <div className="min-w-0 flex-1 leading-tight">
                <p role="status" className="text-[15px] font-bold">
                  {saving.autoSaved ? t("Zmena uložená") : t("Uložené")}
                </p>
                <p className="text-[14.5px]">
                  {/* Two pieces that never break inside: on a 320 px phone "o 08:00" goes under the day as one piece. */}
                  <span className="whitespace-nowrap">
                    {day && <>{day.word} </>}
                    <span className="font-data text-[17px]">{day ? day.date : shortDate(saved.date, lang)}</span>
                  </span>{" "}
                  <span className="whitespace-nowrap">
                    {t(saved.driveMin !== null ? "vyraziť o" : "začať o")} <span className="font-data text-[17px]">{saved.time}</span>
                  </span>
                </p>
                {saved.offline === "ok" && installed && <p className="mt-0.5 text-[13.5px]">{t("Funguje aj bez signálu.")}</p>}
              </div>
              <button
                type="button"
                onClick={remove}
                className="-my-2.5 -mr-1.5 shrink-0 self-stretch px-1.5 text-[13.5px] font-semibold whitespace-nowrap underline underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                {t("Odstrániť")}
              </button>
            </div>
            <LangLink
              href="/ulozene"
              onClick={() => track("my_trips_open", { from: "saved" })}
              className="flex min-h-12 items-center justify-between border-t border-[color-mix(in_srgb,var(--ok)_35%,transparent)] bg-[var(--card-bg)] px-3.5 text-[15px] font-bold text-[var(--foreground)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              {t("Pozrieť v Mojich výletoch")}
              <UiIcon name="chev" size={18} />
            </LangLink>
          </div>
        )}
      </Reveal>

      <Reveal open={!!saved && askEve && !sheet} className="roll-flex-gap" appear animate={touched}>
        {saved && (
          <div className="rounded-xl border border-[var(--border)] p-3 text-sm">
            <EveReminder planSaved={!saving.unsaved} ask trip={saved} plan={plan} sun={sun} closures={closures} where={where} onChange={(eve) => patch({ eve })} onAsked={saving.doneAskEve} />
          </div>
        )}
      </Reveal>

      {showButton && saved && status === "saving" && saveButton}

      {saved && askHeard && !sheet && <HeardFrom onDone={saving.doneAskHeard} />}

      {sheet &&
        createPortal(
          <div className="fixed inset-0 z-[70] flex flex-col justify-end lg:items-center lg:justify-center" role="dialog" aria-modal="true" aria-labelledby="saved-sheet-title">
            <div data-state={closing ? "closed" : "open"} className="pres pres-backdrop absolute inset-0 bg-black/50" onClick={closeSheet} />
            <div ref={panel} tabIndex={-1} data-state={closing ? "closed" : "open"} className="pres pres-sheet-box relative flex max-h-[85vh] flex-col gap-3 overflow-y-auto rounded-t-[22px] outline-none border-t border-[var(--border)] bg-[var(--card-bg)] px-4 pt-2.5 pb-[calc(16px+env(safe-area-inset-bottom))] shadow-[var(--shadow-float)] lg:w-[480px] lg:rounded-[22px] lg:border lg:p-5">
              {/* A computer gets a box in the middle (since 23 Dec 2026 its plan is the phone's pages too): no grab bar there. */}
              <span aria-hidden="true" className="h-1.5 w-10 self-center rounded-full bg-[var(--border)] lg:hidden" />
              {/* The trip's photo with what was saved (round 4, Peter 30 Dec 2026: P3's one question at a time with P1's photo). */}
              <div className="relative h-[140px] shrink-0 overflow-hidden rounded-2xl bg-[var(--accent)] text-white">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} {...thumbSrcSet(photo)} sizes="480px" style={{ objectPosition: photoFocus(photo) }} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <UiIcon name="peak" size={72} className="absolute top-3 right-3 opacity-25" />
                )}
                <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0)_25%,rgba(10,20,35,.82)_100%)]" />
                <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-lg bg-white py-1 pr-2.5 pl-1.5 text-[13.5px] font-extrabold text-[var(--ok)]">
                  <UiIcon name="check" size={16} />
                  {saving.autoSaved ? t("Zmena uložená") : t("Uložené")}
                </span>
                {steps > 1 && (
                  <span className="absolute top-[18px] right-3 flex gap-1.5" aria-label={t("Otázka {n} z {all}", { n: stepNo + 1, all: steps })}>
                    {[0, 1].map((k) => (
                      <span key={k} className={`h-[7px] rounded-full transition-all motion-reduce:transition-none ${k === stepNo ? "w-[18px] bg-white" : "w-[7px] bg-white/55"}`} />
                    ))}
                  </span>
                )}
                <span className="absolute inset-x-3.5 bottom-3 leading-tight">
                  <strong id="saved-sheet-title" className="font-display block truncate text-[22px]">{saved.name}</strong>
                  <span className="block text-[14px]">
                    {day ? `${day.word} ${day.date}` : shortDate(saved.date, lang)} · {t(saved.driveMin !== null ? "vyraziť o" : "začať o")} {saved.time}
                  </span>
                </span>
              </div>
              {stepNow === "eve" && (
                <EveReminder planSaved={!saving.unsaved} ask step trip={saved} plan={plan} sun={sun} closures={closures} where={where} onChange={(eve) => patch({ eve })} onAsked={saving.doneAskEve} />
              )}
              {stepNow === "heard" && (
                <>
                  <p className="font-display px-0.5 text-[20px] leading-tight font-bold">{t("Ako ste sa o Túruj dozvedeli?")}</p>
                  <HeardFrom tiles onDone={saving.doneAskHeard} />
                </>
              )}
            </div>
          </div>,
          document.body
        )}

      {notePresence.mounted &&
        createPortal(
          <div
            role="status"
            data-state={notePresence.state}
            className="pres pres-bar fixed inset-x-3 bottom-[calc(68px+env(safe-area-inset-bottom))] z-[60] mx-auto flex min-h-[60px] max-w-md items-center gap-3 rounded-2xl bg-[#14233b] px-3.5 py-3 text-white shadow-[var(--shadow-float)] lg:right-auto lg:left-[max(12px,calc((var(--plan-col-w,420px)-430px)/2))] lg:mx-0 lg:min-h-[64px] lg:w-[min(430px,calc(var(--plan-col-w,420px)-24px))] lg:max-w-none lg:px-4"
          >
            <span aria-hidden className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-[#2e9e57] lg:h-[34px] lg:w-[34px]">
              <UiIcon name="check" size={17} className="lg:h-[19px] lg:w-[19px]" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <b className="block text-[15px] lg:text-[16px]">{t("Uložené v Mojich výletoch")}</b>
              <span className="block text-[13px] text-[#c9d6e6] lg:hidden">{t("Nájdete ho v spodnej lište na úvode.")}</span>
              <span className="hidden text-[13.5px] text-[#c9d6e6] lg:block">{t("Nájdete ho hore pod Moje výlety.")}</span>
            </span>
          </div>,
          document.body
        )}

      {/* A browser tab is promised nothing about working without signal (C224), so a failed copy is only said in the installed app. */}
      {status === "error" && installed && (
        <p className="flex items-start gap-1.5 text-sm text-[var(--warn)]">
          <UiIcon name="warn" size={16} className="mt-0.5" />
          <span>{t("Výlet je uložený, ale kópia bez signálu sa nepodarila. Skúste to znova so signálom.")}</span>
        </p>
      )}

      {!withButton && status !== "saving" && shareButton(true)}

      {!paged && saved && status !== "saving" && !askEve && <EveReminder planSaved={!saving.unsaved} trip={saved} plan={plan} sun={sun} closures={closures} where={where} onChange={(eve) => patch({ eve })} />}
    </div>
  );
}

/** The "Na cestu" card's content: the navigation buttons and the GPX download (sharing moved next to Save, C247). */
export function TripHandoff({ nav = null, gpx = null }: HandoffProps) {
  return (
    <div className="flex flex-col gap-3">
      {nav}
      {gpx}
    </div>
  );
}

/**
 * In the box of a friend's shared plan (C91): the friend keeps the plan in one tap, with the offline copy and
 * the question about the evening-before reminder, without scrolling to the save block of the day card. On a
 * closed day it stays away: the card below holds the closure box and its own save.
 */
export function SharedSave({ saving, plan, sun, closures = [], where = null }: { saving: TripSave; plan: TripPlan["plan"]; sun: LatLng | null; closures?: Closure[]; where?: Props["where"] }) {
  const t = useT();
  const installed = useInstalled();
  const { saved, changed, status, progress } = saving;
  if (saving.closedDay) return null;
  if (status === "saving")
    return (
      <p role="status" className="font-semibold">
        {installed && progress.total
          ? t("Ukladám mapu na cestu bez signálu… ({done}/{total})", { done: progress.done, total: progress.total })
          : t("Ukladám…")}
      </p>
    );
  if (saved && !changed)
    return (
      <div className="flex flex-col gap-2">
        <p role="status">
          <strong>{t("Uložené.")}</strong> {t("Nájdete to v")}{" "}
          <LangLink href="/ulozene" className="underline">
            {t("Mojich výletoch")}
          </LangLink>
          {saved.offline === "ok" && installed ? t(", funguje aj bez signálu. ").trimEnd() : "."}
        </p>
        {saving.askEve === "shared" && (
          <div className="rounded-xl bg-[var(--card-bg)] p-3">
            <EveReminder planSaved={!saving.unsaved} ask trip={saved} plan={plan} sun={sun} closures={closures} where={where} onChange={(eve) => saving.patch({ eve })} onAsked={saving.doneAskEve} />
          </div>
        )}
      </div>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <button type="button" onClick={() => saving.onSave("shared")} disabled={saving.notReady} className={primary}>
        {t("Uložiť si výlet")}
      </button>
      <p className="text-xs text-[var(--muted)]">{installed ? t("Aj s mapou bez signálu a pripomienkou večer vopred.") : t("Aj s pripomienkou večer vopred.")}</p>
    </div>
  );
}

const PROMO_BUTTON = "shrink-0 rounded-[var(--radius-chip)] bg-[var(--accent)] px-3 py-2 font-bold whitespace-nowrap text-[var(--accent-contrast)]";

/**
 * "Získať appku": the one-time offer to put the saved trip on the home screen. A card of its own under the
 * "Navigácia a zdieľanie" card, so it doesn't mix with saving, sharing and navigating.
 */
export function AppPromo() {
  const t = useT();
  const installed = useInstalled();
  // iPhone and iPad: the offer is the App Store app (24 Dec 2026), also for a home-screen copy of the site.
  const ios = useIosBrowser();
  // Closed once (here or on the home page's bar), the app offer stays away. Hidden until the browser has been asked.
  const [appClosed, setAppClosed] = useState(true);
  useEffect(() => {
    let closed = false;
    try {
      closed = localStorage.getItem(APP_BAR_KEY) === "closed";
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAppClosed(closed);
  }, []);
  function closeApp() {
    setAppClosed(true);
    try {
      localStorage.setItem(APP_BAR_KEY, "closed");
    } catch {}
  }
  if ((installed && !ios) || appClosed) return null;
  return (
        <div className="flex items-center gap-3 rounded-[var(--radius-card)] bg-[var(--sun-soft)] p-3 text-sm">
          <span className="min-w-0 flex-1">
            {ios ? t("Hore na kopci bez signálu? Appka Túruj pre iPhone vám pripomenie návrat aj bez signálu.") : t("Hore na kopci bez signálu? Uložený výlet otvoríte najrýchlejšie z ikony na ploche.")}
          </span>
          {ios ? (
            <a href={APP_STORE_URL} onClick={() => track("app_store", { from: "saved" })} className={PROMO_BUTTON}>
              {t("Získať appku")}
            </a>
          ) : (
            <LangLink href="/aplikacia" onClick={() => track("app_link", { from: "saved" })} className={PROMO_BUTTON}>
              {t("Získať appku")}
            </LangLink>
          )}
          <button type="button" onClick={closeApp} aria-label={t("Zavrieť")} className="-mr-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-xl leading-none text-[var(--muted)]">
            ×
          </button>
        </div>
  );
}
