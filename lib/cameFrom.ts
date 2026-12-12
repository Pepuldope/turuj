// The pages a visitor went through in this tab, so every page's back link can name the page they
// came from and take them back to it (Peter, 25 Nov 2026, C219: after "Ďalšie výlety okolo X" or any
// other link off a trip page there was no way back to the trip being planned; the installed app has
// no back button of its own). Kept in sessionStorage by components/CameFrom.tsx; this file is the
// logic only.

export interface Visit {
  /** The page's pathname, language prefix included, no query string. */
  path: string;
  /** Pathname with its query string: where the back link points. */
  href: string;
  /** What the back link says: the trip's name, "Okolo Popradu", "Všetky výlety". */
  label: string;
  /** How many entries the browser's history held when the visitor first arrived here (not known in older trails). */
  len?: number;
  /** The visitor came back to this page (the browser's back, or our back link) instead of opening it anew. */
  back?: boolean;
}

/** An address on this site: one slash at the start, never "//other.site". */
const OWN = /^\/(?!\/)/;

/** Enough for a long browse; older pages fall off the bottom. */
const MAX = 30;

/** The same page in Slovak and in English is one page here. */
function bare(path: string): string {
  return path.replace(/^\/en(?=\/|$)/, "") || "/";
}

/**
 * The trail after arriving at `here`. `back` says the visitor got here by going back or forward in
 * the browser's history (or by our own back link): then the trail is cut back to that page instead of
 * growing, so A → B → back to A leaves A with the back link it had before. `swap` says the visitor picked another
 * route of the trip they are planning: that page replaces the last one instead of piling up behind it.
 */
export function arrive(trail: readonly Visit[], here: Visit, back: boolean, swap = false): Visit[] {
  const top = trail[trail.length - 1];
  // A reload, a changed query string or the language switch: still the same page, and still the first arrival's history length.
  // `swap`: another route of the same trip took this page's place in the history (Peter, 1 Dec 2026): one page, not two.
  if (top && (swap || bare(top.path) === bare(here.path))) {
    const rest = trail.slice(0, -1);
    // Swapped back to the page under it (route A, B, then A again): that one page, never a back link to itself.
    if (swap && rest.length && bare(rest[rest.length - 1].path) === bare(here.path)) rest.pop();
    const same = top.len === undefined ? here : { ...here, len: top.len };
    return [...rest, top.back && !swap ? { ...same, back: true } : same];
  }
  if (back) {
    for (let i = trail.length - 2; i >= 0; i--) {
      if (trail[i].path === here.path) return [...trail.slice(0, i), { ...here, back: true }];
    }
  }
  return [...trail, here].slice(-MAX);
}

/**
 * The page the back link leads to; null when this page is not the trail's last one or it is the first.
 * Normally the page the visitor came from. On a page they came BACK to, it skips the trips opened from one another
 * and goes to the last list (home, a region, a town, Moje výlety) under it, so a long chain of trips is never
 * walked back one by one (Peter, 11 Dec 2026: "I'm pressing the button top left and not getting back to all trips").
 * Trip → trip → trip: the first back is to the trip just before, the second one is to the list.
 */
export function cameFrom(trail: readonly Visit[], path: string): Visit | null {
  const top = trail[trail.length - 1];
  if (!top || top.path !== path) return null;
  const prev = trail[trail.length - 2] ?? null;
  if (!top.back || !prev) return prev;
  for (let i = trail.length - 2; i >= 0; i--) {
    if (!tripSlug(trail[i].path)) return trail[i];
  }
  return prev;
}

/**
 * May the back link take one step back in the browser's history? Only while the history is as long as it was when
 * the visitor arrived at the trail's last page. Longer means this page added entries of its own since (the trail
 * screen of Moje výlety, a sign-in that went to Google and back): one step back would then stay on this page or
 * land somewhere else, and the link would seem dead (Peter, 26 Nov 2026: "the back to X trip button ... stopped working").
 */
export function oneStepBackIsSafe(trail: readonly Visit[], historyLength: number): boolean {
  const top = trail[trail.length - 1];
  return top?.len !== undefined && top.len === historyLength;
}

/** The trip's slug when `path` is a trip page (/trasa/<slug>, Slovak or English), else null. */
export function tripSlug(path: string): string | null {
  return /^\/trasa\/([^/]+)$/.exec(bare(path))?.[1] ?? null;
}

/** The trips on the trail (their slugs): the trip pages a back link can still lead to. */
export function tripsOn(trail: readonly Visit[]): string[] {
  return trail.flatMap((v) => {
    const slug = tripSlug(v.path);
    return slug ? [slug] : [];
  });
}

/** What is stored, read back safely: anything odd is an empty trail. */
export function readTrail(raw: string | null): Visit[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (v): v is Visit => !!v && typeof v.path === "string" && OWN.test(v.path) && typeof v.href === "string" && OWN.test(v.href) && typeof v.label === "string" && v.label !== ""
    );
  } catch {
    return [];
  }
}
