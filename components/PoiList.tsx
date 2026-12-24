"use client";

import { useEffect, useRef, useState } from "react";
import { markAutoScroll } from "@/lib/motion";
import { KindIcon } from "@/components/KindIcon";
import { poiIcon, poiLabel } from "@/lib/food";
import { focusOnMap } from "@/lib/mapFocus";
import { POI_COLOUR } from "@/lib/palette";
import type { LatLng, Poi } from "@/lib/types";
import { UiIcon } from "@/components/UiIcon";
import { LUNCH, stopFor, useTripStops, visits } from "@/lib/tripStops";
import type { TripStop } from "@/lib/tripStops";
import { Reveal } from "@/components/Reveal";
import { ShowMore, shownRows } from "@/components/ShowMore";
import { LunchLength, LunchTime } from "@/components/LunchFields";
import { WaySwitch, useAtTurn, useLunchPick } from "@/components/StopsRow";
import { floorTo5 } from "@/lib/days";
import { formatDurationShort, formatTime as clock } from "@/lib/format";
import { useLang, useT } from "@/lib/i18n";
import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { usePlanDay } from "@/lib/planDay";
import { usePinRow } from "@/lib/pinHover";
import { stopsAdvice } from "@/lib/stopsAdvice";

/**
 * "pri štarte" / "pri 1,5 km": where along the walk (for a side trip, where it turns off). No side-trip minutes here:
 * the row's one number is the whole extra time, there and back plus the stay (Peter, 12 Nov 2026: a second, smaller
 * number next to it read as a wrong sum).
 */
