"use client";

/**
 * What the plan steps show in the room a computer has under them (Peter, 23 Dec 2026: with one step a page the
 * desktop steps looked empty; picked "useful extras per step", design 2Vx7tTnSiqNQN8Pe8eUFu5). Phones never see
 * these: their steps already fill the screen, and a phone has no room for more.
 *
 * Trasa: the route close up (height profile, where it is marked, three numbers), stretched so the step fills the
 * screen without scrolling. Ako pôjdete: the picked car park (price, walk, navigation). Zastávky: where the places
 * lie along the walk, the picked ones lit.
 */
import { useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { KindIcon } from "@/components/KindIcon";
import { feeLabel, parkingTitle } from "@/components/ParkingBlock";
import { poiLabel } from "@/lib/food";
import { formatDurationShort, formatWalk } from "@/lib/format";
import { haversineM } from "@/lib/geo";
import { useLang, useT } from "@/lib/i18n";
import { appleDriveUrl, googleMapsUrl, mapyUrl } from "@/lib/links";
import { focusOnMap } from "@/lib/mapFocus";
import { POI_COLOUR } from "@/lib/palette";
import { setHoveredPin } from "@/lib/pinHover";
import type { TripProfile } from "@/lib/tripProfile";
import { useTripStops } from "@/lib/tripStops";
import type { LatLng, ParkingLot, Poi } from "@/lib/types";
import { formatKm } from "@/lib/walkFacts";

/** Only from this width: the steps' column has room under the step (the same break as app/globals.css). */
const WIDE = "(min-width: 64rem)";

/** The most places the strip shows (picked ones always); how far apart (share of its width) two labels on one side must be; closer pins than GROUP_GAP share one. */
const MAX_SHOWN = 6;
const LABEL_GAP = 0.22;
const GROUP_GAP = 0.07;

const MARK_VAR: Record<string, string> = {
  red: "var(--trail-red)",
  blue: "var(--trail-blue)",
  green: "var(--trail-green)",
  yellow: "var(--trail-yellow)",
  black: "#1f2430",
};

/** A white card of the step's extras. */
function Card({ label, children, grow = false, fill }: { label: string; children: ReactNode; grow?: boolean; fill?: React.Ref<HTMLElement> }) {
  return (
    <section
      ref={fill}
      data-step-extra
      aria-label={label}
      className={`hidden flex-col gap-2.5 rounded-xl lg:order-last border border-[var(--border)] bg-[var(--card-bg)] p-4 lg:flex ${grow ? "min-h-[180px]" : ""}`}
    >
      {children}
    </section>
  );
}

/**
 * Stretches the element down to just above the step's bottom bar, so the step fills the screen (Peter, 23 Dec 2026:
 * 70-95 % of the height, no scrolling unless the step is a long list). Taller content keeps its own height.
 */
function useFillDown<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wide = window.matchMedia(WIDE);
    const fit = () => {
      delete el.dataset.tight;
      el.style.minHeight = "";
      if (!wide.matches || el.offsetParent === null) return;
      const root = getComputedStyle(document.documentElement);
      const foot = parseFloat(root.getPropertyValue("--plan-foot-h")) || 80;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const want = Math.floor(window.innerHeight - foot - 24 - top);
      if (want > 0) el.style.minHeight = `${want}px`;
      // Whatever the page keeps under the step (the start card, the room over the bottom bar) must not make it scroll.
      const over = () => document.documentElement.scrollHeight - window.innerHeight;
      if (want > 0 && over() > 0) el.style.minHeight = `${Math.max(0, want - over())}px`;
      // Still too tall for the window: the card drops its less needed rows ([data-optional]); past that, the page scrolls.
      if (over() > 0) el.dataset.tight = "";
    };
    fit();
    // What sits above or below it can change (a list folds open, the start card comes): measure again then.
    const ro = new ResizeObserver(fit);
    for (const sib of el.parentElement?.children ?? []) if (sib !== el) ro.observe(sib);
    const col = el.closest("[data-trip-col]");
    if (col) ro.observe(col);
    window.addEventListener("resize", fit);
    wide.addEventListener("change", fit);
    const mo = new MutationObserver(fit);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-plan-page"] });
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", fit);
      wide.removeEventListener("change", fit);
    };
  }, []);
  return ref;
}

