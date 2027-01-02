import { COUNTED_HOSTS } from "@/lib/site";

// Product events sent to Umami (see components/Analytics.tsx). Umami sets no
// cookies and stores nothing on the device. Never put coordinates, typed
// places or anything personal into event data: a trail slug is the most.

/** Every event name in one place, so the dashboard stays tidy. */
export type AnalyticsEvent =
  | "start_set" // a start is known: GPS, a typed place, or one remembered from an earlier visit
  | "trip_open" // a trip page was viewed
  | "trip_saved" // "Uložiť výlet" tapped
  | "share" // "Zdieľať výlet" tapped
  | "share_sent" // the share sheet sent it, or the text was copied
  | "shared_open" // a friend opened a shared plan link
  | "link_open" // a smart link (/vylet, often written by an AI assistant) opened a trip with its day (day) or kids pace (kids) set
  | "own_trip_link" // "Naplánujte si vlastný výlet" tapped on a friend's shared plan
  | "gpx_download" // "Stiahnuť GPX trasu" tapped
  | "nav_open" // hand-off to Google Maps / a map app
  | "transit_open" // cp.sk link opened
  | "tester_signup_open" // "Chcem testovať" footer link tapped
  | "plus_want" // "Chcel by som to" on /plus (Túruj+ price test)
  | "plus_no" // "Za túto cenu nie" on /plus
  | "app_link" // "Získať appku" tapped: home bottom bar or after saving a trip
  | "app_store" // a link to the iPhone app in the App Store: home bottom bar (from: bar), after saving (from: saved), reminders (from: reminders), /aplikacia (from: page)
  | "app_installed" // Android install dialog accepted on /aplikacia
  | "app_first_open" // iPhone app: the first page load on this phone after installing (VisitBeacon); about the number of downloads that were opened
  | "trip_done" // a saved trip marked as done: "Už sme tu boli" in Moje výlety (how: list) or "Áno" to "Boli ste tu?" on the trip page (how: ask) or on the home page (how: home), or "Boli sme tu" by hand on the trip page (how: page); "Nie" afterwards does not take it back
  | "review_sent" // the quick review was accepted by the server
  | "on_trail" // "Začať výlet" tapped on a saved trip in Moje výlety (trail mode opens)
  | "walk_record" // iPhone app: "Spustiť záznam" in trail mode started recording the walk
  | "walk_gpx" // iPhone app: "Uložiť GPX" tapped on a recorded walk in Moje výlety
  | "plan_moved" // "Iný deň" on a plan whose day has passed moved it to a new day (from: home / ask / list); a total, never tied to an account
  | "plan_cancelled" // "Zrušiť" on a plan whose day has passed removed it (from: home / ask / list); a total, never tied to an account
  | "plan_open" // the way back to a saved plan was used: the strip on the home page (from: home) or "Otvoriť" in the first card of the planned trip's page (from: trip); also "Naplánovať znova" on a visited place (from: again) and "Použiť znova" on a plan whose day has passed (from: passed)
  | "plan_autosave" // a saved plan, opened as saved, saved its own change while edited (C234)
  | "my_trips_open" // a link to Moje výlety: "Pozrieť v Mojich výletoch" after saving (from: saved), "všetky výlety" in the home plan strip (from: home-plan), the Moje výlety row on the home page (from: home), the phone's bottom bar (from: tabbar)
  | "plan_commit" // North Star: the first save, send, navigation or GPX for a trail in this page load (sent by track())
  | "list_empty" // the home trip list came back empty for the chosen filters (trackListEmpty)
  | "heard_from" // one-tap "Ako ste sa o nás dozvedeli?" after the first saved trip on this device
  | "eve_planned" // the evening-before reminder was switched on for a saved trip (push)
  | "eve_sent" // the evening-before reminder went out (counted in the worker log, not in Umami)
  | "ics_download" // "Pridať do kalendára" tapped
  | "day_pick" // a day chosen in the day picker: dnes / zajtra / so / ne / iny
  | "trip_search" // a search on the home page was run: hit (something found) or miss
  | "trip_search_town"; // a known town was typed into the trip search (the "Vyrážam z …" row showed)

