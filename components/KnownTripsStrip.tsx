"use client";

import { useMemo } from "react";
import { NoPhotoScene, thumbSrcSet, useThumb } from "@/components/TripCard";
import type { TripCardItem } from "@/components/TripCard";
import { UiIcon } from "@/components/UiIcon";
import { DIFFICULTY_LABEL, formatDurationShort, formatTime } from "@/lib/format";
import { GOAL_COLOUR } from "@/lib/palette";
import { kindSvg } from "@/lib/kindIcons";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { MIN_SHOWN, knownTitle, pickKnown } from "@/lib/knownTrips";
import { smoothScroll } from "@/lib/motion";
import { photoFocus } from "@/lib/photoFocus";

/**
 * Known trips on the first phone screen (C155, Peter 14 Nov: option C): a swipe strip of the best known trips
 * that fit the day and the month, above the search; AllTripsLink, under it or under "Výlety okolo …", goes to the full list.
 * The rule for "well-known" is in lib/knownTrips.ts.
 */
export function KnownTripsStrip({ items, month, hasStart, transit }: { items: readonly TripCardItem[]; month: number; hasStart: boolean; transit: boolean }) {
  const lang = useLang();
  const picks = useMemo(
    () =>
      pickKnown(
        items.map((item) => ({
          item,
          rank: item.detail.trail.rank ?? 0,
          hikeMin: item.hikeMin,
          driveMin: item.driveMin,
          fits: !item.closed && (!item.fit || item.fit.status === "fits"),
          viaLonger: item.longMin != null,
        })),
        month,
        hasStart
      ),
    [items, month, hasStart]
  );
  if (picks.length < MIN_SHOWN) return null;

  return (
    <section aria-labelledby="zname-vylety" className="-mx-4 flex flex-col gap-2" data-known-strip>
      <h2 id="zname-vylety" className="font-display px-4 text-[19px] leading-tight font-bold">
        {knownTitle(month, lang)}
      </h2>
      <ul className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pt-1 pb-3 [scrollbar-width:none]">
        {picks.map(({ item }) => (
          <KnownCard key={item.detail.trail.slug} item={item} transit={transit} />
        ))}
      </ul>
    </section>
  );
}

/**
 * One known trip as a photo card (light redesign, Peter 28 Dec 2026: the weekly tip's "trips first" look): the place's
 * photo on top, or its kind colour and terrain when it has none; name, times and a calm leave-by chip below.
 */
function KnownCard({ item, transit }: { item: TripCardItem; transit: boolean }) {
  const t = useT();
  const { trail } = item.detail;
  const goal = trail.goal ?? "ine";
  const colour = GOAL_COLOUR[goal];
  const thumb = useThumb(trail.slug);
  return (
    <li className="w-[220px] shrink-0 snap-start">
      <LangLink
        href={`/trasa/${trail.slug}`}
        className="flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-[var(--card-bg)] shadow-[var(--shadow-float)] transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        <span aria-hidden className="relative block h-[112px] shrink-0 overflow-hidden" style={{ background: colour }}>
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} {...thumbSrcSet(thumb)} sizes="220px" style={{ objectPosition: photoFocus(thumb) }} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          ) : (
            <NoPhotoScene goal={goal} colour={colour} slug={trail.slug} />
          )}
          <span
            className="absolute bottom-2 left-2 grid h-[22px] w-[22px] place-items-center rounded-[7px] text-white shadow-[0_0_0_1.5px_#fff]"
            style={{ background: colour }}
            // Constant markup from lib/kindIcons.ts, no user data.
            dangerouslySetInnerHTML={{ __html: kindSvg(goal, 15) }}
          />
        </span>
        <span className="flex flex-1 flex-col gap-0.5 px-3 pt-2.5 pb-3">
          <span className="line-clamp-2 text-[16px] leading-snug font-bold">{trail.name}</span>
          <span className="font-data flex flex-wrap items-center gap-x-3 text-[13px] font-semibold text-[var(--muted)]">
            {item.driveMin !== null && (
              <span className="inline-flex items-center gap-1">
                <UiIcon name={transit && item.stop ? "bus" : "car"} size={13} />
                {item.driveApprox ? "~" : ""}
                {formatDurationShort(item.driveMin)}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <UiIcon name="boot" size={13} />
              {formatDurationShort(item.hikeMin)}
            </span>
            <span className="font-sans">{t(DIFFICULTY_LABEL[trail.difficulty]).toLowerCase()}</span>
          </span>
          {item.fit?.status === "fits" && (
            <span className="mt-auto w-fit rounded-full bg-[var(--segment-bg)] px-2.5 py-0.5 text-[13px] font-bold">
              {t(item.driveMin !== null ? "Odchod do {time}" : "Štart do {time}", { time: formatTime(item.fit.latest) })}
            </span>
          )}
        </span>
      </LangLink>
    </li>
  );
}

/** "Všetky výlety v zozname": jumps to the full list. Under "Výlety okolo …" when that shows, else under the strip (Peter, 28 Nov). */
export function AllTripsLink() {
  const t = useT();
  return (
    <a
      href="#vylety"
      onClick={(e) => {
        const list = document.getElementById("vylety");
        if (!list) return;
        e.preventDefault();
        list.scrollIntoView({ behavior: smoothScroll(), block: "start" });
        list.focus({ preventScroll: true });
      }}
      className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-[var(--accent)]"
    >
      {t("Všetky výlety v zozname")}
      <UiIcon name="down" size={14} />
    </a>
  );
}