function whereText(p: Poi, lang: Lang): string {
  if (p.along_m === null) return "";
  if (p.along_m < 150) return tr(lang, "pri štarte");
  const km = (p.along_m / 1000).toLocaleString(lang === "en" ? "en-GB" : "sk-SK", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  return tr(lang, "pri {km}", { km: `${km} km` });
}

/** "7:45", not "07:45" (Peter, 12 Nov 2026), for every time shown in the box. */
const formatTime = (d: Date) => clock(d).replace(/^0/, "");

const hold = (colour: string) => ({ "--kind": colour }) as React.CSSProperties;

/**
 * "Zastávky po ceste" below the map (Peter, 12 Nov 2026: keep the map and structure, add the rest): the
 * chosen stops in a "Vybrané" box with their total, then "Na trase" (huts, springs, viewpoints... in the
 * order the walk reaches them) and "Kúsok bokom" (side trips up to ~30 min there and back), and a warning
 * when the stops are what brings the group back after dark. A tap on a place shows it on the map.
 */
export function PoiList({
  pois,
  slug,
  loop,
  near = {},
}: {
  pois: Poi[];
  slug: string;
  loop: boolean;
  /** Each place's nearest point on the walk (by id): the map shows it with the place. */
  near?: Record<string, LatLng>;
}) {
  const stops = useTripStops(slug);
  const t = useT();
  const lang = useLang();
  const day = usePlanDay();
  const lunch = useLunchPick(slug);
  const atTurn = useAtTurn(slug);
  const [all, setAll] = useState(false);
  // Motion only once the visitor has pressed something: the stops come out of storage right after hydration, and that is not an event.
  const [touched, setTouched] = useState(false);
  // A place added or taken away rolls out of one list and into the other (Peter, 17 Nov), so a stop that was just removed stays
  // in "Vybrané" (its row rolling shut) until the roll is over.
  const chosen = stops.stops;
  const [listed, setListed] = useState<TripStop[]>(chosen);
  const withLeaving = keepLeaving(listed, chosen);
  if (withLeaving.map((s) => s.id).join() !== listed.map((s) => s.id).join()) setListed(withLeaving);
  const leavingCount = withLeaving.length - chosen.length;
  useEffect(() => {
    if (!leavingCount) return;
    const later = setTimeout(() => setListed(chosen), 400);
    return () => clearTimeout(later);
  }, [leavingCount, chosen]);
  // A stop just added, from this list or from a pin on the map, goes into "Vybrané" at the top of the list: when that is
  // above the screen, the page scrolls back up to it, so you see it was added (Peter, 23 Dec 2026).
  const pickedBox = useRef<HTMLElement>(null);
  const seenIds = useRef<Set<string> | null>(null);
  const bornAt = useRef(0);
  useEffect(() => {
    bornAt.current = performance.now();
  }, []);
  const chosenKey = chosen.map((s) => s.id).join();
  useEffect(() => {
    const ids = new Set(chosenKey ? chosenKey.split(",") : []);
    const before = seenIds.current;
    seenIds.current = ids;
    // The stops read from storage after the page loads are no pick.
    if (!before || performance.now() - bornAt.current < 1500) return;
    if (![...ids].some((id) => !before.has(id))) return;
    // Once the list has settled (the new row moves up 400 ms after the pick and "Vybrané" opens), and once more after
    // the glide, since the rows that move can shift the page under it.
    const place = (smooth: boolean): boolean => {
      const el = pickedBox.current;
      if (!el || el.getClientRects().length === 0) return false;
      const css = getComputedStyle(document.documentElement);
      const head = parseFloat(css.getPropertyValue("--plan-head-h")) || 0;
      // Under the phone's step map, which stays at the top of the screen.
      const map = document.querySelector("[data-step-current] [data-step-map]")?.getBoundingClientRect();
      const edge = Math.max(head, map && map.height > 0 ? map.bottom : 0) + 12;
      const top = el.getBoundingClientRect().top;
      // The first look moves only up to the list; the check after it also sets right a glide that went too far.
      if (top >= edge - 4 && (smooth || top <= edge + 4)) return false;
      markAutoScroll(smooth ? 800 : 150);
      window.scrollTo({ top: Math.max(0, top + window.scrollY - edge), behavior: smooth ? "smooth" : "instant" });
      return true;
    };
    const glide = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let fix: ReturnType<typeof setTimeout> | undefined;
    const later = setTimeout(() => {
      // Only a list that was scrolled up to is checked again.
      if (place(glide)) fix = setTimeout(() => place(false), 900);
    }, 450);
    return () => {
      clearTimeout(later);
      clearTimeout(fix);
    };
  }, [chosenKey]);
  if (pois.length === 0 && stops.stops.length === 0 && withLeaving.length === 0) return null;

  const poiOf = (id: string) => pois.find((p) => p.id === id);
  const choose = (p: Poi) => {
    setTouched(true);
    if (!stops.has(p.id)) focusOnMap({ location: p.location, scope: "places", context: near[p.id] });
    stops.toggle(stopFor(p));
  };

  // Unchosen places: "Na trase" first, then "Kúsok bokom". Folded: the first few.
  const free = pois.filter((p) => !stops.has(p.id));
  // Off the walk, the most popular first (Peter, 16 Dec); places with no popularity keep their order (nearest first).
  const byPop = (list: Poi[]) => [...list].sort((x, y) => (y.pop ?? -1) - (x.pop ?? -1));
  const ordered = [...free.filter((p) => p.detour_min === null), ...byPop(free.filter((p) => p.detour_min !== null))];
  const rows = shownRows(ordered.length, all);
  const seen = ordered.filter((_, i) => rows.includes(i));
  // Every unchosen place stays in the list and rolls out or in with "Zobraziť ďalšie" (Peter, 17 Nov), so each row and each
  // group of rows carries whether it is shown now.
  const shownIds = new Set(seen.map((p) => p.id));
  const onTotal = free.filter((p) => p.detour_min === null).length;
  // Chosen places stay in these lists with a closed row, so the row can roll shut where it was (and open again if it is taken back).
  const onWayOf = (p: Poi) => p.detour_min === null;
  const on = pois.filter(onWayOf);
  const off = byPop(pois.filter((p) => !onWayOf(p)));
  const word =
    lang === "en" ? (onTotal === 1 ? "place" : "places") : onTotal === 1 ? "miesto" : onTotal < 5 ? "miesta" : "miest";

  const plan = day && !day.loading ? day.plan : null;
  const advice = plan
    ? stopsAdvice(plan, stops.stops.map((s) => ({ id: s.id, name: t(s.name), minutes: s.min * visits(s) })))
    : null;
  // The departure that puts the walk at `walkStart` (the ride kept, to the 5 minutes before); the walk start itself without a leg.
  const leaveFor = (walkStart: Date) => (day && day.leadMs > 0 ? floorTo5(new Date(walkStart.getTime() - day.leadMs)) : walkStart);
  const removal = advice?.removal ? stops.stops.filter((s) => advice.removal!.ids.includes(s.id)) : [];

  return (
    <div className="flex flex-col gap-4">
      <Reveal open={chosen.length > 0} appear={touched} animate={touched}>
        <section ref={pickedBox} aria-label={t("Vybrané zastávky")} className="rounded-xl bg-[var(--accent-soft)] px-3 py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 pb-1 text-sm">
            <span className="font-bold">{t("Vybrané · {n}", { n: stops.stops.length })}</span>
            <span className="text-[var(--muted)]">
              {/* One stop's minutes are already in its row (Peter, 22 Dec 2026: "+30 min" stood there three times). */}
              {stops.stops.length > 1 && (
                <>
                  {t("spolu")} <b className="font-data text-base text-[var(--foreground)]">+{formatDurationShort(stops.minutes)}</b>
                  {plan && " · "}
                </>
              )}
              {plan && (
                <>
                  {t("späť")} <b className="font-data text-base text-[var(--foreground)]">{formatTime(plan.hikeEnd)}</b>
                </>
              )}
            </span>
          </p>
          <ul className="divide-y divide-[var(--border)]">
            {withLeaving.map((s) => {
              const p = poiOf(s.id);
              return (
                <Reveal as="li" key={s.id} open={stops.has(s.id)} appear={touched} animate={touched}>
                  <PickedRow
                    stop={s}
                    p={p}
                    loop={loop}
                    near={p ? near[p.id] : undefined}
                    lunchTime={
                      s.id === LUNCH.id ? (
                        <>
                          {lunch && <LunchTime lunch={lunch} at={s.at} onPick={(at) => stops.patch(LUNCH.id, { at })} />}
                          <LunchLength min={s.min} onSet={(min) => stops.patch(LUNCH.id, { min })} />
                        </>
                      ) : p && (p.kind === "obcerstvenie" || p.kind === "chata") ? (
                        // Lunch at a place: its length without the walk to it.
                        <LunchLength min={Math.max(0, s.min - (p.detour_min ?? 0))} onSet={(min) => stops.patch(s.id, { min: (p.detour_min ?? 0) + min })} />
                      ) : null
                    }
                    atTurn={atTurn(s.id)}
                    onWay={(way) => stops.setWay(s.id, way)}
                    onRemove={() => {
                      setTouched(true);
                      stops.toggle(s);
                    }}
                  />
                </Reveal>
              );
            })}
          </ul>
        </section>
      </Reveal>

      <Reveal open={on.some((p) => shownIds.has(p.id))}>
        <Group title={t("Na trase")} side={`${onTotal} ${word}`}>
          {on.map((p) => (
            <FreeRow key={p.id} p={p} near={near[p.id]} onAdd={() => choose(p)} open={shownIds.has(p.id)} animate={touched} />
          ))}
        </Group>
      </Reveal>
      <Reveal open={off.some((p) => shownIds.has(p.id))}>
        <Group title={t("Kúsok bokom")} side={t("odbočka z trasy")}>
          {off.map((p) => (
            <FreeRow key={p.id} p={p} near={near[p.id]} onAdd={() => choose(p)} open={shownIds.has(p.id)} animate={touched} />
          ))}
        </Group>
      </Reveal>
      <ShowMore kind="places" hidden={ordered.length - seen.length} open={all} onToggle={() => {
          setTouched(true);
          setAll((v) => !v);
        }} />

      {advice && plan && (
        <div className="flex flex-col gap-1.5 rounded-xl bg-[var(--warn-bg)] p-4 text-[var(--warn)]">
          <div className="flex items-start gap-2.5">
            <UiIcon name="warn" size={20} className="mt-0.5" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="font-bold">{t("Späť by ste boli po tme")}</p>
              <p className="text-sm leading-relaxed">
                {t("Návrat")} <b className="font-data text-base">{formatTime(plan.hikeEnd)}</b> · {t("západ slnka")}{" "}
                <b className="font-data text-base">{formatTime(plan.sunset)}</b>. {t("Zastávky pridali")}{" "}
                <b className="font-data text-base">+{formatDurationShort(advice.stopMin)}</b>.
              </p>
            </div>
          </div>
          <div className="mt-1.5 flex flex-col gap-2">
            {removal.length > 0 && advice.removal && (
              <button
                type="button"
                onClick={() => {
                  setTouched(true);
                  removal.forEach((s) => stops.toggle(s));
                }}
                className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2.5 text-left text-sm font-semibold text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <UiIcon name="close" size={16} />
                <span>
                  {removal.length === 1
                    ? t("Odstrániť {name}", { name: t(removal[0].name) })
                    : t(removal.length < 5 ? "Odstrániť {n} zastávky" : "Odstrániť {n} zastávok", { n: removal.length })}{" "}
                  <span className="text-[var(--foreground)]">
                    ({t("späť")} <span className="font-data">{formatTime(advice.removal.backAt)}</span>)
                  </span>
                </span>
              </button>
            )}
            {advice.earlier && day && (
              <button
                type="button"
                onClick={() => day.setStart(clock(leaveFor(advice.earlier!.start)))}
                className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] px-4 py-2.5 text-left text-sm font-semibold text-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <UiIcon name="clock" size={16} />
                <span>
                  {/* With a leg before the walk the shortcut speaks the departure, like the Kedy step (Peter, 2026-11-13). */}
                  {day.leadMs > 0 ? t("Vyraziť o {time}", { time: formatTime(leaveFor(advice.earlier.start)) }) : t("Začať túru o {time}", { time: formatTime(advice.earlier.start) })}{" "}
                  <span className="text-[var(--foreground)]">
                    ({t("späť")} <span className="font-data">{formatTime(advice.earlier.backAt)}</span>)
                  </span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Group({ title, side, children }: { title: string; side: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <p className="flex items-baseline justify-between gap-2 pb-1.5">
        <span className="text-[15px] font-bold">{title}</span>
        <span className="text-sm text-[var(--muted)]">{side}</span>
      </p>
      <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">{children}</ul>
    </div>
  );
}

/** Kind word in its own colour (the kind-ink mechanism keeps it at 4.5:1 in both modes) and where it is. */
function Meta({ p }: { p: Poi }) {
  const t = useT();
  const lang = useLang();
  const where = whereText(p, lang);
  return (
    <span className="text-[13px] text-[var(--muted)]">
      <span className="kind-ink font-bold" style={hold(POI_COLOUR[p.kind])}>
        {t(poiLabel(p))}
      </span>
      {/* Wraps only between the kind word and this part, never inside "pri 0,4 km" (360 px, 12 Nov 2026). */}
      {where && (
        <>
          {" "}
          <span className="inline-block whitespace-nowrap">· {where}</span>
        </>
      )}
    </span>
  );
}

const showOnMap = (p: Poi, near?: LatLng) => focusOnMap({ id: `poi-${p.id}`, location: p.location, scope: "places", context: near });

const nameBtn =
  "-ml-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pl-1 text-left focus-visible:outline-2 focus-visible:outline-[var(--accent)]";

/** A place not chosen yet: tile, name, kind and where, its minutes, a round "+". */
function FreeRow({ p, near, onAdd, open = true, animate = true }: { p: Poi; near?: LatLng; onAdd: () => void; /** False for a row folded away behind "Zobraziť ďalšie" or taken into "Vybrané": it rolls out when it turns true, shut when false. */ open?: boolean; animate?: boolean }) {
  const t = useT();
  const row = usePinRow(`poi-${p.id}`);
  return (
    <Reveal as="li" open={open} animate={animate}>
    <div {...row.handlers} className={`-mx-2 flex items-center gap-2 rounded-lg px-2 py-2 ${row.hover}`}>
      <button type="button" onClick={() => showOnMap(p, near)} className={nameBtn}>
        <KindIcon kind={poiIcon(p)} colour={POI_COLOUR[p.kind]} size={44} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-[15px] leading-tight font-bold">{t(p.name)}</span>
          <Meta p={p} />
        </span>
        <Minutes min={stopFor(p).min} />
      </button>
      <button
        type="button"
        onClick={onAdd}
        aria-label={t("Pridať {name}", { name: t(p.name) })}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-xl leading-none font-extrabold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-contrast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] motion-reduce:transition-none"
      >
        +
      </button>
    </div>
    </Reveal>
  );
}

/** The chosen stops plus the ones taken away a moment ago (kept at the place they had), so their rows can roll shut. */
function keepLeaving(before: TripStop[], now: TripStop[]): TripStop[] {
  const out = [...now];
  before.forEach((s, i) => {
    if (!now.some((n) => n.id === s.id)) out.splice(Math.min(i, out.length), 0, s);
  });
  return out;
}

/** "+35 min", never split across lines. */
function Minutes({ min }: { min: number }) {
  return <span className="font-data shrink-0 text-lg font-semibold whitespace-nowrap text-[var(--time)]">+{formatDurationShort(min)}</span>;
}

/** A chosen stop (a place, or the lunch break): the way picker or lunch time under it, a filled round check that removes it. */
function PickedRow({
  stop,
  p,
  loop,
  near,
  lunchTime,
  atTurn,
  onWay,
  onRemove,
}: {
  stop: TripStop;
  p: Poi | undefined;
  loop: boolean;
  near?: LatLng;
  lunchTime: React.ReactNode;
  atTurn: boolean;
  onWay: (way: NonNullable<TripStop["way"]>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const isLunch = stop.id === LUNCH.id;
  // A loop, the lunch break and a place at the turn are passed once: no way picker.
  const twoWays = !loop && !isLunch && !atTurn;
  // The lunch break has no pin.
  const row = usePinRow(p ? `poi-${p.id}` : null);
  const colour = p ? POI_COLOUR[p.kind] : POI_COLOUR.obcerstvenie;
  const body = (
    <>
      <KindIcon kind={p ? poiIcon(p) : isLunch ? "restauracia" : "ine"} colour={colour} size={44} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] leading-tight font-bold">{t(stop.name)}</span>
        {p ? (
          <Meta p={p} />
        ) : isLunch ? (
          <span className="kind-ink text-[13px] font-bold" style={hold(colour)}>
            {t("Prestávka")}
          </span>
        ) : null}
      </span>
      {/* The length field under the row says the same number, unless the walk there or a second visit adds to it. */}
      {!(lunchTime && !p?.detour_min && visits(stop) === 1) && <Minutes min={stop.min * visits(stop)} />}
    </>
  );
  return (
    <div {...row.handlers} className={`-mx-2 flex flex-col rounded-lg px-2 py-1.5 ${row.hover}`}>
      <div className="flex items-center gap-2">
        {p ? (
          <button type="button" onClick={() => showOnMap(p, near)} className={nameBtn}>
            {body}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2.5 py-1">{body}</div>
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("Odobrať {name}", { name: t(stop.name) })}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] motion-reduce:transition-none"
        >
          <UiIcon name="check" size={20} />
        </button>
      </div>
      {lunchTime && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 pl-[54px]">{lunchTime}</div>}
      {/* Its own line, the width of the row, so a phone fits the three choices (Peter, 29 Nov 2026). */}
      {twoWays && (
        <div className="pt-1 pb-1">
          <WaySwitch name={stop.name} way={stop.way} onPick={onWay} />
        </div>
      )}
    </div>
  );
}
