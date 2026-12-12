"use client";

/**
 * EXPERIMENT (preview only, Peter 12 Dec 2026): a place's trip turned round. 1) where to park round the place,
 * 2) every route from that car park, 3) the stops on the way, to pick a route that passes what you want to see,
 * 4) the day and the weather on the route's own page, with this car park already picked.
 * The model comes from lib/parkFirst.ts; the trip files are fetched here (they are static files or come from D1).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { TrailMap } from "@/components/TrailMapClient";
import type { MapMarker, MapTrack } from "@/components/TrailMap";
import { buildParkFirst, stopsOnAnyRoute } from "@/lib/parkFirst";
import type { PfModel, PfOption, PfPark, PfStop } from "@/lib/parkFirst";
import { formatDistance, formatDuration, POI_LABEL, GOAL_LABEL } from "@/lib/format";
import { GOAL_COLOUR, POI_COLOUR, ROUTE_COLOURS } from "@/lib/palette";
import { kindSvg } from "@/lib/kindIcons";
import { accusative } from "@/lib/slovakCase";
import type { BBox, LatLng } from "@/lib/types";
import type { DestinationKind, PoiKind, TripDetail } from "@/lib/tripSchema";

/** Kinds worth walking past, in the order the chips show them; food last. */
const STOP_ORDER: PoiKind[] = ["vyhliadka", "hrad", "chata", "pramen", "utulna", "ihrisko", "obcerstvenie"];
/** A stop this close to the goal is the goal itself. */
const AT_GOAL_M = 120;

async function loadTrip(slug: string): Promise<TripDetail | null> {
  try {
    const res = await fetch(`/data/trips/${encodeURIComponent(slug)}.json`);
    return res.ok ? ((await res.json()) as TripDetail) : null;
  } catch {
    return null;
  }
}

/** A box with the goal in its middle, wide enough for every point given (the map's centre is the place, Peter 12 Dec). */
function aroundGoal(goal: LatLng, points: LatLng[], padM = 150): BBox {
  let dLat = 0.0036;
  let dLon = 0.0054;
  for (const p of points) {
    dLat = Math.max(dLat, Math.abs(p.lat - goal.lat));
    dLon = Math.max(dLon, Math.abs(p.lon - goal.lon));
  }
  dLat += padM / 111000;
  dLon += padM / 74000;
  return { sw: { lat: goal.lat - dLat, lon: goal.lon - dLon }, ne: { lat: goal.lat + dLat, lon: goal.lon + dLon } };
}

function boxOf(points: LatLng[], padM = 120): BBox | null {
  if (points.length === 0) return null;
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const dLat = padM / 111000;
  const dLon = padM / 74000;
  return { sw: { lat: Math.min(...lats) - dLat, lon: Math.min(...lons) - dLon }, ne: { lat: Math.max(...lats) + dLat, lon: Math.max(...lons) + dLon } };
}

/** Every 4th point of each line plus the extra points: enough to frame them. */
const pts = (lines: [number, number][][], extra: LatLng[] = []): LatLng[] => [
  ...lines.flatMap((l) => l.filter((_, i) => i % 4 === 0 || i === l.length - 1).map(([lat, lon]) => ({ lat, lon }))),
  ...extra,
];

function near(a: LatLng, b: LatLng) {
  const dy = (a.lat - b.lat) * 111000;
  const dx = (a.lon - b.lon) * 74000;
  return Math.hypot(dx, dy);
}