type EventData = Record<string, string | number | boolean>;

/** Also added to our own monthly totals (app/api/event, lib/eventCounts.ts; per month in event_month and per day in event_day), since Umami's free plan has no API a script could read (only a CSV export by hand). */
const KEPT: ReadonlySet<AnalyticsEvent> = new Set(["start_set", "trip_open", "trip_saved", "share_sent", "shared_open", "nav_open", "plus_want", "plus_no", "plan_commit", "heard_from", "gpx_download", "on_trail", "list_empty", "day_pick", "trip_search", "trip_done", "review_sent", "app_first_open"]);

/**
 * The actions that mean "this trip is planned", and the name each gives in plan_commit's `via`.
 * One plan often brings several (save, send, both navigation buttons): plan_commit counts it once
 * per trail per page load, so the North Star (planned trips a week) isn't counted four times.
 */
const COMMIT_VIA: Partial<Record<AnalyticsEvent, string>> = { trip_saved: "save", share_sent: "share", nav_open: "nav", gpx_download: "gpx" };
// In memory only: a new page load may count the same trail again, as the reports define it.
const committed = new Set<string>();

/** The channels heard_from may carry: fixed choices, so nothing typed is ever sent. */
export const HEARD_FROM = ["google", "ai", "facebook", "instagram", "tiktok", "kamarat", "skola", "klub", "ine"] as const;

declare global {
  interface Window {
    umami?: { track: (name: string, data?: EventData) => void };
  }
}

/**
 * How long since the visitor landed, as a coarse bucket ("0-2 min"), for the
 * "plan sent within two minutes" goal. Read from the page's own clock, which
 * keeps running across in-app navigation and stores nothing on the device.
 */
export function sinceArrival(): string {
  if (typeof performance === "undefined") return "unknown";
  const min = performance.now() / 60_000;
  if (min < 2) return "0-2 min";
  if (min < 5) return "2-5 min";
  if (min < 15) return "5-15 min";
  return "15+ min";
}

// Umami's own "don't count this browser" switch; our counters honour it too.
const OPT_OUT_KEY = "umami.disabled";

/**
 * "/statistiky?nepocitat=1" stops counting this browser (the team's own
 * phones), "?nepocitat=0" undoes it. Kept in this browser only. Only on
 * /statistiky, where the page says so: on any page, a shared link carrying
 * the flag would quietly stop counting everyone who opened it.
 */
