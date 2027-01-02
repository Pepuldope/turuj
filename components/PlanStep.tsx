"use client";

import { PLAN_RESULT_HASH, PLAN_RESULT_HASH_OLD } from "@/lib/nextPlan";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ComponentProps, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { MAP_GROW } from "@/lib/mapGestures";
import { PhoneTripMap } from "@/components/PhoneTripMap";
import { PLAN_PAGE_EVENT, PLAN_START_EVENT } from "@/components/PlanStartButton";
import { UiIcon } from "@/components/UiIcon";
import { backClick, useCameFrom } from "@/components/CameFrom";
import { useRouter } from "next/navigation";
import type { UiIconName } from "@/lib/uiIcons";
import { fitOnMap } from "@/lib/mapFocus";
import { hasKeptMap, keptMapKey } from "@/lib/keptMap";
import { justPickedRoute, landAfterRoutePick, routeLoading, pickedScrollY, noteStepWhileRouteLoads, rememberOpenSteps, stepsKeptFromRoutePick } from "@/lib/planUi";
import { markAutoScroll } from "@/lib/motion";
import { PIN_OPEN } from "@/lib/pinHover";
import { pluralClass } from "@/lib/closedToday";
import { setPlanInfo, setRouteStepOpen } from "@/lib/routeHover";
import type { MapFit } from "@/lib/mapFocus";
import { useT } from "@/lib/i18n";
import { groupPlanWarnings } from "@/lib/planWarnings";
import type { PlanWarning } from "@/lib/planWarnings";
import { NARROW_QUERY, WIDE_QUERY } from "@/lib/layoutQuery";

/** One step as the provider knows it. */
export interface StepDef {
  id: string;
  /** The number shown on the badge. */
  n: number;
  title: string;
  /** Starts open. */
  open?: boolean;
  /** What the big map frames when the step is opened (wide screens). */
  fit?: MapFit;
}

interface StepsApi {
  steps: StepDef[];
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  /** Folds `from`, opens `to` and brings its header into view (focus moves there too). */
  go: (from: string, to: string) => void;
  /** Opens `id` (the others stay as they are), brings its header into view under the top bar and moves focus there. */
  openStep: (id: string) => void;
  /** Scrolls to the plan's result: the sun dial, the times and Uložiť. */
  toResult: (from: string) => void;
  /** The step was left forward with "Ďalej" (its number shows a tick). */
  isDone: (id: string) => boolean;
  /** The step opens or folds at once, without its roll (it is off the screen, see `go`). */
  isStill: (id: string) => boolean;
  /** Keeps the step being scrolled to where it stands while a step off the screen changes size (call after layout). */
  holdAnchor: () => void;
  /** Phones: the plan is a set of pages, one step each (Peter, 16 Dec 2026, design PWcSG2AQc2niwvXaS1Qpw9). */
  paged: boolean;
  /** The page shown on a phone: "info" (the trip, before planning), a step's id, or "result" (Váš deň). */
  page: string;
}

/** How long a step takes to fold and to unfold (the `.reveal` rules in app/globals.css use the same). */
const FOLD_MS = 220;
/** Finished steps, kept across a route pick like the open steps are (a new page, the same plan). */
let keptDone: Record<string, boolean> = {};
/** The phone page shown, kept across a route pick (a new page, the same plan). */
let keptPage = "info";

const StepsContext = createContext<StepsApi | null>(null);

/** The plan's steps from inside PlanStepsProvider (the day's facts open a step with it). */
export function usePlanSteps(): StepsApi | null {
  return useContext(StepsContext);
}

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The gap kept between what a scroll brings up and the edge above it. */
const SCROLL_GAP = 12;
/** How long the glide to the next step takes. */
const GLIDE_MS = 650;

/**
 * Scrolls `el` to the top of the window: just under the phone's top bar when the bar is showing (its real height read
 * from the page, safe-area padding for the notch included), at the very top when it is hidden. The page's own glide
 * leaves the bar as it was (lib/motion.ts), so it lines up either way; counted always, the hidden bar left an empty
 * strip over the step (Peter, 18 Nov). Wide screens have no bar over the column.
 */
function scrollUnderBar(el: Element | null | undefined) {
  if (!el) return;
  const behavior: ScrollBehavior = reduced() ? "auto" : "smooth";
  const { box, top } = underBar(el);
  markAutoScroll(behavior === "smooth" ? 900 : 150);
  if (box) box.scrollTo({ top, behavior });
  else window.scrollTo({ top, behavior });
}

/** What to scroll (a wide screen's column box, or the window when null) and to where, to bring `el` under the bar. */
function underBar(el: Element): { box: HTMLElement | null; top: number } {
  // Wide screens scroll the left column inside its own box (the map stays beside it), with no bar over it.
  let box: HTMLElement | null = el.parentElement;
  while (box && box !== document.body && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
  if (box && box !== document.body) return { box, top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - SCROLL_GAP };
  const phone = window.matchMedia(NARROW_QUERY).matches;
  // TopBar sets data-dock: "out" while the bar is slid away.
  const bar = phone && document.documentElement.dataset.dock !== "out" ? document.querySelector<HTMLElement>("[data-topbar]") : null;
  return { box: null, top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - (bar?.offsetHeight ?? 0) - SCROLL_GAP) };
}

/**
 * Keeps the page at its top for a moment. A saved plan was opened by an address with a hash (#vas-den), and the browser
 * goes looking for that place by itself, after the page has put itself at the top: the plan opened at its last cards
 * (test of the iPhone app, 22 Dec 2026). Gives way at once to a finger, wheel or key. Returns the stop function.
 */
function holdTop(ms = 2000): () => void {
  const evs = ["wheel", "touchstart", "keydown", "mousedown"];
  const until = performance.now() + ms;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const ev of evs) window.removeEventListener(ev, stop);
  };
  for (const ev of evs) window.addEventListener(ev, stop, { passive: true });
  const step = () => {
    if (window.scrollY > 0) {
      markAutoScroll(150);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    if (performance.now() < until) frame = requestAnimationFrame(step);
    else stop();
  };
  frame = requestAnimationFrame(step);
  return stop;
}

/**
 * Glides to `el` like scrollUnderBar, but follows it: the place it ends at is measured again on every
 * frame, minus the fold still to come. "Ďalej" folds the step above while it scrolls, so a target measured
 * once (before or after the fold) is a stale one and the glide overshoots or lands short. It keeps holding the spot until the fold
 * has finished (`holdMs`), and gives way at once to a finger, wheel or key. Returns the stop function.
 */
function glideUnderBar(el: Element, holdMs: number, folding: Element | null, onFrame?: (done: boolean) => void): () => void {
  // The step left behind is above `el` and is still folding away: where `el` will stand is where it stands
  // now minus what is left of that step's body (the body is the section's second child, gone once folded).
  const toFold = () => (folding?.children[1]?.getBoundingClientRect().height ?? 0);
  const where = () => {
    const u = underBar(el);
    return { box: u.box, top: Math.max(0, u.top - toFold()) };
  };
  const start = where();
  const from = start.box ? start.box.scrollTop : window.scrollY;
  // Glides the distance left to the target, not between two fixed spots: a step folding off the screen moves the
  // target and the scroll together (holdAnchor), and the glide must not jump with it.
  const dist0 = start.top - from;
  // Slow, and slower the further it goes (Peter, 17 Nov: "scroll slowly to the next card"): 0.5-0.9 s.
  const ms = Math.min(GLIDE_MS + 300, Math.max(GLIDE_MS - 150, GLIDE_MS - 250 + Math.abs(dist0) * 0.4));
  // Time on the glide's own clock: a frame that comes late (a map starting up) advances it one frame, not the whole
  // delay, so the glide carries on from where it was instead of jumping ahead.
  let clock = 0;
  let last = performance.now();
  const t0 = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) window.removeEventListener(ev, stop);
  };
  for (const ev of ["wheel", "touchstart", "keydown", "mousedown"]) window.addEventListener(ev, stop, { passive: true });
  const step = (now: number) => {
    const { box, top } = where();
    clock += Math.min(now - last, 34);
    last = now;
    const p = Math.min(1, clock / ms);
    // Slow at both ends: a hard start on top of the fold moving under it read as a jerk (Peter, 17 Nov).
    const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const at = top - dist0 * (1 - eased);
    markAutoScroll();
    if (box) box.scrollTo({ top: at, behavior: "instant" });
    else window.scrollTo({ top: at, behavior: "instant" });
    const more = clock < ms || now - t0 < holdMs;
    onFrame?.(!more);
    if (more) frame = requestAnimationFrame(step);
    else stop();
  };
  frame = requestAnimationFrame(step);
  return stop;
}