/** "Okruh cez Posed a Kamzík" / "Tam a späť cez Skautskú besiedku": the walk's shape and its best stops. */
function routeTitle(o: PfOption, stops: Map<string, PfStop>, goal: LatLng): string {
  const names = o.stops
    .map((id) => stops.get(id))
    .filter((s): s is PfStop => !!s && s.kind !== "obcerstvenie" && near(s.location, goal) > AT_GOAL_M)
    .sort((a, b) => STOP_ORDER.indexOf(a.kind) - STOP_ORDER.indexOf(b.kind))
    .map((s) => s.name)
    .filter((n, i, all) => all.indexOf(n) === i);
  // Two names only when they stay short; one long name alone.
  const picked = names.length > 1 && names[0].length + names[1].length <= 30 ? names.slice(0, 2) : names.slice(0, 1);
  const shape = o.loop ? "Okruh" : "Tam a späť";
  if (!picked.length) return shape;
  // "cez Kamzík a Posed" where the case is sure (lib/slovakCase.ts), else the names as they are after a dot.
  const acc = picked.map((n) => accusative(n));
  return acc.every((a) => a.confident && a.prep === "na") ? `${shape} cez ${acc.map((a) => a.text).join(" a ")}` : `${shape} · ${picked.join(", ")}`;
}

/** Titles for one car park's routes, told apart when two come out the same ("Kratší okruh…", "Dlhší okruh…"). */
function titlesFor(options: PfOption[], stops: Map<string, PfStop>, goal: LatLng): Map<string, string> {
  const base = new Map(options.map((o) => [o.key, routeTitle(o, stops, goal)]));
  const groups = new Map<string, PfOption[]>();
  for (const o of options) groups.set(base.get(o.key)!, [...(groups.get(base.get(o.key)!) ?? []), o]);
  const out = new Map<string, string>();
  for (const [title, group] of groups) {
    if (group.length === 1) out.set(group[0].key, title);
    else {
      const byLen = [...group].sort((a, b) => a.min - b.min);
      const lower = title.charAt(0).toLowerCase() + title.slice(1);
      byLen.forEach((o, i) => {
        const word = i === 0 ? "Kratší" : i === byLen.length - 1 ? "Dlhší" : "Stredný";
        // "Tam a späť" has no gender to agree with: say it by length instead.
        out.set(o.key, o.loop ? `${word} ${lower}` : `${title} (${formatDuration(o.min)})`);
      });
    }
  }
  return out;
}

function feeWord(fee: boolean | null) {
  return fee === false ? "zadarmo" : fee === true ? "platené" : "poplatok nevieme";
}