/** Kilometres walked at each profile point (from the points' map positions; null on old data without them). */
function kmAlong(profile: TripProfile): number[] | null {
  const pts = profile.points;
  if (pts.some((p) => !p.pos)) return null;
  const km = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1].pos!;
    const b = pts[i].pos!;
    km.push(km[i - 1] + haversineM({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }) / 1000);
  }
  return km;
}

/** Kilometres at a share of the walking time, read off the profile. */
function kmAtShare(profile: TripProfile, km: number[], at: number): number {
  const pts = profile.points;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].at >= at) {
      const span = pts[i].at - pts[i - 1].at;
      const f = span > 0 ? (at - pts[i - 1].at) / span : 0;
      return km[i - 1] + (km[i] - km[i - 1]) * f;
    }
  }
  return km[km.length - 1];
}

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[10px] bg-[var(--page-sunk)] px-2.5 py-2">
      <span className="text-[11.5px] leading-tight text-[var(--muted)]">{label}</span>
      <span className="font-data text-[19px] leading-tight font-semibold">{children}</span>
    </div>
  );
}

/** The route step's card: the height profile over the whole walk, where it is marked, and three numbers. */
export function RouteCloseUp({ profile, ascentM, name }: { profile: TripProfile | null; ascentM: number; name: string }) {
  const t = useT();
  const lang = useLang();
  const fill = useFillDown<HTMLElement>();
  const shape = useMemo(() => {
    if (!profile || profile.points.length < 2) return null;
    const km = kmAlong(profile);
    const pts = profile.points;
    const total = km ? km[km.length - 1] : 0;
    const xs = pts.map((p, i) => (km && total > 0 ? km[i] / total : p.at));
    const eles = pts.map((p) => p.ele);
    const lo = Math.min(...eles);
    const hi = Math.max(...eles);
    // At least 60 m of height in the picture, so a flat walk doesn't look like a climb.
    const span = Math.max(60, hi - lo);
    const floor = lo - span * 0.08;
    const top = floor + span * 1.16;
    const y = (e: number) => 100 - ((e - floor) / (top - floor)) * 100;
    const line = pts.map((p, i) => `${(xs[i] * 1000).toFixed(1)},${y(p.ele).toFixed(2)}`).join(" ");
    // The marking strip: each stretch takes the colour of the point it leads to.
    const runs: { from: number; to: number; colour: string | null }[] = [];
    let marked = 0;
    for (let i = 1; i < pts.length; i++) {
      const c = pts[i].colour;
      const w = xs[i] - xs[i - 1];
      if (c) marked += w;
      const last = runs[runs.length - 1];
      if (last && last.colour === c) last.to = xs[i];
      else runs.push({ from: xs[i - 1], to: xs[i], colour: c });
    }
    const colours = [...new Set(pts.map((p) => p.colour).filter((c): c is NonNullable<typeof c> => !!c))];
    const ticks = km && total >= 1 ? Array.from({ length: Math.floor(total) + 1 }, (_, k) => k).filter((k) => k === 0 || total - k > 0.4 * Math.max(1, total / 6)) : [];
    const step = ticks.length > 7 ? Math.ceil(ticks.length / 6) : 1;
    return {
      line,
      runs,
      markedShare: marked,
      colours,
      total,
      ticks: ticks.filter((k) => k % step === 0),
      start: pts[0].ele,
      high: hi,
      goalX: xs[profile.goalIndex] ?? null,
      loop: profile.loop,
    };
  }, [profile]);
  if (!shape) return null;
  const pct = Math.round(shape.markedShare * 100);
  const colourWord: Record<string, string> = { red: t("červená"), blue: t("modrá"), green: t("zelená"), yellow: t("žltá"), black: t("čierna") };
  return (
    <Card label={t("Trasa zblízka")} grow fill={fill}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-extrabold">{t("{route} zblízka", { route: name })}</h3>
        <span className="font-data shrink-0 text-[13px] text-[var(--muted)]">
          {shape.loop ? t("okruh") : t("tam a späť")} · {formatKm(shape.total * 1000, lang)}
        </span>
      </div>
      {/* The picture grows with the card, so the step fills the screen. */}
      <div className="relative min-h-[56px] flex-1">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={t("Výškový profil: od {lo} do {hi} m", { lo: Math.round(Math.min(shape.start, shape.high)), hi: Math.round(shape.high) })} className="absolute inset-0 h-full w-full">
          <polygon points={`0,100 ${shape.line} 1000,100`} fill="var(--accent-soft)" />
          <polyline points={shape.line} fill="none" stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          {shape.goalX !== null && !shape.loop && (
            <line x1={shape.goalX * 1000} x2={shape.goalX * 1000} y1={0} y2={100} stroke="var(--muted)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
      </div>
      {shape.ticks.length > 1 && (
        <div data-optional className="font-data relative -mt-1 h-4 text-[11.5px] text-[var(--muted)]">
          {shape.ticks.map((k) => (
            <span key={k} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: `${(k / shape.total) * 100}%` }}>
              {k} km
            </span>
          ))}
          <span className="absolute right-0">{formatKm(shape.total * 1000, lang)}</span>
        </div>
      )}
      <svg viewBox="0 0 1000 6" preserveAspectRatio="none" role="img" aria-label={t("Značenie po trase")} className="h-1.5 w-full overflow-hidden rounded-[3px]">
        {shape.runs.map((r, i) => (
          <rect key={i} x={r.from * 1000} width={Math.max(2, (r.to - r.from) * 1000)} y={0} height={6} fill={r.colour ? MARK_VAR[r.colour] : "var(--border)"} />
        ))}
      </svg>
      <p data-optional className="-mt-1 text-[12.5px] leading-snug text-[var(--muted)]">
        {pct >= 99
          ? t("Celá trasa je značená: {colours}.", { colours: shape.colours.map((c) => colourWord[c]).join(", ") })
          : pct <= 0
            ? t("Trasa nemá známe značenie, ideste podľa mapy.")
            : t("Značených je {pct} % trasy: {colours}. Inde ideste podľa mapy.", { pct, colours: shape.colours.map((c) => colourWord[c]).join(", ") })}
      </p>
      <div className="grid grid-cols-3 gap-2">
        <Tile label={t("Štart")}>{Math.round(shape.start)} m</Tile>
        <Tile label={t("Najvyšší bod")}>{Math.round(shape.high)} m</Tile>
        <Tile label={t("Spolu hore")}>+{ascentM} m</Tile>
      </div>
    </Card>
  );
}

