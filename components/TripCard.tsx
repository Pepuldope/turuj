"use client";

import { transitMinutes } from "@/lib/drive";
import { useEffect, useMemo, useState } from "react";
import { EARLIEST_DEPARTURE_HOUR } from "@/lib/days";
import type { DayFit } from "@/lib/days";
import { DIFFICULTY_LABEL, GOAL_LABEL, formatDurationShort, formatFromUser, formatTime, stopLabel } from "@/lib/format";
import { kindSvg } from "@/lib/kindIcons";
import { GOAL_COLOUR } from "@/lib/palette";
import { formatKm } from "@/lib/walkFacts";
import type { Difficulty, ParkingLot, TrailDetail, TransitStop } from "@/lib/types";
import { useTripSettings } from "@/lib/tripSettings";
import { UiIcon } from "@/components/UiIcon";
import { CARD_SCENES, FRONT_HILL } from "@/lib/cardScenes";
import type { DestinationKind } from "@/lib/tripSchema";
import { LangLink, useLang } from "@/lib/i18n";
import { regionIn, tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import type { CSSProperties, ImgHTMLAttributes } from "react";
import { photoFocus } from "@/lib/photoFocus";
import { cardSvg } from "@/lib/terrainScene";
import type { CardEntry } from "@/lib/terrainScene";
import { useVisitedTrips } from "@/lib/visits";

/**
 * A photo that fades in once it has loaded (Peter, 17 Nov: thumbnails popped in one by one). A picture that was
 * already there when the card appeared (cached, or loaded before the page woke up) is shown at once, no fade.
 */
function FadeImg({ className = "", ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [phase, setPhase] = useState<"ready" | "waiting" | "fading">("ready");
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...rest}
      alt={rest.alt ?? ""}
      ref={(el) => {
        // Still loading when it showed up: hold it back until the load event.
        if (el && !el.complete) setPhase((p) => (p === "ready" ? "waiting" : p));
      }}
      onLoad={() => setPhase((p) => (p === "waiting" ? "fading" : p))}
      onError={() => setPhase("ready")}
      className={`${className} ${phase === "waiting" ? "opacity-0" : phase === "fading" ? "img-fade-in" : ""}`}
    />
  );
}

export interface TripCardItem {
  detail: TrailDetail;
  /** Walking time for this group (kids pace applied), from the parking or stop as the trip page counts it (lib/walkFacts.ts). */
  hikeMin: number;
  /** The walk of a clearly shorter route to the same place (kids pace applied); null when there is none. */
  shortMin: number | null;
  /** Listed through a clearly longer route to the same place (a walking-time filter): that route's walk, kids pace applied. */
  longMin?: number | null;
  /** Listed through an easier route to the same place (a difficulty filter): that route's difficulty. */
  easierRoute?: Difficulty | null;
  /** ...its length and climb. */
  walkM: number;
  ascentM: number;
  /** One-way drive used for the plan; null by train/bus or when unknown. */
  driveMin: number | null;
  /** One-way drive for display, also shown when travelling by train/bus. */
  carMin: number | null;
  /** The drive is a straight-line estimate (routing unavailable). */
  driveApprox: boolean;
  driveLoading: boolean;
  /** Straight-line metres to the trailhead; null without a start. */
  distanceM: number | null;
  /** Only when a day is picked. */
  fit: DayFit | null;
  /** A closure (e.g. TANAP winter) covers the picked day. */
  closed: boolean;
  /** "Momentálne uzavretý · otvára sa 16. 6." (lib/closures.ts closedLine): when the closure ends, not just the list's day. */
  closedText: string | null;
  /** The same in fewer words, for the one-line pill on a list card. */
  closedShort: string | null;
  /** By train/bus: the stop the walk starts from. */
  stop: TransitStop | null;
  /** The nearest stop, whatever the travel choice. */
  nearStop: TransitStop | null;
  /** By train/bus, and no stop near the start. */
  noStop: boolean;
}

