import type { Lang } from "@/lib/lang";

/**
 * EXPERIMENT (preview only, Peter 12 Dec 2026): on the Slovak site a trip card opens the car-park-first flow
 * (app/vyber) instead of the trip page. English keeps the trip page (the experiment has no English twin yet).
 */
export function tripEntryHref(slug: string, lang: Lang): string {
  return lang === "sk" ? `/vyber?t=${encodeURIComponent(slug)}` : `/trasa/${slug}`;
}