/** "Ako pôjdete" by car: the picked car park, its price and walk, and the hand-off to a navigation app. */
export function ParkingCloseUp({ parking, from, roadMin }: { parking: ParkingLot; from: LatLng | null; roadMin: number | null }) {
  const t = useT();
  const lang = useLang();
  const fee = feeLabel(parking, lang);
  const walkM = parking.join?.walk_m ?? parking.walk_m;
  const to = parking.location;
  const links = [
    { name: t("Google Mapy"), href: googleMapsUrl(to, from) },
    { name: t("Apple Mapy"), href: appleDriveUrl(to, from) },
    { name: "Mapy.com", href: mapyUrl(to, from) },
  ];
  return (
    <Card label={t("Vybrané parkovisko")}>
      <div className="flex items-center gap-2.5">
        <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[var(--accent)] text-[15px] font-extrabold text-[var(--accent-contrast)]">
          P
        </span>
        <div className="flex min-w-0 flex-col">
          <h3 className="truncate text-[15px] font-extrabold">{parkingTitle(parking.name, t)}</h3>
          <span className="text-[12px] text-[var(--muted)]">{t("Vybrané · zdroj OpenStreetMap")}</span>
        </div>
      </div>
      <div data-optional className="grid grid-cols-3 gap-2">
        {/* Unknown stays unknown: never "free" without the data (project rule). */}
        <Tile label={t("Cena")}>
          <span className={`font-sans text-[15px] font-bold ${fee ? "" : "text-[var(--muted)]"}`}>{fee ?? t("neuvedená")}</span>
        </Tile>
        <Tile label={parking.join ? t("Pešo k trase") : t("Pešo k štartu")}>
          <span className="font-sans text-[15px] font-bold">{walkM < 150 ? t("hneď pri ňom") : formatWalk(walkM, lang)}</span>
        </Tile>
        <Tile label={t("Autom")}>
          <span className={`font-sans text-[15px] font-bold ${roadMin === null ? "text-[var(--muted)]" : ""}`}>{roadMin === null ? t("zadajte štart") : formatDurationShort(roadMin)}</span>
        </Tile>
      </div>
      <span className="pt-1 text-[12.5px] font-bold text-[var(--muted)]">{t("Navigovať na parkovisko")}</span>
      <div className="grid grid-cols-3 gap-2">
        {links.map((l) => (
          <a key={l.name} href={l.href} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-center rounded-[10px] border border-[var(--border)] text-[14px] font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)]">
            {l.name} ↗
          </a>
        ))}
      </div>
    </Card>
  );
}