interface Props {
  item: TripCardItem;
  /** "dnes", "v sobotu": for the "doesn't fit" line. */
  dayWord: string | null;
  /** Travelling by train/bus: its line is the one in focus. */
  transit: boolean;
  active: boolean;
  /** Picked on the map (computer): a bigger card with a few more facts, closed with ✕. */
  onClose?: () => void;
  onActive: (slug: string) => void;
  registerItem: (slug: string, el: HTMLElement | null) => void;
  /** Added by "Ukázať ďalšie": the card slides in, this many places after the first new one (a short stagger). */
  enter?: number;
}

/** Leaving within this long counts as "tesne" (amber). */
const TIGHT_MIN = 90;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Pill = { tone: "ok" | "tight" | "no" | "closed"; text: string; time?: string };

function pillFor(item: TripCardItem, dayWord: string | null, lang: Lang, big = false): Pill | null {
  const { fit, closed, driveMin, stop } = item;
  const t = (sk: string, vars?: Record<string, string | number>) => tr(lang, sk, vars);
  const isToday = dayWord === "dnes" || dayWord === "today";
  // The big card (picked on the map) has a full-width row for the long line; a list card's pill has one short row.
  if (closed) return { tone: "closed", text: (big ? item.closedText : item.closedShort) ?? t("Uzavretý") };
  if (!fit) return null;
  if (fit.status === "too-late") return { tone: "no", text: isToday ? t("Dnes už nestihnete · skúste zajtra") : t("Vtedy už nestihnete · skúste zajtra") };
  // Home has no day picker, so these lines name no day (Peter, 31 Dec 2026: home isn't only about tomorrow).
  if (fit.status === "too-early") return { tone: "no", text: t("Museli by ste vyraziť pred {h}:00", { h: EARLIEST_DEPARTURE_HOUR }) };
  if (fit.status === "too-long") return { tone: "no", text: t("Na tento výlet je momentálne málo svetla") };
  // Plain, calm words (Peter, 28 Dec: the redesign's "Vyrazte do" read as pushy).
  const verb = t(driveMin !== null ? "odchod do" : stop ? "na zastávke do" : "štart do");
  const tight = isToday && fit.latest.getTime() - Date.now() < TIGHT_MIN * 60000;
  return tight
    ? { tone: "tight", text: `${t("Tesne")} · ${verb}`, time: formatTime(fit.latest) }
    : { tone: "ok", text: capitalize(verb), time: formatTime(fit.latest) };
}

const PILL_CLASS = {
  // Neutral, not green (light redesign, Peter 28 Dec): a time to plan by, not a verdict.
  ok: "bg-[var(--segment-bg)] text-[var(--foreground)]",
  tight: "bg-[var(--warn-bg)] text-[var(--warn)]",
  no: "bg-[var(--neutral-bg)] text-[var(--muted)]",
  // A closure by law, in the closures' red: not the grey of "not today".
  closed: "bg-[var(--danger-bg)] text-[var(--danger)]",
};

/** public/data/terrain-cards.json (pipeline/terrain.py): every no-photo place's real skyline, and trip slug -> place. */
interface TerrainCards {
  v: number;
  places: Record<string, CardEntry>;
  trips: Record<string, string>;
}

let terrainP: Promise<TerrainCards | null> | null = null;

