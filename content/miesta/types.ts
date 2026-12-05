/**
 * A hand-written place guide ("Sprievodca") shown on the place's trip page (C41 D1, Peter 6 Nov 2026; plan:
 * getting-found/content-plan-2026-11.md §3.2 and §4.1). One file per place, `content/miesta/{place slug}.ts`, listed
 * in `content/miesta/index.ts`. Texts use the small Markdown of lib/legalText.tsx (**bold**, [text](href)).
 *
 * Rules the content check (content/miesta/guides.test.ts) holds every guide to:
 * - written by a person, signed with initials and the day it was checked (`by`, `verifiedOn`);
 * - closures, opening hours, fees and drinking water only with a date and a link in the same paragraph;
 * - at least one source; never "otvorené" as today's status (closures stay with the page's own closure box).
 */
export interface PlaceGuide {
  /** The place's slug: the main trip page (`variant_of`, else the trip's own slug). Route variants show the same guide. */
  place: string;
  /** Day the facts in the text were last checked by a person, ISO "2026-11-12". Never moved without a real check. */
  verifiedOn: string;
  /** Initials of who checked it ("P.N.", "R.N."). */
  by: string;
  /**
   * A draft nobody has checked yet (drafted from Túruj data and official pages, 5 Dec 2026): the card says so in place of
   * "Overené". Drafts stay on a branch preview and are never merged to main while this is true.
   */
  draft?: boolean;
  /** Next re-check (before 1 Nov, 1 Mar and 1 Jun, or when closure rules change), ISO. */
  recheckBy: string;
  /** "Ktorá cesta … sa oplatí?": which start or route, for whom (60–100 words). */
  route?: string[];
  /** "Parkovanie a doprava": what is really there; a fee with its source and date. */
  parking?: string[];
  /** "Kedy ísť a čo v zime?" (40–80 words). */
  when?: string[];
  /** "Tip od nás": first-hand, signed and dated (30–60 words). */
  tip?: { text: string; by: string; date: string };
  /** "Časté otázky": 2–5 questions with plain answers. */
  faq?: { q: string; a: string }[];
  /** "Zdroje a overenie": official links. */
  sources: { label: string; url: string }[];
}
