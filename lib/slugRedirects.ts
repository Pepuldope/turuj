import table from "@/data/slug-redirects.json";

/**
 * Old trip addresses that still lead somewhere (data/slug-redirects.json, written by the pipeline,
 * pipeline/redirects.py): a slug that was renamed, or a route that is no longer one. Chains are
 * followed; the caller checks that the answer is a live trip before redirecting, so a redirect
 * never leads to a 404.
 */
export function redirectTarget(slug: string, redirects: Record<string, string> = table.redirects): string | null {
  const seen = new Set([slug]);
  let t = redirects[slug];
  while (t && redirects[t] && !seen.has(t)) {
    seen.add(t);
    t = redirects[t];
  }
  return t && t !== slug ? t : null;
}

const NEAR = new Set<string>((table as { near?: string[] }).near ?? []);

/**
 * True when the old address leads only to the nearest place, a guess (the place itself is gone):
 * that redirect is temporary (307), so search engines don't hand its standing to another place for
 * good (outside review A9, 6 Dec 2026). Renames and retired routes stay permanent (308).
 */
export function isNearGuess(slug: string, near: Set<string> = NEAR): boolean {
  return near.has(slug);
}