export function applyOptOut(): void {
  try {
    if (window.location.pathname.replace(/\/$/, "") !== "/statistiky") return;
    const v = new URLSearchParams(window.location.search).get("nepocitat");
    if (v === "1") localStorage.setItem(OPT_OUT_KEY, "1");
    else if (v === "0") localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/** "Nepočítať ma" on /sukromie: a button, so no link can switch it for someone else. */
export function setOptedOut(off: boolean): void {
  try {
    if (off) localStorage.setItem(OPT_OUT_KEY, "1");
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Storage blocked: nothing is remembered, and nothing to switch.
  }
}

export function optedOut(): boolean {
  try {
    return Boolean(localStorage.getItem(OPT_OUT_KEY));
  } catch {
    return false;
  }
}

/** Whether this page load may count: the real site, a person, not one of us. */
export function countsHere(): boolean {
  return COUNTED_HOSTS.includes(window.location.host) && !navigator.webdriver && !optedOut();
}

// Events from before Umami's script has loaded (it starts after the page is interactive): a shared
// link's "shared_open" fires on the first render and was lost. They wait here, up to UMAMI_WAIT_MS.
const UMAMI_WAIT_MS = 15_000;
const waiting: [string, EventData | undefined][] = [];
let waitTimer: ReturnType<typeof setInterval> | null = null;

function sendToUmami(name: string, data?: EventData): void {
  if (window.umami) {
    window.umami.track(name, data);
    return;
  }
  waiting.push([name, data]);
  if (waitTimer) return;
  const since = Date.now();
  waitTimer = setInterval(() => {
    const umami = window.umami;
    if (!umami && Date.now() - since < UMAMI_WAIT_MS) return;
    clearInterval(waitTimer!);
    waitTimer = null;
    const queued = waiting.splice(0);
    // Blocked or never loaded: drop them, as before.
    if (umami) for (const [n, d] of queued) umami.track(n, d);
  }, 500);
}

// Our own counters (visit days, kept events) wait for a sign of a person: a tap, click, key, wheel or
// mouse move the browser itself reports as real (isTrusted). Crawlers that run pages in a full browser
// never touch the page; on 14 Dec 2026 ~5,100 of them counted as one-day visitors. Someone who opens
// a page and leaves without touching it is not counted here (Umami still counts the view).
const PERSON_SIGNS = ["pointerdown", "keydown", "touchstart", "wheel", "mousemove"] as const;
let personSeen = false;
const untilPerson: (() => void)[] = [];

function personNow(e: Event): void {
  if (!e.isTrusted || personSeen) return;
  personSeen = true;
  for (const sign of PERSON_SIGNS) window.removeEventListener(sign, personNow, true);
  for (const run of untilPerson.splice(0)) run();
}

// Watch from the first moment the page runs, so a tap before the counters ask still counts.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  for (const sign of PERSON_SIGNS) window.addEventListener(sign, personNow, { capture: true, passive: true });
}

/** Runs `run` once this page load has seen a person (at once if it already has). */
export function whenPerson(run: () => void): void {
  if (personSeen) run();
  else untilPerson.push(run);
}

function keep(name: string, detail: string): void {
  const body = JSON.stringify({ name, detail });
  whenPerson(() => {
    if (!navigator.sendBeacon?.("/api/event", body)) {
      fetch("/api/event", { method: "POST", body, keepalive: true }).catch(() => {});
    }
  });
}

/** The all-time visit marks this visit reached (lib/lifetimeVisits.ts), to our own counters only: not an Umami event. */
export function keepVisitMarks(marks: readonly string[]): void {
  for (const mark of marks) keep("visit_days", mark);
}

let usedSent = false;

/** Tells /api/visit that this visitor-day is a use day. Once per page load. */
function markUsed(): void {
  if (usedSent) return;
  usedSent = true;
  whenPerson(() => {
    if (!navigator.sendBeacon?.("/api/visit?used=1")) {
      fetch("/api/visit?used=1", { method: "POST", keepalive: true }).catch(() => {});
    }
  });
}

let lastEmpty = "";

/**
 * The home trip list is empty for the chosen filters. `filters` are the fixed filter choices only
 * (kind, length, ...; never a typed place or coordinates). The same combination counts once in a row.
 */
export function trackListEmpty(filters: EventData): void {
  const key = JSON.stringify(filters);
  if (key === lastEmpty) return;
  lastEmpty = key;
  track("list_empty", filters);
}

/** Send one event. Silently does nothing when Umami isn't loaded or is blocked. */
export function track(name: AnalyticsEvent, data?: EventData): void {
  if (typeof window === "undefined") return;
  try {
    sendToUmami(name, data);
    const counts = countsHere();
    if (KEPT.has(name) && counts) keep(name, String(data?.took ?? data?.how ?? data?.ch ?? data?.day ?? data?.result ?? ""));
    const via = COMMIT_VIA[name];
    const trail = data?.trail;
    if (via && typeof trail === "string" && !committed.has(trail)) {
      committed.add(trail);
      sendToUmami("plan_commit", { via, trail, took: sinceArrival() });
      if (counts) {
        keep("plan_commit", via);
        // How long it took, for the two-minute goal over every planned trip (not only saved or sent ones).
        keep("plan_took", sinceArrival());
      }
    }
    // A trip page opened or a trip saved makes this a "use day" (see /api/visit?used=1).
    if (counts && (name === "trip_open" || name === "trip_saved")) markUsed();
  } catch {
    // Analytics must never break the app.
  }
}

/** How a start came about, for start_set's `how`; never where. */
export type StartHow = "suggestion" | "typed" | "town_button" | "map_pick" | "gps" | "remembered" | "town_page";