/** "Zastávky": the places on a line from start to end, where the walk passes them; picked ones lit. */
export function PlacesStrip({ profile, pois, slug }: { profile: TripProfile | null; pois: Poi[]; slug: string }) {
  const t = useT();
  const lang = useLang();
  const { stops } = useTripStops(slug);
  const picked = useMemo(() => new Set(stops.map((s) => s.id)), [stops]);
  const rows = useMemo(() => {
    if (!profile?.places?.length) return null;
    const km = kmAlong(profile);
    const total = km ? km[km.length - 1] : 0;
    const byId = new Map(pois.map((p) => [p.id, p]));
    const all = profile.places
      .map((pl) => {
        const poi = byId.get(pl.id);
        if (!poi) return null;
        // There and back the same way: shown where the walk passes it first.
        const x = km && total > 0 ? kmAtShare(profile, km, pl.out) / total : pl.out;
        return { poi, x, km: km ? kmAtShare(profile, km, pl.out) : null };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    // The picked places and the best known others, at most MAX_SHOWN: twenty pins on one line read as noise.
    const ranked = [...all].sort((a, b) => Number(picked.has(b.poi.id)) - Number(picked.has(a.poi.id)) || (b.poi.pop ?? 0) - (a.poi.pop ?? 0));
    const shown = ranked.slice(0, Math.max(MAX_SHOWN, all.filter((v) => picked.has(v.poi.id)).length)).sort((a, b) => a.x - b.x);
    // Places closer together than a pin's width share one pin ("Mašľa +2"); the picked one, or the best known, leads it.
    const groups: { lead: (typeof shown)[number]; more: (typeof shown)[number][]; x: number }[] = [];
    for (const v of shown) {
      const g = groups[groups.length - 1];
      if (g && v.x - g.x < GROUP_GAP) g.more.push(v);
      else groups.push({ lead: v, more: [], x: v.x });
    }
    for (const g of groups) {
      const members = [g.lead, ...g.more];
      const lead = members.find((m) => picked.has(m.poi.id)) ?? [...members].sort((a, b) => (b.poi.pop ?? 0) - (a.poi.pop ?? 0))[0];
      g.more = members.filter((m) => m !== lead);
      g.lead = lead;
    }
    // Labels go above or below the line, wherever the last label on that side is far enough away; else none (the pin keeps its name as a tooltip).
    const lastAt = { up: -1, down: -1 };
    const items = groups.map((g) => {
      const side = g.x - lastAt.up >= LABEL_GAP ? "up" : g.x - lastAt.down >= LABEL_GAP ? "down" : null;
      if (side) lastAt[side] = g.x;
      return { ...g.lead, x: g.x, more: g.more.map((m) => m.poi), side: side ?? (g.x - lastAt.up > g.x - lastAt.down ? "up" : "down"), label: side !== null };
    });
    const goalX = km && total > 0 ? km[profile.goalIndex] / total : profile.points[profile.goalIndex]?.at ?? 1;
    return { items, goalX, loop: profile.loop, total };
  }, [profile, pois, picked]);
  if (!rows || rows.items.length === 0) return null;
  // Labels alternate above and below the line, so names of places close together don't run into each other.
  return (
    <Card label={t("Kde sú miesta na trase")}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-extrabold">{t("Kde sú miesta na trase")}</h3>
        <span className="text-[12.5px] text-[var(--muted)]">{picked.size > 0 ? t("Vybrané sú modré") : t("Kliknutím ukážeme na mape")}</span>
      </div>
      <div className="relative mx-3 h-[112px]">
        <div className="absolute inset-x-0 top-[54px] h-1 rounded-full bg-[var(--border)]" />
        <span className="absolute top-[50px] -left-1.5 h-3 w-3 rounded-full bg-[var(--foreground)]" title={t("Štart")} />
        {!rows.loop && <span className="absolute top-[50px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-[var(--foreground)] bg-[var(--card-bg)]" style={{ left: `${rows.goalX * 100}%` }} title={t("Cieľ")} />}
        <span className="absolute top-[50px] -right-1.5 h-3 w-3 rounded-full bg-[var(--foreground)]" title={rows.loop ? t("Cieľ") : t("Späť na štarte")} />
        {rows.items.map(({ poi, x, km, side, label, more }) => {
          const on = picked.has(poi.id) || more.some((m) => picked.has(m.id));
          const name = poi.name || t(poiLabel(poi));
          const names = [name, ...more.map((m) => m.name || t(poiLabel(m)))].join(", ");
          const up = side === "up";
          // Near the ends the name hangs inwards, so it stays inside the card.
          const edge = x < 0.2 ? "items-start" : x > 0.8 ? "items-end" : "items-center";
          const shift = x < 0.2 ? "-13px" : x > 0.8 ? "calc(13px - 100%)" : "-50%";
          return (
            <button
              key={poi.id}
              type="button"
              onClick={() => focusOnMap({ id: `poi-${poi.id}`, location: poi.location, scope: "places" })}
              onMouseEnter={() => setHoveredPin(`poi-${poi.id}`)}
              onMouseLeave={() => setHoveredPin(null)}
              aria-label={`${names}${km !== null ? `, ${formatKm(km * 1000, lang)}` : ""}`}
              title={names}
              className={`group absolute flex gap-0.5 ${edge} ${up ? "top-0 flex-col-reverse" : "top-[66px] flex-col"}`}
              style={{ left: `${x * 100}%`, transform: `translateX(${shift})` }}
            >
              <span className={`relative rounded-[9px] ${on ? "ring-[3px] ring-[var(--accent)]" : ""}`}>
                <KindIcon kind={poi.kind} colour={POI_COLOUR[poi.kind]} size={26} />
                {more.length > 0 && (
                  <span className="font-data absolute -top-2 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--foreground)] px-1 text-[10px] leading-none font-semibold text-[var(--background)]">+{more.length}</span>
                )}
              </span>
              <span className={`max-w-[96px] truncate text-[11px] leading-tight group-hover:underline ${on ? "font-bold" : "text-[var(--muted)]"} ${label ? "" : "invisible"}`}>{name}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[12.5px] leading-snug text-[var(--muted)]">
        {rows.loop ? t("Okruh: štart a cieľ sú na koncoch čiary.") : t("Tam a späť: biely bod je cieľ, miesta sú tam, kde ich prejdete prvý raz.")}
      </p>
    </Card>
  );
}