/** The terrain file, loaded once for every card; null while loading, and after a failed or unknown-format load (cards then keep the hill scene). */
function useTerrainCards(): { loaded: boolean; cards: TerrainCards | null } {
  const [state, setState] = useState<{ loaded: boolean; cards: TerrainCards | null }>({ loaded: false, cards: null });
  useEffect(() => {
    let live = true;
    terrainP ??= fetch("/data/terrain-cards.json")
      .then((r) => (r.ok ? (r.json() as Promise<TerrainCards>) : null))
      .then((c) => (c && c.v === 1 ? c : null))
      .catch(() => {
        terrainP = null;
        return null;
      });
    terrainP.then((cards) => live && setState({ loaded: true, cards }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/**
 * The card strip for a trip without a photo: the kind's colour and icon in front of the place's real terrain outline
 * (lib/terrainScene.ts, C201), or, where the terrain data has no entry for it, quiet hills whose outline hints at the kind.
 * Until the terrain file is there only the colour and the icon show, so the hills don't change under the eye.
 */
export function NoPhotoScene({ goal, colour, slug }: { goal: DestinationKind; colour: string; slug: string }) {
  const { loaded, cards } = useTerrainCards();
  const id = cards?.trips[slug];
  const entry = id ? cards?.places[id] : undefined;
  const terrain = useMemo(() => (id && entry ? cardSvg(id, entry) : null), [id, entry]);
  const scene = CARD_SCENES[goal] ?? CARD_SCENES.ine;
  const back = { fill: `color-mix(in srgb, #fff 15%, ${colour})` };
  const front = { fill: `color-mix(in srgb, #fff 30%, ${colour})` };
  return (
    <>
      {terrain ? (
        // Constant markup drawn from our own elevation data, no user data.
        <span aria-hidden className="img-fade-in absolute inset-0" dangerouslySetInnerHTML={{ __html: terrain }} />
      ) : (
        loaded && (
          <svg viewBox="0 0 96 150" preserveAspectRatio="xMidYMax slice" aria-hidden className="img-fade-in absolute inset-0 h-full w-full">
            <path d={scene.back} fillRule={scene.backEvenOdd ? "evenodd" : undefined} style={back} />
            {scene.water && <path d={scene.water} style={front} />}
            <path d={scene.front ?? FRONT_HILL} fillRule={scene.frontEvenOdd ? "evenodd" : undefined} style={front} />
          </svg>
        )
      )}
      {/* Constant markup from lib/kindIcons.ts, no user data. */}
      <span className="absolute top-1/2 left-0 grid w-[90px] -translate-y-1/2 place-items-center text-white" dangerouslySetInnerHTML={{ __html: kindSvg(goal, 30) }} />
    </>
  );
}

/**
 * The card photo at twice the size too, for sharp screens: the 250 px thumbnail fills a card about 170 px wide
 * once cropped to its tall slot, which a 3x phone stretched to double (soft, Peter 30 Nov 2026). 500 px is
 * another of Commons' standard steps, so the browser takes it only where the screen needs it.
 */
export function thumbSrcSet(thumb: string): { srcSet?: string; sizes?: string } {
  if (!thumb.includes("/250px-")) return {};
  return { srcSet: `${thumb} 250w, ${thumb.replace("/250px-", "/500px-")} 500w`, sizes: "170px" };
}

let thumbsP: Promise<Record<string, string>> | null = null;

/** Card photos by trip slug (scripts/photo-thumbs.mjs), loaded once for every card. */
export function useThumb(slug: string): string | null {
  const [thumbs, setThumbs] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let live = true;
    thumbsP ??= fetch("/data/photo-thumbs.json")
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => {
        thumbsP = null;
        return {};
      });
    thumbsP.then((t) => live && setThumbs(t));
    return () => {
      live = false;
    };
  }, []);
  return thumbs?.[slug] ?? null;
}

/** The visited mark as it sits on a picture: a white circle with an ink check, never green. `className` places it and gives its display (grid or inline-grid). */
export function CardVisitMark({ className }: { className: string }) {
  return (
    <span aria-hidden data-visited-mark className={`h-[22px] w-[22px] place-items-center rounded-full bg-white text-[#14233b] shadow-[0_1px_3px_rgba(0,0,0,0.35)] ${className}`}>
      <UiIcon name="check" size={13} />
    </span>
  );
}

/** One trip: what it is, how long to get there and walk, and when to leave. */
export function TripCard({ item, dayWord, transit, active, onClose, onActive, registerItem, enter }: Props) {
  const { detail, hikeMin, carMin, driveMin, driveApprox, driveLoading, distanceM, nearStop } = item;
  const { withKids } = useTripSettings();
  const lang = useLang();
  const t = (sk: string, vars?: Record<string, string | number>) => tr(lang, sk, vars);
  const thumb = useThumb(item.detail.trail.slug);
  // The visited mark on the picture (Peter, 25 Nov 2026, C213): the place by any route, or this card's own route.
  const visited = useVisitedTrips().has(item.detail.trail.slug);
  const { trail } = detail;
  const goal = trail.goal ?? "ine";
  const colour = GOAL_COLOUR[goal];
  // No stop near this one: shown by car even when planning by bus (its trip page plans it so too).
  const byBus = transit && !item.noStop;
  const approx = driveApprox || byBus ? "~" : "";
  const pill = pillFor(item, dayWord, lang, onClose !== undefined);
  const dim = (pill?.tone === "no" || pill?.tone === "closed") && onClose === undefined;
  const km = formatKm(item.walkM, lang);
  // A stop up the trail counts from where its walk meets the trail, as on the trip page.
  const stopWalkM = nearStop ? (nearStop.join?.walk_m ?? nearStop.distance_m) : 0;
  const total = driveMin !== null && !item.fit ? hikeMin + 2 * driveMin : null;
  const big = onClose !== undefined;
  const th = detail.trailheads.find((t) => t.is_primary) ?? detail.trailheads[0];
  const parking = detail.parkingLots[0];
  // List cards: a leave-by time (fits / tight) sits small on the right of the two time lines (Peter, 16 Nov: as the last
  // line it left the right half empty; the earlier big box made the card messy). "Doesn't fit" and closures are
  // sentences and keep their line below.
  const sidePill = !big && pill?.time !== undefined;
  // "autom / busom / pešo" for screen readers only: shown on screen they made the card a line taller (Peter, 15 Nov).
  const word = "sr-only";
  const leg = (on: boolean) => `inline-flex items-center gap-1 ${on ? "text-[var(--foreground)]" : "text-[var(--muted)]"}`;

  return (
    <LangLink
      ref={(el) => registerItem(trail.slug, el)}
      href={`/trasa/${trail.slug}`}
      onMouseEnter={() => onActive(trail.slug)}
      onFocus={() => onActive(trail.slug)}
      style={enter !== undefined ? ({ "--in": Math.min(enter, 8) } as CSSProperties) : undefined}
      className={`${enter !== undefined ? "card-in " : ""}relative grid ${big ? "grid-cols-[64px_minmax(0,1fr)]" : "grid-cols-[84px_minmax(0,1fr)]"} gap-3 overflow-hidden rounded-[var(--radius-card)] border bg-[var(--card-bg)] p-3 transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
        big ? "border-2 border-[var(--accent)] shadow-[0_10px_28px_rgba(20,35,59,0.22)]" : active ? "trip-card-active border-[var(--accent)] shadow-[var(--shadow-float)]" : "border-[var(--border)] shadow-[var(--shadow-float)]"
      }`}
    >
      {/* Picked on the map and closed that day: the warning comes first, above the title (Peter, 8 Nov). */}
      {big && pill?.tone === "closed" && (
        <span className={`col-span-2 -mt-0.5 flex items-start gap-1.5 rounded-xl px-2.5 py-1.5 text-[13.5px] font-semibold ${PILL_CLASS.closed}`}>
          <UiIcon name="warn" size={15} className="mt-0.5" />
          {pill.text}
        </span>
      )}
      {!big ? (
        // List cards: the picture runs the card's full height down the left edge (Peter, 15 Nov), since the light
        // redesign (28 Dec) as a rounded tile inset in the card. The grid keeps a spacer column.
        <>
          <span
            aria-hidden
            className={`absolute inset-y-2 left-2 w-[88px] overflow-hidden rounded-[12px] ${dim ? "opacity-50 grayscale-[75%]" : ""}`}
            style={{ background: colour }}
          >
            {thumb ? (
              <FadeImg src={thumb} {...thumbSrcSet(thumb)} style={{ objectPosition: photoFocus(thumb) }} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            ) : (
              // No photo: the kind's colour and icon in front of quiet hills whose outline hints at the kind (Peter, 15 Nov).
              <NoPhotoScene goal={goal} colour={colour} slug={trail.slug} />
            )}
          </span>
          {thumb && (
            <span
              aria-hidden
              className={`absolute bottom-3.5 left-3.5 grid h-[22px] w-[22px] place-items-center rounded-[7px] text-white shadow-[0_0_0_1.5px_#fff] ${dim ? "opacity-50 grayscale-[75%]" : ""}`}
              style={{ background: colour }}
              dangerouslySetInnerHTML={{ __html: kindSvg(goal, 15) }}
            />
          )}
          {visited && <CardVisitMark className="absolute top-3.5 left-3.5 grid" />}
          <span aria-hidden />
        </>
      ) : thumb ? (
        // A photo of the place in place of the kind icon (Peter, 2026-10-22); the kind sits on it as a small badge.
        <span aria-hidden className={`relative h-[64px] w-[64px] overflow-hidden rounded-[14px] ${dim ? "opacity-50 grayscale-[75%]" : ""}`} style={{ background: colour }}>
          <FadeImg src={thumb} {...thumbSrcSet(thumb)} style={{ objectPosition: photoFocus(thumb) }} alt={trail.name} loading="lazy" decoding="async" crossOrigin="anonymous" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          <span
            className="absolute bottom-1 left-1 grid h-[22px] w-[22px] place-items-center rounded-[7px] text-white shadow-[0_0_0_1.5px_#fff]"
            style={{ background: colour }}
            dangerouslySetInnerHTML={{ __html: kindSvg(goal, 15) }}
          />
        </span>
      ) : (
        <span
          aria-hidden
          // A trip that doesn't work that day fades its icon and title only: the pill saying why keeps full contrast.
          className={`grid h-[64px] w-[64px] place-items-center rounded-[14px] text-white ${dim ? "opacity-50 grayscale-[75%]" : ""}`}
          style={{ background: colour }}
          // Constant markup from lib/kindIcons.ts, no user data.
          dangerouslySetInnerHTML={{ __html: kindSvg(goal, 30) }}
        />
      )}
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex items-baseline justify-between gap-2">
          <span data-trip-name className={`leading-tight font-bold ${big ? "text-xl" : "text-base"} ${dim ? "text-[var(--muted)]" : ""}`}>
            {trail.name}
            {visited && <span className="sr-only"> ({t("boli ste tu")})</span>}
            {/* The big card's picture is small and may be a plain icon: its mark stands by the name. */}
            {visited && big && <CardVisitMark className="ml-1.5 inline-grid align-[-3px]" />}
          </span>
          {big ? (
            <button
              type="button"
              aria-label={t("Zavrieť")}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--segment-bg)] text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              <UiIcon name="close" size={12} />
            </button>
          ) : (
            <span className="shrink-0 text-xs font-semibold text-[var(--muted)]">{t(DIFFICULTY_LABEL[trail.difficulty]).toLowerCase()}</span>
          )}
        </span>
        {/* One row, always (A11, Peter 2026-10-27): a long region gives way with "…" so "aj pre deti" never wraps the card taller. */}
        <span className="flex items-center gap-x-1.5 text-[12.5px] whitespace-nowrap text-[var(--muted)]">
          {/* The kind as a filled chip: with a photo in place of the icon it must read on its own (Peter, 2026-10-22). */}
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[11.5px] font-bold text-white" style={{ background: `color-mix(in oklab, ${colour} 88%, black)` }}>
            <span aria-hidden className="inline-flex" dangerouslySetInnerHTML={{ __html: kindSvg(goal, 12) }} />
            {t(GOAL_LABEL[goal])}
          </span>
          {/* Under 360 px there is no room left for it: rather none than a lone "…". */}
          {/* List cards leave the region to the map and the trip page: one column, less to read (Peter, 16 Nov). */}
          {big && trail.region_name && <span className="min-w-0 truncate max-[359px]:hidden">· {regionIn(lang, trail.region_name)}</span>}
          {big && <span className="shrink-0">· {km}</span>}
          {/* With kids on, every card listed is kid-friendly: the tag would say nothing. */}
          {trail.family_friendly && !withKids && <span className="on-card-ok shrink-0 font-semibold text-[var(--ok)]">· {t("aj pre deti")}</span>}
        </span>
        {/* Two lines (Peter, 15 Nov): getting there by car / bus, then the walk itself; the leave-by time small beside them.
            16 px (was 15) so the small "kratšia cesta" line under them reads as secondary (Peter, 16 Nov, C179); the
            car/bus gap 6 px (was 8) keeps "10 min · ~35 min" on one line beside the leave-by block on a 375 px phone. */}
        <span className="flex items-center gap-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-data flex flex-wrap items-center gap-x-1.5 text-[16px] leading-[1.2]">
          <span className={leg(!byBus)}>
            <UiIcon name="car" size={16} />
            {carMin !== null ? `${driveApprox ? "~" : ""}${formatDurationShort(carMin)}` : driveLoading ? "…" : distanceM !== null ? formatFromUser(distanceM, lang) : "–"}
            {carMin !== null && <small className={word}>{t("autom")}</small>}
          </span>
          <span aria-hidden className="font-sans text-[var(--muted)]">·</span>
          <span className={leg(byBus)} title={nearStop ? t("Zastávka {stop}, {m} k trase", { stop: stopLabel(nearStop.name), m: formatFromUser(stopWalkM, lang) }) : t("Bez zastávky pri štarte")}>
            <UiIcon name="bus" size={16} />
            {/* By car too, the bus as a time (muted), never the walk from the stop: "350 m" read as minutes next to the car's time (Peter, 2026-10-23). */}
            {byBus && driveMin !== null
              ? `~${formatDurationShort(driveMin)}`
              : nearStop && carMin !== null
                ? `~${formatDurationShort(transitMinutes(carMin))}`
                : nearStop
                  ? // No start yet: no time to show, and the stop's metres read as the trip's (Peter, 2026-10-26).
                    driveLoading ? "…" : ""
                  : "–"}
            {nearStop && (byBus ? driveMin !== null : carMin !== null) && <small className={word}>{t("busom")}</small>}
          </span>
        </span>
        <span className="font-data flex flex-wrap items-center gap-x-3 text-[16px] leading-[1.2]">
          {/* Each piece stays whole; on a narrow phone the line breaks between them. */}
          <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1 text-[var(--foreground)]">
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="font-sans text-[12px] font-semibold text-[var(--muted)]">{t("túra")}:</span>
              <UiIcon name="boot" size={16} />
              {formatDurationShort(hikeMin)}
            </span>
            <small className={word}>{t("pešo")}</small>
            {withKids && (
              <span className="text-[var(--warn)]" title={t("S deťmi: čas na trase o 30 % dlhší")}>
                <UiIcon name="kid" size={14} />
              </span>
            )}
          </span>
          {item.easierRoute && (
            <span className="font-sans text-[12.5px] text-[var(--muted)]" title={t("Ľahšia cesta k tomu istému cieľu, na stránke výletu")}>
              {t("aj {d} cesta", { d: t(DIFFICULTY_LABEL[item.easierRoute]).toLowerCase() })}
            </span>
          )}
          {total !== null && (
            <span className="text-[var(--muted)]">
              {t("spolu")} {approx}
              {formatDurationShort(total)}
            </span>
          )}
        </span>
        {/* A long main route hid a short way up (Peter, 2026-10-23: "4 hours scares people"). Its own small line under the
            walk (Peter, 16 Nov): beside "túra: 1 h 15" it wrapped, and without the "túra:" word the time was unclear. */}
        {item.shortMin !== null && (
          <span className="text-[12.5px] leading-tight text-[var(--muted)]" title={t("Kratšia cesta k tomu istému cieľu, na stránke výletu")}>
            {t("kratšia cesta {t}", { t: formatDurationShort(item.shortMin) })}
          </span>
        )}
        {/* On the list through a longer route (a walking-time filter, Peter 2026-11-24): the same small line, so the
            card's own shorter walk does not read as a mistake under "nad 6 h". */}
        {item.longMin != null && (
          <span className="text-[12.5px] leading-tight text-[var(--muted)]" title={t("Dlhšia cesta k tomu istému cieľu, na stránke výletu")}>
            {t("aj dlhšia cesta {t}", { t: formatDurationShort(item.longMin) })}
          </span>
        )}
        </span>
        {sidePill && pill?.time && (
          <span
            title={t("Najneskôr, kedy treba vyraziť, aby ste boli späť za svetla")}
            className={`flex w-[64px] shrink-0 flex-col items-center rounded-lg px-1 py-1 text-center ${PILL_CLASS[pill.tone]}`}
          >
            <span className="text-[12px] leading-tight font-semibold">{pill.text}</span>
            <span className="font-data text-[17px] leading-tight font-bold">{pill.time}</span>
          </span>
        )}
        </span>
        {big && (
          <>
            <span className="mt-1.5 grid grid-cols-4 gap-1.5 border-y border-[var(--border)] py-2.5">
              {[
                ["chôdza", formatDurationShort(hikeMin)],
                ["dĺžka", km],
                ["stúpanie", `${item.ascentM} m`],
                ["náročnosť", t(DIFFICULTY_LABEL[trail.difficulty]).toLowerCase()],
              ].map(([label, value]) => (
                <span key={label} className="flex flex-col">
                  <span className="text-[11.5px] text-[var(--muted)]">{t(label)}</span>
                  <span className={label === "náročnosť" ? "text-[15px] font-bold" : "font-data text-[17px] leading-tight font-bold"}>{value}</span>
                </span>
              ))}
            </span>
            <span className="flex flex-col gap-0.5 text-[13.5px]">
              {th && <span>{t("Štart: {name}", { name: th.name })}</span>}
              {parking && <span>{t("Parkovanie {where}", { where: parkingWhere(parking, lang) })}</span>}
              {nearStop && <span>{t("Zastávka {stop}, {m} pešo k trase", { stop: stopLabel(nearStop.name), m: formatFromUser(stopWalkM, lang) })}</span>}
            </span>
          </>
        )}
        {pill && !sidePill && !(big && pill.tone === "closed") && (
          <span
            title={pill.time ? t("Najneskôr, kedy treba vyraziť, aby ste boli späť za svetla") : undefined}
            className={`mt-0.5 inline-flex items-baseline gap-1.5 self-start px-2.5 py-1 text-[12.5px] font-semibold rounded-full whitespace-nowrap ${PILL_CLASS[pill.tone]}`}
          >
            {pill.tone === "closed" && <UiIcon name="warn" size={13} className="self-center" />}
            {pill.text}
            {pill.time && <span className="font-data text-[17px] leading-none font-bold">{pill.time}</span>}
          </span>
        )}
        {big && (
          <span className="mt-1.5 flex h-11 items-center justify-center rounded-xl bg-[var(--accent)] font-bold text-[var(--accent-contrast)]">{t("Otvoriť výlet")}</span>
        )}
      </span>
    </LangLink>
  );
}

/** Where the parking is, as the trip page counts the walk: a parking up the trail is beside it. */
function parkingWhere(p: ParkingLot, lang: Lang): string {
  const m = p.join?.walk_m ?? p.walk_m;
  if (m < 150) return tr(lang, p.join ? "pri trase" : "pri štarte");
  return tr(lang, p.join ? "{m} k trase" : "{m} od štartu", { m: formatFromUser(m, lang) });
}
