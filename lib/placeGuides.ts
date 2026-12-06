import type { PlaceGuide } from "@/content/miesta/types";

// The content check for hand-written place guides (C41 D1; content plan §4.1 rules 5 and 6), run by lib/placeGuides.test.ts.

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Words that state a status or a promise; allowed only next to a date and a link in the same paragraph. */
const RISKY = /otvoren|zatvoren|uzavret|pitn[áa]|bezpečn/i;
const DATED = /\d{1,2}\.\s?\d{1,2}\.\s?\d{4}|\d{4}-\d{2}-\d{2}/;
const LINKED = /\]\((https?:\/\/|\/)/;

/** The problems in one guide; empty when it passes. */
export function guideProblems(g: PlaceGuide): string[] {
  const out: string[] = [];
  if (!ISO.test(g.verifiedOn)) out.push("verifiedOn is not an ISO date");
  if (!ISO.test(g.recheckBy)) out.push("recheckBy is not an ISO date");
  if (g.recheckBy <= g.verifiedOn) out.push("recheckBy must come after verifiedOn");
  if (!g.by.trim()) out.push("no initials in `by`");
  if (g.sources.length === 0) out.push("no sources");
  if (g.tip && (!g.tip.by.trim() || !ISO.test(g.tip.date))) out.push("the tip needs initials and an ISO date");
  const paras = [...(g.route ?? []), ...(g.parking ?? []), ...(g.when ?? []), ...(g.tip ? [g.tip.text] : []), ...(g.faq ?? []).flatMap((f) => [f.q, f.a])];
  for (const p of paras) if (RISKY.test(p) && !(DATED.test(p) && LINKED.test(p))) out.push(`status word without a date and a link: "${p.slice(0, 60)}…"`);
  return out;
}