function Icon({ svg, colour, size = 26 }: { svg: string; colour: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full text-white"
      style={{ background: colour, width: size, height: size }}
      // Constant markup from lib/kindIcons.ts, no user data.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function StepPills({ step }: { step: 1 | 2 | 3 }) {
  const items = ["Parkovisko", "Trasa", "Deň"];
  return (
    <ol className="flex items-center gap-1.5 text-[12.5px] font-semibold" aria-label="Kroky">
      {items.map((label, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        const on = n === step;
        const done = n < step;
        return (
          <li key={label} className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${on ? "bg-[var(--accent)] text-[var(--accent-contrast)]" : done ? "bg-[var(--accent-soft)] text-[var(--foreground)]" : "bg-[var(--neutral-bg)] text-[var(--muted)]"}`}
              aria-current={on ? "step" : undefined}
            >
              <span className="tabular-nums">{done ? "✓" : n}</span> {label}
            </span>
            {i < items.length - 1 && <span aria-hidden className="text-[var(--muted)]">›</span>}
          </li>
        );
      })}
    </ol>
  );
}

function ParkCard({ park, n, onPick }: { park: PfPark; n: number; onPick: () => void }) {
  const mins = park.options.map((o) => o.min);
  const lo = Math.min(...mins);
  const hi = Math.max(...mins);
  const loops = park.options.filter((o) => o.loop).length;
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex w-full items-center gap-3 rounded-[var(--radius-card)] border border-[var(--card-edge)] bg-[var(--card-bg)] p-3 text-left shadow-[var(--shadow-card)] active:scale-[.99]"
    >
      <span className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#1769d1] text-lg font-extrabold text-white">
        P<span className="absolute -right-1.5 -bottom-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--card-bg)] bg-[var(--foreground)] px-1 text-[11px] text-[var(--background)]">{n}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-bold">{park.name}</span>
        <span className="text-[13px] text-[var(--muted)]">
          {formatDistance(park.goalM)} od cieľa, {park.side} · {feeWord(park.fee)}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
          <span className="flex -space-x-1">
            {park.options.slice(0, 5).map((o, i) => (
              <span key={o.key} aria-hidden className="h-3 w-3 rounded-full border-2 border-[var(--card-bg)]" style={{ background: ROUTE_COLOURS[i % ROUTE_COLOURS.length] }} />
            ))}
          </span>
          {park.options.length === 1 ? "1 trasa" : `${park.options.length} ${park.options.length < 5 ? "trasy" : "trás"}`} · {lo === hi ? formatDuration(lo) : `${formatDuration(lo)} – ${formatDuration(hi)}`}
          {loops > 0 && <span className="rounded-full bg-[var(--ok-bg)] px-1.5 py-px text-[11.5px] text-[var(--ok)]">{loops === 1 ? "okruh" : `${loops} okruhy`}</span>}
        </span>
      </span>
      <span aria-hidden className="text-xl text-[var(--muted)]">›</span>
    </button>
  );
}

function StopChip({ stop, on, onToggle }: { stop: PfStop; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      className={`flex shrink-0 items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-[13px] font-semibold ${on ? "border-transparent text-white" : "border-[var(--border)] bg-[var(--card-bg)]"}`}
      style={on ? { background: POI_COLOUR[stop.kind] } : undefined}
    >
      <Icon svg={kindSvg(stop.kind, 14)} colour={on ? "rgba(255,255,255,.25)" : POI_COLOUR[stop.kind]} size={22} />
      <span className="max-w-[160px] truncate">{stop.name}</span>
      {on && <span aria-hidden>✓</span>}
    </button>
  );
}

function RouteCard({
  o,
  colour,
  title,
  stops,
  wanted,
  picked,
  onPick,
  onPlan,
}: {
  o: PfOption;
  colour: string;
  title: string;
  stops: Map<string, PfStop>;
  wanted: Set<string>;
  picked: boolean;
  onPick: () => void;
  onPlan: () => void;
}) {
  // Sights first, food last; the ones you asked for before all.
  const passing = o.stops
    .map((id) => stops.get(id))
    .filter((s): s is PfStop => !!s)
    .sort((a, b) => Number(wanted.has(b.id)) - Number(wanted.has(a.id)) || STOP_ORDER.indexOf(a.kind) - STOP_ORDER.indexOf(b.kind));
  const hits = passing.filter((s) => wanted.has(s.id)).length;
  const misses = wanted.size - hits;
  return (
    <div
      className={`overflow-hidden rounded-[var(--radius-card)] border bg-[var(--card-bg)] shadow-[var(--shadow-card)] ${picked ? "border-transparent ring-2" : "border-[var(--card-edge)]"} ${wanted.size > 0 && misses > 0 && !picked ? "opacity-70" : ""}`}
      style={picked ? ({ "--tw-ring-color": colour } as React.CSSProperties) : undefined}
    >
      <button type="button" onClick={onPick} aria-expanded={picked} className="flex w-full gap-3 p-3 text-left">
        <span aria-hidden className="mt-1 w-1.5 shrink-0 self-stretch rounded-full" style={{ background: colour }} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-bold leading-snug">{title}</span>
          <span className="text-[13.5px] tabular-nums">
            <b>{o.partial ? "≈ " : ""}{formatDuration(o.min)}</b> · {formatDistance(o.m)} · +{o.ascentM} m
            <span className="text-[var(--muted)]"> · {o.loop ? "okruh, iná cesta späť" : "rovnakou cestou späť"}</span>
          </span>
          {o.approachM > 60 && <span className="text-[12.5px] text-[var(--muted)]">Od auta {formatDistance(o.approachM)} k chodníku{o.partial ? ", pripojíte sa cestou hore" : ""}</span>}
          {passing.length > 0 && (
            <span className="mt-0.5 flex flex-wrap gap-1">
              {passing.slice(0, 6).map((s) => (
                <span
                  key={s.id}
                  title={s.name}
                  className={`inline-flex items-center gap-1 rounded-full py-0.5 pr-2 pl-0.5 text-[11.5px] font-semibold ${wanted.has(s.id) ? "text-white" : "bg-[var(--neutral-bg)]"}`}
                  style={wanted.has(s.id) ? { background: POI_COLOUR[s.kind] } : undefined}
                >
                  <Icon svg={kindSvg(s.kind, 11)} colour={wanted.has(s.id) ? "rgba(255,255,255,.25)" : POI_COLOUR[s.kind]} size={17} />
                  <span className="max-w-[110px] truncate">{s.name}</span>
                </span>
              ))}
              {passing.length > 6 && <span className="text-[11.5px] text-[var(--muted)]">+{passing.length - 6}</span>}
            </span>
          )}
          {wanted.size > 0 && (
            <span className={`text-[12.5px] font-semibold ${misses === 0 ? "text-[var(--ok)]" : "text-[var(--muted)]"}`}>
              {misses === 0 ? "Prejde okolo všetkého, čo ste vybrali" : `Prejde okolo ${hits} z ${wanted.size} vybraných`}
            </span>
          )}
          <span className="text-[11.5px] text-[var(--muted)]">Na stránke trasy: „{o.label}“</span>
        </span>
      </button>
      {picked && (
        <div className="flex flex-col gap-2 border-t border-[var(--border)] p-3">
          <button
            type="button"
            onClick={onPlan}
            className="flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-4 py-3 text-[15px] font-bold text-[var(--accent-contrast)]"
          >
            Ďalej: deň a počasie <span aria-hidden>→</span>
          </button>
          {o.parkIndex === null && <p className="text-[12px] text-[var(--muted)]">Stránka trasy toto parkovisko zatiaľ nepozná: ukáže svoje najbližšie.</p>}
        </div>
      )}
    </div>
  );
}

export function ParkFirst({ slug }: { slug: string }) {
  const [model, setModel] = useState<PfModel | null>(null);
  const [failed, setFailed] = useState(false);
  const [parkId, setParkId] = useState<string | null>(null);
  const [noCarOpen, setNoCarOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [wanted, setWanted] = useState<Set<string>>(new Set());
  const [allStops, setAllStops] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  // A new step starts at the top of its list.
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [parkId, noCarOpen]);

  useEffect(() => {
    let live = true;
    (async () => {
      const first = await loadTrip(slug);
      if (!first) return live && setFailed(true);
      // A route page's file: its place's main file holds the route list.
      const main = first.variant_of ? ((await loadTrip(first.variant_of)) ?? first) : first;
      const slugs = (main.routes ?? []).map((r) => r.slug);
      const files = slugs.length ? (await Promise.all(slugs.map((s) => (s === main.slug ? Promise.resolve(main) : loadTrip(s))))).filter((f): f is TripDetail => !!f) : [main];
      if (live) setModel(buildParkFirst(main, files));
    })();
    return () => {
      live = false;
    };
  }, [slug]);

  // The phone's back button walks the steps back, like the on-page back links.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const s = (e.state ?? {}) as { pfPark?: string | null; pfNoCar?: boolean };
      setParkId(s.pfPark ?? null);
      setNoCarOpen(!!s.pfNoCar);
      setPicked(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const stopsById = useMemo(() => new Map((model?.stops ?? []).map((s) => [s.id, s])), [model]);
  const park = model?.parks.find((p) => p.id === parkId) ?? null;
  const options: PfOption[] = useMemo(() => (park ? park.options : noCarOpen ? (model?.noCar ?? []) : []), [park, noCarOpen, model]);
  const step: 1 | 2 = park || noCarOpen ? 2 : 1;
  const goal = model?.goal.location ?? null;

  // Colours stay with a route while the list re-sorts.
  const colourOf = useMemo(() => new Map(options.map((o, i) => [o.key, ROUTE_COLOURS[i % ROUTE_COLOURS.length]])), [options]);
  const titles = useMemo(() => (goal ? titlesFor(options, stopsById, goal) : new Map<string, string>()), [options, stopsById, goal]);
  const sorted = useMemo(() => {
    const score = (o: PfOption) => o.stops.filter((id) => wanted.has(id)).length;
    return [...options].sort((a, b) => score(b) - score(a) || a.min - b.min);
  }, [options, wanted]);

  // The stops these routes pass (goal excepted), best kinds first; food folded behind "všetky".
  const offered = useMemo(() => {
    if (!model || !goal) return [];
    const on = new Set(options.flatMap((o) => o.stops));
    return model.stops
      .filter((s) => on.has(s.id) && near(s.location, goal) > AT_GOAL_M)
      .sort((a, b) => STOP_ORDER.indexOf(a.kind) - STOP_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name, "sk"));
  }, [model, options, goal]);
  const shownStops = allStops ? offered : offered.filter((s) => s.kind !== "obcerstvenie").slice(0, 10);

  const pickPark = (id: string | null, noCar = false) => {
    setParkId(id);
    setNoCarOpen(noCar);
    setPicked(null);
    window.history.pushState({ ...(window.history.state ?? {}), pfPark: id, pfNoCar: noCar }, "");
  };

  const plan = (o: PfOption) => {
    // The route's page reads the picked car park from here (components/TripAccess.tsx, PARKING_KEY).
    if (o.parkIndex !== null) {
      try {
        const all = JSON.parse(sessionStorage.getItem("turuj-parking") ?? "{}") as Record<string, number>;
        sessionStorage.setItem("turuj-parking", JSON.stringify({ ...all, [o.slug]: o.parkIndex }));
      } catch {
        // Storage blocked: the page takes its own car park.
      }
    }
    router.push(`/trasa/${o.slug}#kedy`);
  };

  // ---- the map ----
  const tracks: MapTrack[] = useMemo(() => {
    if (!model) return [];
    if (step === 1) {
      // Every route once, quiet: what the car parks lead to.
      const seen = new Set<string>();
      const lines: MapTrack[] = [];
      for (const o of [...model.parks.flatMap((p) => p.options), ...model.noCar]) {
        if (seen.has(o.slug)) continue;
        seen.add(o.slug);
        lines.push({ slug: o.key, points: o.line, color: "#6b7a93", state: "normal" });
      }
      return lines;
    }
    return options
      .map((o) => ({
        slug: o.key,
        points: o.line,
        color: colourOf.get(o.key) ?? "#1769d1",
        state: (picked ? (o.key === picked ? "selected" : "dimmed") : "normal") as MapTrack["state"],
        arrows: picked === o.key,
      }))
      .sort((a, b) => (a.state === "selected" ? 1 : 0) - (b.state === "selected" ? 1 : 0));
  }, [model, step, options, picked, colourOf]);

  const markers: MapMarker[] = useMemo(() => {
    if (!model || !goal) return [];
    const kind = model.goal.kind as DestinationKind;
    const out: MapMarker[] = [];
    if (step === 1) {
      model.parks.forEach((p, i) =>
        out.push({ id: `pk-${p.id}`, kind: "parking", location: p.location, title: p.name, label: String(i + 1), lines: [`${p.options.length} trás · ${feeWord(p.fee)}`], onClick: () => pickPark(p.id) })
      );
    } else {
      if (park) out.push({ id: `pk-${park.id}`, kind: "parking", location: park.location, title: park.name, active: true, label: park.name });
      const pickedOpt = options.find((o) => o.key === picked);
      const lit = new Set(pickedOpt ? pickedOpt.stops : options.flatMap((o) => o.stops));
      for (const s of offered) {
        if (s.kind === "obcerstvenie" && !wanted.has(s.id) && !allStops) continue;
        out.push({
          id: `st-${s.id}`,
          kind: "poi",
          location: s.location,
          title: s.name,
          lines: [POI_LABEL[s.kind]],
          colour: POI_COLOUR[s.kind],
          icon: kindSvg(s.kind, 14),
          active: wanted.has(s.id),
          dimmed: !lit.has(s.id) && !wanted.has(s.id),
          action: { label: wanted.has(s.id) ? "Nechcem tadiaľ" : "Chcem ísť okolo", onClick: () => toggle(s.id) },
        });
      }
    }
    out.push({ id: "goal", kind: "goal", location: goal, title: model.goal.name, lines: [`Cieľ výletu · ${GOAL_LABEL[kind] ?? ""}`], colour: GOAL_COLOUR[kind], icon: kindSvg(kind, 16), active: true });
    return out;
  }, [model, goal, step, park, options, picked, offered, wanted, allStops]);

  const bounds = useMemo(() => {
    if (!model || !goal) return null;
    if (step === 1) {
      // The goal and every car park, with the routes' nearer half: the place in the middle, the car parks round it.
      return aroundGoal(goal, model.parks.map((p) => p.location), 200);
    }
    const sel = options.find((o) => o.key === picked);
    if (sel) return boxOf(pts([sel.line], park ? [park.location] : []), 80);
    // All routes from here: the place in the middle, the car park and the routes round it.
    return aroundGoal(goal, pts(options.map((o) => o.line), park ? [park.location] : []), 20);
  }, [model, goal, step, options, picked, park]);

  function toggle(id: string) {
    setWanted((w) => {
      const n = new Set(w);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  if (failed)
    return (
      <p className="p-6">
        Výlet sa nepodarilo načítať. <Link href={`/trasa/${slug}`}>Otvoriť klasickú stránku</Link>
      </p>
    );

  const anyStops = model ? stopsOnAnyRoute(model).size : 0;

  return (
    // A screen of its own on a phone: the header, the map, then the list scrolling in its box. The page itself never
    // scrolls, so the top bar never slides over the map, and nothing on the map is covered (Peter 12 Dec, point 1).
    <main className="grid h-dvh grid-cols-1 grid-rows-[auto_minmax(220px,38dvh)_1fr] overflow-hidden bg-[var(--page-sunk)] lg:grid-cols-[440px_1fr] lg:grid-rows-[auto_1fr]">
      <header className="flex flex-col gap-1.5 border-b border-[var(--border)] bg-[var(--card-bg)] px-4 pt-[calc(.6rem+env(safe-area-inset-top))] pr-[112px] pb-3 lg:col-start-1 lg:row-start-1 lg:pr-4">
        <div className="flex items-center gap-2">
          <Link href={`/trasa/${slug}`} className="text-[13px] font-semibold text-[var(--accent)] no-underline">
            ← Klasická stránka
          </Link>
          <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[10.5px] font-bold tracking-wide text-[var(--warn)] uppercase">Skúška</span>
        </div>
        <h1 className="truncate font-[family-name:var(--font-display)] text-[22px] leading-tight font-extrabold">{model?.goal.name ?? "…"}</h1>
        <StepPills step={step} />
      </header>

      <div className="relative min-h-0 bg-[var(--border)] lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {model && <TrailMap tracks={tracks} markers={markers} bounds={bounds} refit={`${step}-${parkId}-${picked}`} onSelectTrail={(k) => step === 2 && setPicked(k === picked ? null : k)} ariaLabel={`Mapa: ${model.goal.name}`} className="h-full w-full" />}
      </div>

      <div ref={listRef} className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] lg:col-start-1 lg:row-start-2">
        {!model && (
          <div className="flex flex-col gap-3" aria-busy>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[84px] animate-pulse rounded-[var(--radius-card)] bg-[var(--border)]" />
            ))}
          </div>
        )}

        {model && step === 1 && (
          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-lg font-bold">Kde zaparkujete?</h2>
              <p className="text-[14px] text-[var(--muted)]">
                {model.parks.length} {model.parks.length === 1 ? "miesto" : model.parks.length < 5 ? "miesta" : "miest"} okolo cieľa, odkiaľ vedie aspoň jedna trasa. Vyberte jedno a uvidíte všetky trasy z neho.
              </p>
            </div>
            {model.parks.map((p, i) => (
              <ParkCard key={p.id} park={p} n={i + 1} onPick={() => pickPark(p.id)} />
            ))}
            {model.noCar.length > 0 && (
              <button
                type="button"
                onClick={() => pickPark(null, true)}
                className="flex w-full items-center gap-3 rounded-[var(--radius-card)] border border-dashed border-[var(--border)] p-3 text-left"
              >
                <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--neutral-bg)] text-lg">🚌</span>
                <span className="flex flex-1 flex-col">
                  <span className="font-bold">Bez auta</span>
                  <span className="text-[13px] text-[var(--muted)]">
                    {model.noCar.length} {model.noCar.length === 1 ? "trasa" : "trasy"} zo zastávky, pri ktorej nepoznáme parkovisko ({[...new Set(model.noCar.map((o) => o.startName))].join(", ")})
                  </span>
                </span>
                <span aria-hidden className="text-xl text-[var(--muted)]">›</span>
              </button>
            )}
            {anyStops > 0 && <p className="text-[13px] text-[var(--muted)]">V ďalšom kroku si vyberiete aj, okolo čoho chcete ísť: {anyStops} zastávok na trasách (vyhliadky, pramene, chaty…).</p>}
          </section>
        )}

        {model && step === 2 && (
          <section className="flex flex-col gap-3">
            <button type="button" onClick={() => window.history.back()} className="w-fit text-[14px] font-semibold text-[var(--accent)]">
              ← Iné parkovisko
            </button>
            <div>
              <h2 className="text-lg font-bold">{park ? `Trasy z: ${park.name}` : "Trasy bez auta"}</h2>
              {park && (
                <p className="text-[14px] text-[var(--muted)]">
                  {formatDistance(park.goalM)} od cieľa, {park.side} · {feeWord(park.fee)} · {options.length} {options.length === 1 ? "trasa" : options.length < 5 ? "trasy" : "trás"}
                </p>
              )}
            </div>

            {offered.length > 0 && (
              <div className="flex flex-col gap-2 rounded-[var(--radius-card)] bg-[var(--card-bg)] p-3 shadow-[var(--shadow-card)]">
                <h3 className="text-[15px] font-bold">Okolo čoho chcete ísť?</h3>
                <p className="-mt-1 text-[13px] text-[var(--muted)]">Ťuknite na zastávky (aj na mape): trasy, ktoré okolo nich idú, sa posunú hore.</p>
                <div className="flex flex-wrap gap-1.5">
                  {shownStops.map((s) => (
                    <StopChip key={s.id} stop={s} on={wanted.has(s.id)} onToggle={() => toggle(s.id)} />
                  ))}
                </div>
                {offered.length > shownStops.length && (
                  <button type="button" onClick={() => setAllStops(true)} className="w-fit text-[13px] font-semibold text-[var(--accent)]">
                    Všetky zastávky vrátane jedla ({offered.length})
                  </button>
                )}
                {wanted.size > 0 && (
                  <button type="button" onClick={() => setWanted(new Set())} className="w-fit text-[13px] text-[var(--muted)] underline">
                    Zrušiť výber
                  </button>
                )}
              </div>
            )}

            <h3 className="mt-1 text-[15px] font-bold">Vyberte trasu</h3>
            {sorted.map((o) => (
              <RouteCard
                key={o.key}
                o={o}
                colour={colourOf.get(o.key) ?? "#1769d1"}
                title={titles.get(o.key) ?? o.label}
                stops={stopsById}
                wanted={wanted}
                picked={picked === o.key}
                onPick={() => setPicked(picked === o.key ? null : o.key)}
                onPlan={() => plan(o)}
              />
            ))}
            <p className="text-[12.5px] text-[var(--muted)]">Okruh môžete začať z ktoréhokoľvek parkoviska na ňom: trasa je rovnaká, len začína tu. Pri trasách „≈“ sa pripojíte cestou hore, čas je odhad.</p>
          </section>
        )}
      </div>
    </main>
  );
}