/**
 * Which steps are open, shared by the steps (they can be far apart in the tree: the route step comes
 * from the server) so "Ďalej" can fold one and open the next. Nothing is remembered across visits.
 */
export function PlanStepsProvider({ steps, resultId, name, children }: { steps: StepDef[]; resultId: string; /** The trip's name, for the phone pages' header. */ name?: string; children: ReactNode }) {
  // Pages on every screen since 23 Dec 2026 (Peter's picks A + A, design AGBpZnXXY1u8z43Lkj1RpY): the computer gets the
  // phone's step pages too, in a column beside the big map. False on the server and in the first frame.
  const paged = useMounted();
  const [page, setPage] = useState<string>(() => (stepsKeptFromRoutePick() && keptPage ? keptPage : "info"));
  // A step the visitor headed to after picking a route, while the route's page was still on its way (lib/planUi.ts).
  const [landing] = useState(landAfterRoutePick);
  // After picking a route (a new page, same plan) the steps stay as they were.
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    const kept = stepsKeptFromRoutePick();
    if (!kept) keptDone = {};
    const o = kept ?? Object.fromEntries(steps.map((s) => [s.id, !!s.open]));
    return landing ? { ...o, [landing.from]: landing.from === landing.to, [landing.to]: true } : o;
  });
  useEffect(() => rememberOpenSteps(open), [open]);
  // The big map lights up other routes only while step 1 is open (C186), however it was shut.
  const hasRouteStep = steps.some((s) => s.id === "route");
  useEffect(() => setRouteStepOpen(hasRouteStep ? !!open.route : null), [hasRouteStep, open.route]);
  useEffect(() => () => setRouteStepOpen(null), []);
  const [done, setDone] = useState<Record<string, boolean>>(() => keptDone);
  useEffect(() => {
    keptDone = done;
  }, [done]);
  // Landing after a route pick, the first run of the effect below glides on to the step the visitor headed to.
  const pending = useRef<{ to: string; from: string; forward: boolean } | null>(landing ? { to: landing.to, from: landing.to, forward: false } : null);
  // Steps that open or fold without their roll, because they do it off the screen (Peter, 17 Nov).
  const [still, setStill] = useState<Record<string, boolean>>({});
  // The step header to keep in place while a step off the screen changes size, until `until`.
  const anchor = useRef<{ el: Element; top: number; until: number } | null>(null);
  const anchorEl = (el: Element | null | undefined) => {
    if (el) anchor.current = { el, top: el.getBoundingClientRect().top, until: performance.now() + 600 };
  };
  const anchorOn = (id: string) => {
    const el = document.getElementById(`plan-step-${id}`)?.closest("section");
    if (el) anchor.current = { el, top: el.getBoundingClientRect().top, until: performance.now() + 600 };
  };
  // The glide moves the page on purpose: after each of its frames the held step's spot is measured again, so a hold
  // only undoes what changed in size since that frame. Measured once at the click, a hold that came late (the step
  // left behind folding as the glide ends, within the 600 ms) pulled the page back onto the step being left,
  // and "Späť" ended there with the step asked for open off the screen above (Peter, 18 Nov).
  const rebaseAnchor = () => {
    const a = anchor.current;
    if (a) a.top = a.el.getBoundingClientRect().top;
  };
  // The visitor's own wheel, finger or key takes over: nothing is held after that.
  useEffect(() => {
    const drop = () => (anchor.current = null);
    const evs = ["wheel", "touchstart", "keydown", "mousedown"];
    for (const ev of evs) window.addEventListener(ev, drop, { passive: true, capture: true });
    return () => {
      for (const ev of evs) window.removeEventListener(ev, drop, { capture: true });
    };
  }, []);
  const holdAnchor = () => {
    const a = anchor.current;
    if (!a || performance.now() > a.until) return;
    const by = a.el.getBoundingClientRect().top - a.top;
    if (Math.abs(by) < 0.5) return;
    const { box } = underBar(a.el);
    markAutoScroll();
    if (box) box.scrollTop += by;
    else window.scrollBy({ top: by, behavior: "instant" });
  };
  // The running glide, kept here (not as an effect cleanup) so the next step opening a beat later doesn't cancel it.
  const glide = useRef<(() => void) | null>(null);
  useEffect(() => () => glide.current?.(), []);
  const fitFor = (id: string) => steps.find((s) => s.id === id)?.fit;
  // Phones: one page at a time. The address keeps the page (#krok-2), so the phone's own Back goes a page back.
  const showPage = (to: string, push = true) => {
    const was = keptPage;
    keptPage = to;
    setPage(to);
    if (to !== "info" && to !== "result") {
      setStill((x) => ({ ...x, [to]: true }));
      setOpen((o) => ({ ...o, [to]: true }));
    }
    // While a picked route's page is on its way, a new history entry for the old route's address won that race and
    // the plan stayed on the old route (outside review, Dec 2026). The new page writes the step into its own address.
    // A new page moves the focus to its step (outside review, Dec 2026, WCAG 2.4.3): a screen reader hears where it is
    // now and the keyboard goes on from there, not from the button of the page left behind.
    if (push && to !== "info") {
      requestAnimationFrame(() => {
        const el = to === "result" ? document.getElementById(resultId) : document.getElementById(`plan-step-${to}`);
        if (!el) return;
        if (!el.hasAttribute("tabindex") && el.tagName !== "BUTTON") {
          el.setAttribute("tabindex", "-1");
          el.style.outline = "none";
        }
        el.focus({ preventScroll: true });
      });
    }
    // Back history (outside review, Dec 2026): the page already open adds no second entry, and going to the page
    // this one was opened from ("Späť") steps the history back instead of adding to it, as the phone's back would.
    const here = (history.state as { planPage?: string; from?: string } | null) ?? null;
    if (push && !routeLoading() && to !== was) {
      if (here?.planPage === was && here?.from === to) history.back();
      else {
        const n = to === "info" ? 0 : to === "result" ? steps.length + 1 : steps.findIndex((s) => s.id === to) + 1;
        const url = `${location.pathname}${location.search}${n ? `#krok-${n}` : ""}`;
        history.pushState({ planPage: to, from: was }, "", url);
      }
    }
  };
  const fromHash = () => {
    if (location.hash === PLAN_RESULT_HASH || location.hash === PLAN_RESULT_HASH_OLD) return "result";
    const m = /^#krok-(\d+)$/.exec(location.hash);
    const n = m ? Number(m[1]) : 0;
    return n === 0 ? "info" : n > steps.length ? "result" : (steps[n - 1]?.id ?? "info");
  };
  useEffect(() => {
    if (!paged) return;
    let letGo: (() => void) | null = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (location.hash.startsWith("#krok-")) showPage(fromHash(), false);
    // A saved plan opened from Moje výlety or the home strip: straight to Váš deň (Peter, 22 Dec 2026).
    else if (location.hash === PLAN_RESULT_HASH || location.hash === PLAN_RESULT_HASH_OLD) {
      showPage("result", false);
      history.replaceState({ planPage: "result" }, "", `${location.pathname}${location.search}#krok-${steps.length + 1}`);
      letGo = holdTop();
    }
    else if (page !== "info") history.replaceState({ planPage: page }, "", `${location.pathname}${location.search}#krok-${page === "result" ? steps.length + 1 : steps.findIndex((s) => s.id === page) + 1}`);
    const onPop = () => showPage(fromHash(), false);
    // "Naplánovať výlet" on a computer's intro page (PlanStartButton): the first step, as Ďalej would open it.
    const onStart = () => showPage(steps[0].id);
    const onPage = (e: Event) => {
      const to = (e as CustomEvent<string>).detail;
      if (to === "info" || to === "result" || steps.some((s) => s.id === to)) showPage(to);
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener(PLAN_START_EVENT, onStart);
    window.addEventListener(PLAN_PAGE_EVENT, onPage);
    return () => {
      letGo?.();
      window.removeEventListener("popstate", onPop);
      window.removeEventListener(PLAN_START_EVENT, onStart);
      window.removeEventListener(PLAN_PAGE_EVENT, onPage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged]);
  // The page as an attribute of the document: app/globals.css shows only what belongs on it (phones only).
  const first = steps[0]?.id;
  // This page opened from a route pick: its first step page keeps the scroll (only the first run, not later steps).
  const pickMount = useRef(justPickedRoute());
  const shownPage = useRef<string | null>(null);
  // Mounted while the page itself was loading (true), or by a route pick inside the open page (false).
  const hydratedAtMount = useRef(!hydrated);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!paged) {
      delete root.dataset.planPage;
      delete root.dataset.planFirst;
      return;
    }
    root.dataset.planPage = page;
    if (page === first) root.dataset.planFirst = "";
    else delete root.dataset.planFirst;
    root.style.removeProperty("--plan-map-h");
    // A map left grown on the page before held the whole page still (overflow hidden): the info page could not scroll
    // until the plan was opened and closed again (Peter, 18 Dec 2026).
    delete root.dataset.mapOpen;
    delete root.dataset.mapDrag;
    // A new step page opens at its top; a route pick (a new route page on the same step) stays where it was: it jumped
    // to the top while the map glided, and back down after (Peter, 19 Dec 2026).
    const stay = pickMount.current ? pickedScrollY() : null;
    pickMount.current = false;
    // The trip's own page on its first run is where the visitor already is: a jump to the top threw a page they had
    // started to scroll while it loaded back up (outside review, Dec 2026).
    if (!(page === "info" && shownPage.current === null && stay === null)) {
      markAutoScroll(150);
      window.scrollTo({ top: stay ?? 0, behavior: "instant" });
    }
    if (page !== "info") {
      // Váš deň: the big map beside it shows the whole day, not the last stop looked at.
      const fit = page === "result" ? "day" : fitFor(page);
      if (fit) fitOnMap(fit);
    }
    // Computers: between the trip's own page and a step the big map changes size (a card there, the whole right side
    // here). A fit asked for at once is worked out on the old size and left the route in the map's top left corner
    // (Peter, 23 Dec 2026), so the map is framed again once it has its new size. The same on a fresh load straight onto
    // a step: the first frame draws the trip's own page. A route pick (a new page, same step) keeps its size: no refit.
    const was = shownPage.current;
    shownPage.current = page;
    const resized = page === "info" ? !!was && was !== "info" : was === "info" || (was === null && hydratedAtMount.current);
    if (resized) {
      const fit = page === "info" ? "routes" : page === "result" ? "day" : (fitFor(page) ?? "routes");
      const later = setTimeout(() => fitOnMap(fit), 250);
      return () => clearTimeout(later);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paged, page, first]);
  // The trip's own page on a computer: its map card is a picture to look at, not to move (Peter, 23 Dec 2026); the
  // steps' map works as ever. `inert` keeps its pins out of the Tab order too.
  useEffect(() => {
    setPlanInfo(page === "info");
    const box = document.querySelector<HTMLElement>("[data-map-box]");
    if (box) box.inert = page === "info";
  }, [page]);
  // A layout effect: a route pick mounts the next page's plan in the same commit, and its layout effect must set the
  // page after this one has cleared it (a passive cleanup ran later and wiped it).
  useLayoutEffect(
    () => () => {
      setPlanInfo(null);
      delete document.documentElement.dataset.planPage;
      delete document.documentElement.dataset.planFirst;
    },
    []
  );
  const api: StepsApi = {
    paged,
    page,
    steps,
    isOpen: (id) => !!open[id],
    toggle: (id) => {
      // Phone pages: a step's row (the recap on "Váš deň") opens that step's page.
      if (paged) return showPage(id, true);
      if (!open[id]) {
        const fit = fitFor(id);
        if (fit) fitOnMap(fit);
      }
      setStill((x) => ({ ...x, [id]: false }));
      setOpen((o) => ({ ...o, [id]: !o[id] }));
    },
    // Peter, 17 Nov: folding one step and unfolding the next while the page scrolls made people a bit seasick. Now the
    // next step opens and the page glides slowly to it; the step left behind folds only once it is off the screen,
    // at once and with the scroll held (holdAnchor), so nothing moves in view but the glide itself.
    go: (from, to) => {
      if (paged) {
        const ahead = steps.findIndex((s) => s.id === to) > steps.findIndex((s) => s.id === from);
        if (ahead) setDone((d) => ({ ...d, [from]: true }));
        return showPage(to);
      }
      const forward = steps.findIndex((s) => s.id === to) > steps.findIndex((s) => s.id === from);
      noteStepWhileRouteLoads(from, to);
      pending.current = { to, from, forward };
      const fit = fitFor(to);
      if (fit) fitOnMap(fit);
      // Forward ("Ďalej") marks the step left behind as done; "Späť" leaves the ticks as they are.
      if (forward) setDone((d) => ({ ...d, [from]: true }));
      if (reduced()) {
        setOpen((o) => ({ ...o, [from]: false, [to]: true }));
        return;
      }
      if (forward) {
        // Below the view: it rolls out as the page comes down to it.
        setStill((x) => ({ ...x, [to]: false }));
      } else {
        // Its header off the screen above: it opens at once, with the step in view held where it is, then the page
        // glides up. Its header on the screen (the visitor scrolled up a bit): it rolls open where it is, nothing held;
        // holding the step below then pushed the page down and back up (Peter, 17 Nov).
        const head = document.getElementById(`plan-step-${to}`);
        const box = head ? underBar(head).box : null;
        const above = !!head && head.getBoundingClientRect().bottom < (box ? box.getBoundingClientRect().top : 0);
        if (above) anchorOn(from);
        setStill((x) => ({ ...x, [to]: above }));
      }
      setOpen((o) => ({ ...o, [to]: true }));
    },
    openStep: (id) => {
      if (paged) return showPage(id);
      noteStepWhileRouteLoads(id, id);
      pending.current = { to: id, from: id, forward: false };
      const fit = fitFor(id);
      if (fit) fitOnMap(fit);
      // A new object even when it is open already, so the effect below runs and brings it into view.
      setStill((x) => ({ ...x, [id]: false }));
      setOpen((o) => ({ ...o, [id]: true }));
    },
    // "Hotovo": the last step is ticked like "Ďalej" does for the others (Peter, 17 Nov) and the view glides to the day.
    // Like "Ďalej", the step folds only once it has left the screen above, at once and with the day held where it is.
    // Folded first, it pulled everything under it (the day too) up past the top in a quarter second, and the scroll then
    // came back up for it: "scrolls down rapidly and then back up" (Peter, 18 Nov).
    toResult: (from) => {
      setDone((d) => ({ ...d, [from]: true }));
      if (paged) return showPage("result");
      const result = document.getElementById(resultId);
      const left = document.getElementById(`plan-step-${from}`)?.closest("section");
      glide.current?.();
      if (!result || !left) {
        setOpen((o) => ({ ...o, [from]: false }));
        return;
      }
      // Reduced motion: a jump to the day, then the fold with the day held. Folded first, the jump was measured with the
      // step still open and the fold then pushed the day off the top (found 18 Nov).
      if (reduced()) {
        scrollUnderBar(result);
        anchorEl(result);
        setStill((x) => ({ ...x, [from]: true }));
        setOpen((o) => ({ ...o, [from]: false }));
        return;
      }
      let folded = false;
      glide.current = glideUnderBar(result, 0, null, (end) => {
        rebaseAnchor();
        if (folded) return;
        const { box } = underBar(left);
        const off = left.getBoundingClientRect().bottom <= (box ? box.getBoundingClientRect().top : 0);
        if (!off && !end) return;
        folded = true;
        anchorEl(result);
        setStill((x) => ({ ...x, [from]: true }));
        setOpen((o) => ({ ...o, [from]: false }));
      });
    },
    isDone: (id) => !!done[id],
    isStill: (id) => !!still[id],
    holdAnchor,
  };
  // After the new state is on screen: the next step's header gets the focus and the view glides to it.
  useEffect(() => {
    const go = pending.current;
    if (!go) return;
    pending.current = null;
    if (paged) return;
    const id = go.to;
    const header = document.getElementById(`plan-step-${id}`);
    header?.focus({ preventScroll: true });
    const section = header?.closest("section");
    if (!section) return;
    glide.current?.();
    if (reduced()) return scrollUnderBar(section);
    // Opened from the warnings recap: only the glide.
    if (go.from === go.to) {
      glide.current = glideUnderBar(section, 0, null, rebaseAnchor);
      return;
    }
    // The step left behind folds once it has left the screen: above it going forward, below it going back.
    const left = document.getElementById(`plan-step-${go.from}`)?.closest("section");
    let folded = false;
    // `quiet`: off the screen, at once with the step in view held. Otherwise it rolls shut as usual.
    const foldLeft = (quiet: boolean) => {
      folded = true;
      if (quiet) anchorOn(id);
      setStill((x) => ({ ...x, [go.from]: quiet }));
      setOpen((o) => ({ ...o, [go.from]: false }));
    };
    const begin = () => {
      // Going back, the step being left was held while the step above opened; that is done by now, and it must not
      // be held while the page glides away from it.
      if (!go.forward) anchor.current = null;
      glide.current = glideUnderBar(section, 0, null, onFrame);
    };
    const onFrame = (done: boolean) => {
      rebaseAnchor();
      if (folded || !left) return;
      const r = left.getBoundingClientRect();
      const { box } = underBar(left);
      const top = box ? box.getBoundingClientRect().top : 0;
      const bottom = box ? box.getBoundingClientRect().bottom : window.innerHeight;
      const off = go.forward ? r.bottom <= top : r.top >= bottom;
      if (off) foldLeft(true);
      // Still in view when the glide ends. Going back it is below the step arrived at, so its roll moves nothing above
      // it: it rolls shut where you can see it (Peter, 17 Nov: on a wide screen it snapped shut in view). Going
      // forward (a short page) it is above, and folds at once with the step in view held.
      else if (done) foldLeft(go.forward);
    };
    if (go.forward) return void begin();
    // Going back, the step above opens first (held in place, holdAnchor): the glide measures its way after that, two
    // frames on, or it starts from a stale spot and the view flicks back for a frame.
    let f2 = 0;
    const f1 = requestAnimationFrame(() => (f2 = requestAnimationFrame(begin)));
    glide.current = () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <StepsContext.Provider value={api}>
      {children}
      {paged && <PagedChrome api={api} name={name} done={done} onPage={showPage} />}
    </StepsContext.Provider>
  );
}

/**
 * The recap of the warnings the steps show, repeated where the plan is read through (people miss them while
 * setting the steps up): one row each with its sign and "Upraviť v kroku n", which opens that step. Nothing at all
 * when there is no warning (no known problem is not good news).
 */
export function PlanWarningsRecap({ warnings }: { warnings: PlanWarning[] }) {
  const api = useContext(StepsContext)!;
  const t = useT();
  if (warnings.length === 0) return null;
  const groups = groupPlanWarnings(warnings, Object.fromEntries(api.steps.map((s) => [s.id, s.n])));
  return (
    <section aria-label={t("Pred odchodom skontrolujte")} className="flex flex-col gap-2">
      <h3 className="text-base font-bold">{t("Pred odchodom skontrolujte")}</h3>
      <ul className="flex flex-col gap-2">
        {groups.map((g) => {
          const step = api.steps.find((s) => s.id === g.step);
          const red = g.tone === "danger";
          return (
            <li
              key={g.step}
              className={`flex flex-col gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ${red ? "bg-[var(--danger-bg)] text-[var(--danger)]" : "bg-[var(--warn-bg)] text-[var(--warn)]"}`}
            >
              <span className="flex items-start gap-1.5">
                <UiIcon name="warn" size={16} className="mt-0.5 shrink-0" />
                <span className="flex flex-col gap-1">
                  {step && <span className="font-bold">{t("V kroku {n} skontrolujte:", { n: String(step.n) })}</span>}
                  {g.warnings.map((w) => (
                    <span key={w.key}>{w.text}</span>
                  ))}
                </span>
              </span>
              {step && (
                <button
                  type="button"
                  onClick={() => api.openStep(g.step)}
                  className="min-h-10 w-fit cursor-pointer self-start rounded-full bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-contrast)] transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  {t("Upraviť v kroku {n}", { n: String(step.n) })}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * One choice of the trip plan: a blue frame with its number, its title, the pick so far and "Zmeniť".
 * Folds open on a tap of the header; several can be open together. Only a choice gets this look:
 * what is not a choice (`StepInfo`) is plain grey text with no frame. The title is the big line; the
 * pick under it is quiet.
 */
export function PlanStep({
  id,
  n,
  title,
  icon,
  summary,
  warn = false,
  children,
}: {
  id: string;
  n: number;
  title: string;
  /** What the step is about, as a small glyph before the title (icon audit, Peter 29 Nov 2026). */
  icon?: UiIconName;
  /** The current pick, shown on one line. */
  summary: ReactNode;
  /** The pick has a problem (too late a start): the summary carries the warning sign. */
  warn?: boolean;
  children: ReactNode;
}) {
  const api = useContext(StepsContext)!;
  const open = api.isOpen(id);
  const done = api.isDone(id);
  const t = useT();
  // Peter, 2026-11-11: steps glide open and shut. The body stays in the page while it folds
  // (`mounted`), and `expanded` flips a frame after mounting so the opening is animated too.
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  // Reduced motion: opened in the same frame (waiting two frames showed an empty gap, a blink) and faded in instead of
  // rolled out (`data-fade`, app/globals.css), never on the first state (Peter, 17 Nov).
  const [fade, setFade] = useState(false);
  const firstRun = useRef(true);
  // Opening or folding off the screen ("Ďalej", "Späť"): at once, no roll.
  const still = api.isStill(id);
  useEffect(() => {
    const first = firstRun.current;
    firstRun.current = false;
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMounted(true);
      if (reduced() || still) {
        if (!first && !still) setFade(true);
        setExpanded(true);
        return;
      }
      const frame = requestAnimationFrame(() => requestAnimationFrame(() => setExpanded(true)));
      return () => cancelAnimationFrame(frame);
    }
    setExpanded(false);
    const later = setTimeout(() => setMounted(false), reduced() || still ? 0 : FOLD_MS);
    return () => clearTimeout(later);
    // `still` is read as it is when `open` changes; it doesn't start anything by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // A step changing size off the screen keeps the step being scrolled to in place, before the frame is drawn.
  useLayoutEffect(() => api.holdAnchor(), [api, open, expanded, mounted]);
  const bodyId = useId();
  const at = api.steps.findIndex((s) => s.id === id);
  const next = api.steps[at + 1];
  const prev = api.steps[at - 1];
  const sectionRef = useRef<HTMLElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const current = api.paged && api.page === id;
  const float = useFloatingNext(open && expanded && !api.paged, sectionRef, nextRef);
  const goOn = () => (next ? api.go(id, next.id) : api.toResult(id));
  const nextLabel = next ? t("Ďalej: {n}. {title}", { n: next.n, title: next.title }) : t("Hotovo: pozrite si svoj deň");
  const nextButton = (floating: boolean) => (
    <button
      type="button"
      ref={floating ? undefined : nextRef}
      tabIndex={floating ? -1 : undefined}
      onClick={goOn}
      className={`flex min-h-12 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-base font-bold transition-[filter] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
        "bg-[var(--accent)] text-[var(--accent-contrast)] hover:brightness-110"
      } ${floating ? "shadow-[0_8px_24px_rgba(20,35,59,0.28)]" : ""}`}
    >
      {nextLabel}
      <UiIcon name={next ? "chev" : "down"} size={16} />
    </button>
  );
  // The open step stands out and the folded ones are quiet, so moving on reads as a change of step, not more of one
  // long page (Peter's testers, 29 Nov 2026).
  return (
    <section
      ref={sectionRef}
      aria-label={title}
      data-step={id}
      data-step-current={current || undefined}
      data-step-open={open || undefined}
      className={`overflow-hidden rounded-[14px] bg-[var(--card-bg)] transition-[border-color,box-shadow] duration-200 ${
        open ? "border-2 border-[var(--accent)] shadow-[var(--shadow-float)]" : "border-[1.5px] border-[var(--card-edge)]"
      }`}
    >
      <button
        type="button"
        id={`plan-step-${id}`}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => api.toggle(id)}
        className={`flex min-h-[56px] w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)] ${
          open ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--segment-bg)]"
        }`}
      >
        {/* Done (left with "Ďalej"): the number becomes a tick on the accent, with a short pop. */}
        <span
          aria-hidden
          className={`font-data grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full text-[15px] font-extrabold transition-colors duration-200 ${
            done || open ? "bg-[var(--accent)] text-[var(--accent-contrast)]" : "bg-[var(--accent-soft)] text-[var(--accent)]"
          } ${done ? "step-done" : ""}`}
        >
          {done && !open ? <UiIcon name="check" size={16} /> : n}
        </span>
        {done && <span className="sr-only">{t("hotovo")}</span>}
        <span className="flex min-w-0 flex-1 flex-col">
          {/* One line (Peter, 29 Nov 2026: the icon pushed "Zastávky a prestávky" onto two lines on a phone). A phone
              narrower than 390 px has no room for it, so the icon stays away there. */}
          <span className="flex min-w-0 items-center gap-1 text-[17px] leading-tight font-bold min-[390px]:whitespace-nowrap">
            {icon && (
              <span className="hidden shrink-0 text-[var(--accent)] min-[390px]:flex">
                <UiIcon name={icon} size={16} />
              </span>
            )}
            {title}
          </span>
          <span className={`flex min-w-0 items-start gap-1.5 text-[13.5px] leading-snug font-semibold ${warn ? "text-[var(--warn)]" : "text-[var(--muted)]"}`}>
            {warn && <UiIcon name="warn" size={14} className="mt-0.5 shrink-0" />}
            <FadeOnToggle on={open} className="line-clamp-2 min-w-0">{summary}</FadeOnToggle>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5 text-[13.5px] font-bold text-[var(--accent)]">
          <FadeOnToggle on={open}>{open && !api.paged ? t("Hotovo") : t("Zmeniť")}</FadeOnToggle>
          <span className={`transition-transform ${open ? "rotate-180" : ""}`}>
            <UiIcon name="down" size={16} />
          </span>
        </span>
      </button>
      {mounted && (
        // Rolls out like Reveal: the height glides (grid rows 0fr to 1fr), the content fades in a beat after it starts.
        // Off with reduced motion (the `.reveal` rules in app/globals.css).
        <div className="reveal" data-open={expanded} data-fade={fade || undefined} data-still={still || undefined}>
        <div className="reveal-clip">
        <div className="reveal-body">
        <div id={bodyId} className="flex flex-col gap-4 px-3.5 py-4 lg:gap-2.5 lg:px-3 lg:py-3">
          {children}
          {/* On to the next choice: the filled accent button (Peter, 2026-11-11), "Späť" stays quiet. */}
          <div data-step-nav className="flex flex-col items-start gap-0.5 pt-1">
            {nextButton(false)}
            {prev && (
              <button
                type="button"
                onClick={() => api.go(id, prev.id)}
                className="min-h-10 cursor-pointer px-1 text-sm font-semibold text-[var(--muted)] underline underline-offset-2 hover:text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
              >
                {t("Späť na {n}. krok", { n: prev.n })}
              </button>
            )}
          </div>
        </div>
        </div>
        </div>
        </div>
      )}
      {float &&
        createPortal(
          float.mode === "next" ? (
            // The same "Ďalej", held at the bottom of the screen (of the plan's column on a wide screen) while this step is
            // open and its own button is still further down: at the end of a long list it went unseen (testers, 29 Nov 2026).
            <div className="pres pres-bar fixed bottom-[calc(12px+env(safe-area-inset-bottom))] z-30" data-state="open" style={{ left: float.left, width: float.width }} aria-hidden="true">
              {nextButton(true)}
            </div>
          ) : (
            // Scrolled away from the open step (Peter, 29 Nov 2026: easy to overshoot it): one tap brings it back.
            <div className="pres pres-bar pointer-events-none fixed bottom-[calc(12px+env(safe-area-inset-bottom))] z-30 flex justify-center" data-state="open" style={{ left: float.left, width: float.width }}>
              <button
                type="button"
                onClick={() => api.openStep(id)}
                className="pointer-events-auto flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-full border-2 border-[var(--accent)] bg-[var(--card-bg)] py-1.5 pr-4 pl-1.5 text-[15px] font-bold text-[var(--accent)] shadow-[0_8px_24px_rgba(20,35,59,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <span aria-hidden className="font-data grid h-[28px] w-[28px] shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[15px] font-extrabold text-[var(--accent-contrast)]">
                  {n}
                </span>
                <span className="truncate">{t("Späť na krok: {title}", { title })}</span>
                <span aria-hidden className={float.mode === "up" ? "rotate-180" : ""}>
                  <UiIcon name="down" size={16} />
                </span>
              </button>
            </div>
          ),
          document.body
        )}
    </section>
  );
}

/**
 * Where the floating "Ďalej" goes (left and width, the step's own), or null while it should not show: the step is
 * open, some of it is on the screen and its own button is below the bottom edge.
 */
function useFloatingNext(
  active: boolean,
  section: React.RefObject<HTMLElement | null>,
  button: React.RefObject<HTMLButtonElement | null>
): { left: number; width: number; mode: "next" | "up" | "down" } | null {
  const [at, setAt] = useState<{ left: number; width: number; mode: "next" | "up" | "down" } | null>(null);
  useEffect(() => {
    const sec = section.current;
    const btn = button.current;
    if (!active || !sec || !btn) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAt(null);
      return;
    }
    // "Back to the step" below the step only once the visitor has been at it: on arrival the open first step is
    // further down the page, and that is no reason to point at it.
    let seen = false;
    let raf = 0;
    const check = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const s = sec.getBoundingClientRect();
        const b = btn.getBoundingClientRect();
        const bottom = window.innerHeight;
        const onScreen = s.top < bottom - 140 && s.bottom > 120;
        if (onScreen) seen = true;
        // Several steps can be open at once: no way back to this one while another open step is in view.
        const otherInView =
          !onScreen &&
          [...document.querySelectorAll<HTMLElement>("section[data-step-open]")].some((el) => {
            if (el === sec) return false;
            const r = el.getBoundingClientRect();
            return r.top < bottom - 140 && r.bottom > 120;
          });
        // Under the top edge (the step's header and some body showing) and the button below the bottom edge.
        const mode = onScreen ? (b.top > bottom - 8 ? "next" : null) : otherInView ? null : s.bottom <= 120 ? "up" : seen ? "down" : null;
        setAt((prev) => {
          if (!mode) return null;
          const next = { left: Math.round(s.left), width: Math.round(s.width), mode } as const;
          return prev && prev.left === next.left && prev.width === next.width && prev.mode === next.mode ? prev : next;
        });
      });
    };
    check();
    // Scrolls of the window and of the wide screen's column box (capture: any scroller).
    window.addEventListener("scroll", check, { passive: true, capture: true });
    window.addEventListener("resize", check);
    const ro = new ResizeObserver(check);
    ro.observe(sec);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", check, { capture: true });
      window.removeEventListener("resize", check);
      ro.disconnect();
    };
  }, [active, section, button]);
  return at;
}

/**
 * Fades its text in when the step opens or closes and the text is not the same any more (the summary line,
 * the "Hotovo" / "Zmeniť" label): they used to swap in one frame. Not on every change of the text: the summary
 * follows the slider while it is dragged, and that should not flicker. A fade only, so it stays on with reduced motion too.
 */
function FadeOnToggle({ on, className, children }: { on: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<{ on: boolean; text: string | null }>({ on, text: null });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const text = el.textContent;
    if (last.current.text !== null && last.current.on !== on && last.current.text !== text) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    }
    last.current = { on, text };
  });
  return (
    <span ref={ref} className={className}>
      {children}
    </span>
  );
}

/** A fact that is not a choice (a trip with a single route): title and plain text, no frame, no Zmeniť. */
/**
 * A step's card (Peter, 23 Dec 2026): what matters to know in one card, the choices in another, the extras loose
 * under them (a card of their own only when there are many).
 */
export const STEP_CARD = "flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-3";

export function StepInfo({ title, children, extra }: { title: string; children: ReactNode; /** More content under the line (the kids switch of a one-route trip). */ extra?: ReactNode }) {
  return (
    <div data-step-info className="flex flex-col px-1">
      <span className="text-[17px] leading-tight font-bold">{title}</span>
      <span className="text-[13.5px] leading-snug font-semibold text-[var(--muted)]">{children}</span>
      {extra && <div className="pt-2.5">{extra}</div>}
    </div>
  );
}

/**
 * The map of one step, on phones only (the big map beside the page does it on wide screens). It is
 * mounted only while near the screen, so a page with three open steps never holds more than a
 * couple of MapLibre maps; the fixed height keeps the page from jumping meanwhile.
 */
export function StepMap({
  always = false,
  joined = false,
  plain = false,
  ...props
}: Omit<ComponentProps<typeof PhoneTripMap>, "compact" | "joined"> & {
  always?: boolean;
  /** The map is the top of a joined block: no border or rounding of its own. */
  joined?: boolean;
  /** The trip page's own map on phones (Peter, 18 Dec 2026: all routes in colour, something to look at): no pull tab.
      It stands still (Peter, 23 Dec 2026: "we don't want people touching that one"): no drag, zoom, taps or full screen,
      and a finger on it scrolls the page. */
  plain?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // A parked map of the page just left is taken over at once, so no placeholder shows in between.
  const [near, setNear] = useState(() => hasKeptMap(keptMapKey(props.placeKey, props.focus)));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // On wide screens the day map is a picture only: the big map beside the plan is the one to use, this one just shows
  // your day and the dial's walker (Peter, 17 Nov). `inert`: no clicks, drags, zoom or focus; the wheel scrolls the page.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!always) return;
    const mq = window.matchMedia(WIDE_QUERY);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [always]);
  return (
    // `always`: the day map under Priebeh dňa is shown on wide screens too (static there, above), a little taller.
    <div data-step-map={always || plain ? undefined : ""} className={always ? "contents" : "shrink-0 lg:hidden"}>
      <div
        ref={ref}
        inert={(always && wide) || plain}
        onPointerDownCapture={always || plain ? undefined : growMap}
        className={always ? "day-map-static h-[200px] shrink-0" : plain ? "pointer-events-none h-[62vw] max-h-[360px] shrink-0 select-none" : "step-map-box h-[170px] shrink-0"}
      >
        {near ? <PhoneTripMap {...props} compact joined={joined} allColours={plain} still={plain} /> : <div className={`h-full bg-[var(--segment-bg)] ${joined ? "" : "rounded-xl border border-[var(--border)]"}`} />}
      </div>
      {!always && !plain && <PullTab />}
    </div>
  );
}

/** True once the page has loaded in the browser (set by the first useMounted). */
let hydrated = false;

/**
 * False on the server and in the first frame, true once the page runs in the browser. A plan mounted later (a route
 * pick opens the next route's page) is true at once, so its first frame already has the step layout: it drew the trip's
 * own page for a frame, and the big map shrank to a card and back.
 */
function useMounted(): boolean {
  const [on, setOn] = useState(() => hydrated);
  useEffect(() => {
    hydrated = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOn(true);
  }, []);
  return on;
}

/** Short names and icons of the phone step bar (design 7A, Peter 16 Dec 2026). */
const BAR: Record<string, { short: string; icon: UiIconName }> = {
  route: { short: "Trasa", icon: "boot" },
  access: { short: "Cesta", icon: "car" },
  places: { short: "Zastávky", icon: "cup" },
  when: { short: "Kedy", icon: "cal" },
  result: { short: "Váš deň", icon: "bookmark" },
};

/**
 * The phone pages' frame: the header with the step bar on top, Späť and Ďalej at the bottom (design picks 16 Dec 2026:
 * 7A bar, 2C bottom, 3A the trip's page first). Fixed to the screen; app/globals.css keeps the page clear of both.
 */
function PagedChrome({ api, name, done, onPage }: { api: StepsApi; name?: string; done: Record<string, boolean>; onPage: (to: string) => void }) {
  const t = useT();
  // A plan opened from Moje výlety: the round back button goes back there, not to the trip's intro page (Peter 1 Jan 2027).
  const came = useCameFrom();
  const myTrips = came && /^(\/en)?\/ulozene$/.test(came.path) ? came : null;
  const router = useRouter();
  const isInfo = api.page === "info";
  const head = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty("--plan-head-h", `${head.current?.offsetHeight ?? 0}px`);
      root.style.setProperty("--plan-foot-h", `${foot.current?.offsetHeight ?? 0}px`);
    };
    // At once as well: a new route page drew one frame with the fallback heights, and the map shifted (19 Dec 2026).
    measure();
    const ro = new ResizeObserver(measure);
    if (head.current) ro.observe(head.current);
    if (foot.current) ro.observe(foot.current);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--plan-head-h");
      root.style.removeProperty("--plan-foot-h");
    };
  }, [isInfo]);
  // Peter 17 Dec 2026: the map has two places only, its resting height and grown. While it is grown, a swipe up or
  // a scroll anywhere off the map first puts it back, and only then does the step scroll.
  useEffect(() => {
    if (isInfo) return;
    const root = document.documentElement;
    let y0: number | null = null;
    const open = () => "mapOpen" in root.dataset && !("mapDrag" in root.dataset);
    const onMap = (t: EventTarget | null) => t instanceof Element && !!t.closest("[data-step-map] .step-map-box");
    const close = () => setMapH(mapBase());
    const start = (e: TouchEvent) => {
      y0 = open() && !onMap(e.target) ? e.touches[0].clientY : null;
    };
    const move = (e: TouchEvent) => {
      if (y0 === null || !open()) return;
      e.preventDefault();
      if (y0 - e.touches[0].clientY > 12) {
        y0 = null;
        close();
      }
    };
    const wheel = (e: WheelEvent) => {
      if (!open() || onMap(e.target)) return;
      e.preventDefault();
      if (e.deltaY > 0) close();
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("wheel", wheel, { passive: false });
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("wheel", wheel);
    };
  }, [isInfo]);
  // "Váš deň" (Peter 17 Dec 2026): Save and Share sit in the bottom bar next to Späť, where nobody misses them. They are
  // the plan's own buttons (SaveTripButton's row, hidden on this page), pressed from here, with their words and state.
  const isResult = api.page === "result";
  const [ends, setEnds] = useState<{ save: { label: string; off: boolean } | null; share: { label: string; off: boolean } | null }>({ save: null, share: null });
  useEffect(() => {
    if (!isResult) return;
    const read = () => {
      const row = document.querySelector<HTMLElement>("#vas-den [data-save-row]");
      const pick = (el: Element | undefined) => (el instanceof HTMLButtonElement ? { label: el.textContent?.trim() ?? "", off: el.disabled } : null);
      const next = { save: pick(row?.children[0]), share: pick(row?.children[1]) };
      setEnds((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    read();
    const day = document.getElementById("vas-den");
    const mo = new MutationObserver(read);
    if (day) mo.observe(day, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    return () => mo.disconnect();
  }, [isResult]);
  const press = (i: 0 | 1) => (document.querySelector("#vas-den [data-save-row]")?.children[i] as HTMLButtonElement | undefined)?.click();
  // A pin tapped on the step's map (a car park, a restaurant): its row comes up under the map, the map put back to its
  // resting height first if it was grown (Peter, 18 Dec 2026).
  useEffect(() => {
    if (isInfo) return;
    const onPin = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const row = document.querySelector<HTMLElement>(`[data-step-current] [data-pin-row="${CSS.escape(id)}"], #vas-den [data-pin-row="${CSS.escape(id)}"]`);
      if (!row) return;
      const root = document.documentElement;
      const grown = "mapOpen" in root.dataset;
      if (grown) setMapH(mapBase());
      window.setTimeout(
        () => {
          const css = getComputedStyle(root);
          const px = (v: string) => parseFloat(css.getPropertyValue(v)) || 0;
          const tab = (document.querySelector("[data-step-current] [data-pull-tab]") as HTMLElement | null)?.offsetHeight ?? 24;
          // Computers have no step map over the step: the big map is beside it.
          const wide = window.matchMedia(WIDE_QUERY).matches;
          const under = wide ? px("--plan-head-h") + 12 : px("--plan-head-h") + (px("--plan-map-h") || mapBase()) + tab + 12;
          const y = row.getBoundingClientRect().top + window.scrollY - under;
          markAutoScroll(700);
          window.scrollTo({ top: Math.max(0, y), behavior: reduced() ? "instant" : "smooth" });
        },
        grown ? 340 : 0
      );
    };
    window.addEventListener(PIN_OPEN, onPin);
    return () => window.removeEventListener(PIN_OPEN, onPin);
  }, [isInfo]);
  // A sign that the step goes on below the bottom bar (Peter, 18 Dec 2026: people missed the car parks and stops further
  // down). Peter's pick C: a small pill that says how many more places wait below; a tap scrolls down a bit. Gone at
  // the end of the page and on "Váš deň". `more` is false, or the number of rows still below (0 = only "Viac nižšie").
  const [more, setMore] = useState<false | number>(false);
  useEffect(() => {
    if (isInfo) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMore(false);
      return;
    }
    const root = document.documentElement;
    let frame = 0;
    const check = () => {
      frame = 0;
      if ("mapOpen" in root.dataset || root.scrollHeight - window.innerHeight - window.scrollY <= 40) {
        setMore(false);
        return;
      }
      // "Váš deň" (Peter, 23 Dec 2026): only "Viac nižšie" while the day goes on below (the map, the dial, what to know).
      if (isResult) {
        setMore(0);
        return;
      }
      const bottomEdge = window.innerHeight - (foot.current?.offsetHeight ?? 0);
      const rows = document.querySelectorAll("[data-step-current] [data-pin-row]");
      let below = 0;
      rows.forEach((r) => {
        const box = r.getBoundingClientRect();
        if (box.height > 0 && box.top > bottomEdge - 8) below++;
      });
      setMore(below);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    const ro = new ResizeObserver(later);
    ro.observe(document.body);
    const mo = new MutationObserver(later);
    mo.observe(root, { attributes: true, attributeFilter: ["data-map-open"] });
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
    };
  }, [isInfo, isResult, api.page]);
  // A tap turns one screen: the first option that isn't fully in view moves up to just under the step map, so nothing is
  // skipped and a long list (car parks) takes a few taps, not ten (Peter, 18 Dec 2026). Never more than the visible part.
  const scrollToNext = () => {
    const bottomEdge = window.innerHeight - (foot.current?.offsetHeight ?? 0);
    const map = document.querySelector("[data-step-current] [data-step-map]")?.getBoundingClientRect();
    const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--plan-head-h")) || 0;
    const topEdge = Math.max(head, map && map.height > 0 ? map.bottom : 0) + 8;
    const room = Math.max(120, bottomEdge - topEdge - 48);
    let by = room;
    for (const r of document.querySelectorAll("[data-step-current] [data-pin-row]")) {
      const box = r.getBoundingClientRect();
      if (box.height > 0 && box.bottom > bottomEdge - 48) {
        by = Math.min(room, Math.round(box.top - topEdge));
        break;
      }
    }
    window.scrollBy({ top: Math.max(48, by), behavior: reduced() ? "instant" : "smooth" });
  };
  const ids = [...api.steps.map((s) => s.id), "result"];
  const at = ids.indexOf(api.page);
  const info = api.page === "info";
  const back = () => (at <= 0 ? onPage("info") : onPage(ids[at - 1]));
  const step = api.steps[at];
  const next = api.steps[at + 1];
  const forward = () => (step ? (next ? api.go(step.id, next.id) : api.toResult(step.id)) : undefined);
  const frac = ids.length > 1 ? Math.max(0, at) / (ids.length - 1) : 0;
  const bottom = (
    <div ref={foot} className={`fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--background)] px-4 pt-2.5 pb-[max(12px,calc(env(safe-area-inset-bottom)-10px))] lg:right-auto lg:w-[var(--plan-col-w)] ${info ? "lg:hidden" : ""}`}>
      <div className={`pointer-events-none absolute inset-x-0 bottom-full flex h-14 items-end justify-center bg-gradient-to-t from-[var(--background)] to-transparent pb-2 transition-opacity duration-300 ${more !== false ? "opacity-100" : "opacity-0"}`}>
        <button
          type="button"
          tabIndex={more !== false ? 0 : -1}
          aria-hidden={more === false}
          onClick={scrollToNext}
          className={`flex h-8 cursor-pointer items-center gap-1 rounded-full bg-[var(--accent)] pr-2.5 pl-3.5 text-[13px] font-bold text-[var(--accent-contrast)] shadow-[0_3px_10px_rgba(0,0,0,.45)] ${more !== false ? "pointer-events-auto" : ""}`}
        >
          {moreLabel(more || 0, t)}
          <span className="scroll-hint rotate-90">
            <UiIcon name="chev" size={14} />
          </span>
        </button>
      </div>
      {info ? (
        <button
          type="button"
          onClick={() => onPage(api.steps[0].id)}
          className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-base font-extrabold text-[var(--accent-contrast)]"
        >
          {t("Naplánovať výlet")}
          <UiIcon name="chev" size={16} />
        </button>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={back} className={`min-h-[52px] ${isResult ? "w-[76px]" : "w-[104px]"} shrink-0 cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--card-bg)] text-[15px] font-bold`}>
            ‹ {t("Späť")}
          </button>
          {step ? (
            <button
              type="button"
              onClick={forward}
              className="flex min-h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-base font-extrabold text-[var(--accent-contrast)]"
            >
              <span className="truncate">{next ? t("Ďalej: {n}. {title}", { n: next.n, title: next.title }) : t("Hotovo: pozrite si svoj deň")}</span>
              <UiIcon name="chev" size={16} />
            </button>
          ) : ends.save || ends.share ? (
            <>
              {ends.save && (
                <button
                  type="button"
                  onClick={() => press(0)}
                  disabled={ends.save.off}
                  className={`flex min-h-[52px] min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-base font-extrabold disabled:cursor-default disabled:opacity-60 ${ends.save.label === t("Začať výlet") ? "bg-[var(--go)] text-[var(--go-contrast)]" : "bg-[var(--accent)] text-[var(--accent-contrast)]"}`}
                >
                  {ends.save.label === t("Začať výlet") && <UiIcon name="play" size={16} />}
                  <span className="truncate">{ends.save.label}</span>
                </button>
              )}
              {ends.share && (
                <button
                  type="button"
                  onClick={() => press(1)}
                  disabled={ends.share.off}
                  className="flex min-h-[52px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 text-[15px] font-bold disabled:cursor-default disabled:opacity-60"
                >
                  <UiIcon name="share" size={17} />
                  {ends.share.label}
                </button>
              )}
            </>
          ) : (
            <p className="flex min-w-0 flex-1 items-center justify-center gap-1.5 text-center text-[15px] font-bold text-[var(--accent)]">
              <UiIcon name="check" size={17} />
              {t("Výlet je uložený")}
            </p>
          )}
        </div>
      )}
    </div>
  );
  if (info) return createPortal(bottom, document.body);
  return createPortal(
    <>
      <div ref={head} className="fixed inset-x-0 top-0 z-40 border-b border-[var(--border)] bg-[var(--background)] pt-[env(safe-area-inset-top)] lg:right-auto lg:w-[var(--plan-col-w)]">
        {/* The trip page's h1 is hidden on a step page: screen readers still get one heading to start from (night test 23 Dec 2026). */}
        <h1 className="sr-only">{name}</h1>
        <div className="flex items-center gap-2.5 px-3 pt-2 pb-1">
          {/* Back to the trip's own page (Peter, 23 Dec 2026): from there "Všetky výlety" leads on to all trips. One round
              button and the trip's name beside it; the pill, the name and "O výlete ›" under it looked off together. */}
          <button
            type="button"
            onClick={(e) => {
              if (!myTrips) return onPage("info");
              backClick(e, myTrips);
              if (!e.defaultPrevented) router.push(myTrips.href);
            }}
            aria-label={myTrips ? t("Moje výlety") : t("O výlete")}
            title={myTrips ? t("Moje výlety") : t("O výlete")}
            // The same pill as the intro page's "← Všetky výlety" (TripBackLink; Peter 2 Jan 2027: the style was off).
            // A 44 px tap area around the smaller pill (check R21).
            className="group inline-flex min-h-11 shrink-0 cursor-pointer items-center focus-visible:outline-none"
          >
            <span className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--card-bg)]/90 px-3 py-1.5 text-sm font-semibold whitespace-nowrap group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[var(--accent)]">
              <UiIcon name="back" size={15} className="shrink-0" />
              <span aria-hidden>{myTrips ? t("Moje výlety") : t("O výlete")}</span>
            </span>
          </button>
          <div aria-hidden className="flex min-h-11 min-w-0 flex-col justify-center">
            <span className="truncate text-[17px] leading-tight font-extrabold">{name}</span>
            <span className="text-[12.5px] leading-tight font-semibold text-[var(--muted)]">{t("Plán výletu")}</span>
          </div>
        </div>
        <nav aria-label={t("Kroky plánu")} className="relative px-3 pt-1.5 pb-2">
          <span aria-hidden className="absolute top-[22px] h-0.5 bg-[var(--border)]" style={{ left: `calc(12px + 50% / ${ids.length} - 12px)`, right: `calc(12px + 50% / ${ids.length} - 12px)` }} />
          <span
            aria-hidden
            className="absolute top-[22px] h-0.5 bg-[var(--accent)] transition-[width] duration-300"
            style={{ left: `calc(12px + 50% / ${ids.length} - 12px)`, width: `calc((100% - 24px) * ${(ids.length - 1) / ids.length} * ${frac})` }}
          />
          <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${ids.length}, minmax(0, 1fr))` }}>
            {ids.map((id, i) => {
              const cur = i === at;
              const ok = !cur && (!!done[id] || i < at);
              const bar = BAR[id] ?? { short: api.steps[i]?.title ?? "", icon: "dot" as UiIconName };
              const title = id === "result" ? t("Váš deň") : api.steps[i]?.title;
              // The name starts with the word on screen ("Cesta: Ako pôjdete"), so voice control finds the step by what
              // it shows (WCAG 2.5.3; axe night test 22 Dec 2026), and a screen reader still hears the full step title.
              const short = t(bar.short);
              const label = !title || title === short ? short : `${short}: ${title}`;
              return (
                <li key={id} className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => onPage(id)}
                    aria-current={cur ? "step" : undefined}
                    aria-label={label}
                    className="flex min-h-[50px] cursor-pointer flex-col items-center gap-1"
                  >
                    <span
                      className={`grid h-8 place-items-center rounded-full transition-[width,background-color] duration-200 ${cur ? "w-12 bg-[var(--accent)] text-[var(--accent-contrast)]" : ok ? "w-8 bg-[var(--accent-soft)] text-[var(--accent)]" : "w-8 bg-[var(--card-bg)] text-[var(--muted)]"}`}
                    >
                      <UiIcon name={ok ? "check" : bar.icon} size={ok ? 14 : 17} />
                    </span>
                    <span className={`text-[11.5px] whitespace-nowrap ${cur ? "font-extrabold text-[var(--foreground)]" : "font-semibold text-[var(--muted)]"}`}>{short}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
      {bottom}
    </>,
    document.body
  );
}

/** How far down the phone step's map may grow: the screen less the header, the bottom bar and the tab. */
const mapMax = () => {
  const css = getComputedStyle(document.documentElement);
  const px = (v: string) => parseFloat(css.getPropertyValue(v)) || 0;
  // The screen as it is seen (an iPhone's toolbar can cover part of innerHeight), less the bar on top, the bar below and
  // the pull tab with its title, so the tab never slips under the bottom bar (Peter, 18 Dec 2026).
  const seen = window.visualViewport?.height ?? window.innerHeight;
  const tab = (document.querySelector("[data-step-current] [data-pull-tab]") as HTMLElement | null)?.offsetHeight ?? 0;
  return Math.max(mapBase(), seen - px("--plan-head-h") - px("--plan-foot-h") - Math.max(tab, 56) - 40);
};
// The resting height, as in globals.css: 60 % of the width, at most 36 % of the screen's height (short, wide screens).
const mapBase = () => Math.round(Math.min(window.innerWidth * 0.6, Math.max(120, (window.visualViewport?.height ?? window.innerHeight) * 0.36)));
let animOff: ReturnType<typeof setTimeout> | undefined;
const setMapH = (h: number, drag = false) => {
  const root = document.documentElement;
  // Only a grow or shrink of the map glides (globals.css data-map-anim); a new route page, whose step turns current a
  // moment after it mounts, takes its height at once (it shrank and grew back on every route switch, Peter 19 Dec 2026).
  root.dataset.mapAnim = "";
  clearTimeout(animOff);
  animOff = setTimeout(() => delete root.dataset.mapAnim, 400);
  root.style.setProperty("--plan-map-h", `${Math.round(h)}px`);
  if (drag) root.dataset.mapDrag = "";
  else delete root.dataset.mapDrag;
  if (h > mapBase() + 4) root.dataset.mapOpen = "";
  else delete root.dataset.mapOpen;
};
/** Touching a phone step's map grows it (Peter, 16 Dec 2026); the tab under it pulls the step back up. */
function growMap(e: ReactPointerEvent<HTMLDivElement>) {
  const root = document.documentElement;
  if (!root.dataset.planPage || root.dataset.planPage === "info" || "mapOpen" in root.dataset) return;
  const h = mapMax();
  // The touch that grows the map goes on moving it (Peter, 29 Dec 2026): the map takes its grown size now, before
  // MapLibre sees the touch, and keeps what is under the finger in place while the box opens round it (TrailMap).
  e.currentTarget.dispatchEvent(new CustomEvent(MAP_GROW, { detail: h, bubbles: true }));
  setMapH(h);
}

/**
 * The tab under a phone step's map: drag it with a finger and the map follows; let go past a quarter of the way and
 * it snaps open or shut (Peter, 16 Dec 2026, design FocusPull). A tap flips it. Shown on the phone pages only.
 */
function PullTab() {
  const t = useT();
  const api = useContext(StepsContext);
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null);
  const cur = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--plan-map-h")) || mapBase();
  const title = api?.steps.find((s) => s.id === api.page)?.title;
  return (
    <button
      type="button"
      data-pull-tab
      aria-label={t("Zväčšiť alebo zmenšiť mapu")}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, from: cur(), moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (Math.abs(dy) > 5) d.moved = true;
        if (d.moved) setMapH(Math.max(mapBase(), Math.min(mapMax(), d.from + dy)), true);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const lo = mapBase();
        const hi = mapMax();
        const span = hi - lo;
        const now = cur();
        const wasOpen = d.from > lo + span / 2;
        const open = !d.moved ? !wasOpen : wasOpen ? now > hi - span * 0.25 : now > lo + span * 0.25;
        setMapH(open ? hi : lo);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setMapH(mapBase());
      }}
      className="pull-tab hidden w-full cursor-grab touch-none flex-col items-stretch gap-1.5 bg-[var(--background)] px-1 pt-2 pb-1 select-none"
    >
      <span aria-hidden className="h-[5px] w-11 self-center rounded-full bg-[var(--muted)] opacity-60" />
      <span className="pull-tab-title items-baseline justify-between gap-2.5">
        <b className="text-[19px] font-extrabold">{title}</b>
        <span className="text-[13px] font-bold whitespace-nowrap text-[var(--accent)]">{t("Potiahnite hore")} ⌃</span>
      </span>
    </button>
  );
}

/** The scroll pill's words: how many more places wait below the bottom bar, or just "more below". */
export function moreLabel(n: number, t: (sk: string, vars?: Record<string, string | number>) => string): string {
  if (n <= 0) return t("Viac nižšie");
  const c = pluralClass(n);
  return c === "one" ? t("Ešte 1 možnosť nižšie") : c === "few" ? t("Ešte {n} možnosti nižšie", { n }) : t("Ešte {n} možností nižšie", { n });
}
