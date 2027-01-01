"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Reveal } from "@/components/Reveal";
import { closedOn, dayMonthOf, pluralClass, todayIsoDate } from "@/lib/closedToday";
import type { ClosedRange } from "@/lib/closedToday";
import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { Nums } from "@/components/Nums";
import { ShowMore } from "@/components/ShowMore";
import { UiIcon } from "@/components/UiIcon";

/** One neighbouring trip, all text ready (the server wrote it in the page's language). */
export interface NearbyItem {
  slug: string;
  href: string;
  /** "nofollow" on a link to a page search engines aren't offered (an English copy not built ahead). */
  rel?: string;
  name: string;
  meta: string;
  /** The yearly closure chip text ("zatvorené 1. 11.–31. 5."), when a rule covers the trip. */
  chip: string | null;
  /** The yearly rule as "MM-DD" (for "do 31. 5."); null for a one-off closure. */
  from: string | null;
  to: string | null;
  /** Every closure of the trip (lib/closedToday.ts closedOn): yearly as "MM-DD", one-off as "YYYY-MM-DD". */
  ranges?: ClosedRange[] | null;
}

/** How many not-closed neighbours show before "Zobraziť ďalšie …" (Peter, 17 Nov, C183: was 7). */
const SHOWN = 4;

const CARD = "rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)]";

const noop = () => () => {};
/** Today's "YYYY-MM-DD" in the browser; null on the server and while hydrating, so the built HTML never depends on the date. */
const useToday = () => useSyncExternalStore(noop, () => todayIsoDate(), () => null);

function Card({ item, hidden, animate }: { item: NearbyItem; hidden?: boolean; animate?: boolean }) {
  return (
    // Folded cards stay in the page (inert) and roll out with "Zobraziť ďalšie" (Peter, 17 Nov). The gap above a card is
    // inside the reveal, so a folded card leaves no space behind.
    <Reveal as="li" open={!hidden} keepMounted animate={animate}>
    <div className={`${CARD} mt-2.5 hover:border-[var(--accent)]`}>
      <Link href={item.href} rel={item.rel} className="flex min-h-14 items-center gap-3 rounded-[var(--radius-card)] px-4 py-3">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base font-semibold leading-snug text-[var(--foreground)]">{item.name}</span>
          <span className="text-sm leading-snug text-[var(--muted)]">
            <Nums text={item.meta} />
          </span>
          {item.chip && (
            <span className="mt-1 inline-flex w-fit items-center gap-1 rounded-full bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--danger)]">
              <UiIcon name="warn" size={12} />
              {item.chip}
            </span>
          )}
        </span>
        <span className="text-[var(--muted)]">
          <UiIcon name="chev" size={16} />
        </span>
      </Link>
    </div>
    </Reveal>
  );
}

function closedHeading(lang: Lang, n: number): string {
  const c = pluralClass(n);
  if (c === "one") return tr(lang, "{n} ďalší výlet v okolí je momentálne uzavretý", { n });
  if (c === "few") return tr(lang, "{n} ďalšie výlety v okolí sú momentálne uzavreté", { n });
  return tr(lang, "{n} ďalších výletov v okolí je momentálne uzavretých", { n });
}

/**
 * The neighbour cards. In the built HTML (and without JavaScript) every one is a plain link in distance
 * order. In the browser, trips whose yearly closure is in force today move into one collapsed card at
 * the end and only the first SHOWN of the rest stay visible, the others behind "Zobraziť ďalšie …":
 * the links remain in the page either way.
 */
export function NearbyList({ lang, items }: { lang: Lang; items: NearbyItem[] }) {
  const today = useToday();
  const [all, setAllState] = useState(false);
  // No motion until the visitor has pressed the button: the first fold after hydration is not an event.
  const [toggled, setToggled] = useState(false);
  const setAll = (next: (v: boolean) => boolean) => {
    setToggled(true);
    setAllState(next);
  };
  const closedNow = (i: NearbyItem) => today !== null && closedOn(i.ranges ?? (i.from !== null && i.to !== null ? [{ from: i.from, to: i.to }] : null), today);
  const open = items.filter((i) => !closedNow(i));
  const closed = items.filter(closedNow);
  const ends = new Set(closed.map((i) => i.to));
  const end = ends.size === 1 ? [...ends][0] : null;
  return (
    <>
      <ul className="-mt-2.5 flex flex-col">
        {open.map((item, i) => (
          <Card key={item.slug} item={item} hidden={today !== null && !all && i >= SHOWN} animate={toggled} />
        ))}
      </ul>
      {today !== null && <ShowMore variant="text" kind="trips" hidden={open.length - SHOWN} open={all} onToggle={() => setAll((v) => !v)} />}
      {closed.length > 0 && (
        <details className={`group details-roll ${CARD}`}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-[var(--radius-card)] px-4 py-3 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1 text-base leading-snug font-semibold text-[var(--foreground)]">
              <Nums text={closedHeading(lang, closed.length) + (end ? ` ${tr(lang, "(do {when})", { when: dayMonthOf(end, lang) })}` : "")} />
            </span>
            <span className="text-[var(--muted)] group-open:rotate-90 motion-safe:transition-transform motion-reduce:transition-none">
              <UiIcon name="chev" size={16} />
            </span>
          </summary>
          <ul className="flex flex-col gap-2.5 px-3 pb-3">
            {closed.map((item) => (
              <Card key={item.slug} item={item} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
