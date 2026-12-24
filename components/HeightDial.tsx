"use client";

import { useId, useMemo, useState } from "react";
import { useLang, useT } from "@/lib/i18n";
import { formatDuration } from "@/lib/format";
import { LAND, seasonDetails, seasonOf, seeded } from "@/lib/season";
import { UNMARKED_COLOUR } from "@/lib/dayClock";
import { UI_ICON } from "@/lib/uiIcons";

/**
 * The custom route's height picture (Peter, 23 Dec 2026): the sun dial's look (sky, far ridge, the land of the season,
 * the walk in its trail colours) without a sun or clock. The ground is filled straight down from the walk, so it never
 * opens a gap where the walk goes down. The numbered points show when you reach them; dragging reads out the height.
 */
export interface HeightDialPoint {
  /** Metres along the walk. */
  d: number;
  /** Minutes from the start. */
  min: number;
  name: string;
}

interface Props {
  /** [metres along, height] */
  profile: [number, number][];
  len: number;
  /** Walking minutes of the whole walk. */
  min: number;
  /** Marked stretches by distance, in their sign colour. */
  marks: { from: number; to: number; colour: string }[];
  points: HeightDialPoint[];
  /** The colour of the numbered pins (the custom route's own). */
  ink: string;
}

const W = 360;
const H = 150;
const TOP = 24;
const BASE = 128;
const SKY: [string, string] = ["#a9cbef", "#f3eedf"];

const km = (m: number, lang: string) => (Math.round(m / 100) / 10).toLocaleString(lang === "en" ? "en-GB" : "sk-SK");

export function HeightDial({ profile, len, min, marks, points, ink }: Props) {
  const t = useT();
  const lang = useLang();
  const id = useId().replace(/:/g, "");
  const season = seasonOf(new Date());
  const land = LAND[season];
  const L = len || 1;
  const scene = useMemo(() => {
    const zs = profile.map((p) => p[1]);
    const lo = Math.min(...zs);
    const hi = Math.max(...zs);
    const span = Math.max(hi - lo, 60);
    const x = (d: number) => 8 + (d / L) * (W - 16);
    const y = (z: number) => BASE - 8 - ((z - lo) / span) * (BASE - TOP - 24);
    const pts = profile.map(([d, z]) => [x(d), y(z)] as [number, number]);
    const line = pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
    // The ground: straight down from every point of the walk to the bottom, so it follows every descent.
    const ground = `M0,${H} L0,${pts[0][1].toFixed(1)} L${line.replace(/ /g, " L")} L${W},${pts[pts.length - 1][1].toFixed(1)} L${W},${H} Z`;
    // A far ridge behind: the walk's shape, smoothed and lifted, faint.
    const ridge =
      `M0,${BASE} ` +
      pts
        .filter((_, i) => i % 3 === 0)
        .map(([a, b], i) => `L${a.toFixed(1)},${(b - 18 - 8 * Math.sin(i * 1.7)).toFixed(1)}`)
        .join(" ") +
      ` L${W},${BASE} Z`;
    const r = seeded(Math.round(hi * 7 + L));
    const spots = Array.from({ length: 12 }, (_, i) => {
      const d = ((i + 0.5) / 12) * L;
      const k = Math.min(profile.length - 1, profile.findIndex((p) => p[0] >= d));
      return [x(profile[Math.max(0, k)][0]) + (r() - 0.5) * 10, y(profile[Math.max(0, k)][1]) + 14 + r() * 8] as [number, number];
    });
    const deco = seasonDetails(season, r, (i) => spots[i], spots.length);
    const heightAt = (d: number) => {
      const k = profile.findIndex((p) => p[0] >= d);
      if (k <= 0) return profile[0][1];
      const [d0, z0] = profile[k - 1];
      const [d1, z1] = profile[k];
      return z0 + ((z1 - z0) * (d - d0)) / Math.max(1, d1 - d0);
    };
    const runs = marks.map((m) => {
      const seg = profile.filter((p) => p[0] >= m.from && p[0] <= m.to);
      return { colour: m.colour, pts: [[x(m.from), y(heightAt(m.from))], ...seg.map(([d, z]) => [x(d), y(z)]), [x(m.to), y(heightAt(m.to))]] as [number, number][] };
    });
    let top = 0;
    profile.forEach((p, i) => {
      if (p[1] > profile[top][1]) top = i;
    });
    return { lo, hi, x, y, line, ground, ridge, deco, runs, heightAt, topD: profile[top][0] };
  }, [profile, L, marks, season]);

  const [at, setAt] = useState<number | null>(null);
  const d = at ?? scene.topD;
  const z = Math.round(scene.heightAt(d));
  const wx = scene.x(d);
  const wy = scene.y(z);
  const near = points.find((p) => Math.abs(p.d - d) < L * 0.03);
  const pick = (clientX: number, el: SVGSVGElement) => {
    const box = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, ((clientX - box.left) / box.width) * W - 8) / (W - 16));
    setAt(f * L);
  };
  const minAt = Math.round((min * d) / L / 5) * 5;

  return (
    <div className="flex flex-col">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="slider"
        aria-label={t("Výškový profil trasy")}
        aria-valuemin={Math.round(scene.lo)}
        aria-valuemax={Math.round(scene.hi)}
        aria-valuenow={z}
        aria-valuetext={t("{m} m n. m., po {km} km", { m: z, km: km(d, lang) })}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e.clientX, e.currentTarget);
        }}
        onPointerMove={(e) => {
          if (e.buttons || e.pointerType === "mouse") pick(e.clientX, e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          setAt(Math.min(L, Math.max(0, d + (e.key === "ArrowRight" ? 1 : -1) * L * 0.02)));
        }}
      >
        <defs>
          <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={SKY[0]} />
            <stop offset="1" stopColor={SKY[1]} />
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={W} height={H} fill={`url(#${id}sky)`} />
        <path d={scene.ridge} fill="#6d7fa6" opacity={0.18} />
        <path d={scene.ground} fill={land.hill} />
        <g dangerouslySetInnerHTML={{ __html: scene.deco }} />
        {/* The walk: a white edge, unmarked grey, then the marked stretches in their colours. */}
        <polyline points={scene.line} fill="none" stroke="#fff" strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" />
        <polyline points={scene.line} fill="none" stroke={UNMARKED_COLOUR} strokeWidth={2.8} strokeLinejoin="round" strokeLinecap="round" />
        {scene.runs.map((r, i) => (
          <polyline key={i} points={r.pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ")} fill="none" stroke={r.colour} strokeWidth={3.2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {/* The points you picked, numbered, with when you get there. */}
        {points.map((p, n) => {
          const px = scene.x(p.d);
          const py = scene.y(scene.heightAt(p.d));
          return (
            <g key={n} transform={`translate(${px.toFixed(1)} ${py.toFixed(1)})`}>
              <line x1={0} x2={0} y1={-6} y2={-16} stroke={ink} strokeWidth={1.4} />
              <circle cy={-24} r={8.5} fill={ink} stroke="#fff" strokeWidth={1.6} />
              <text y={-20.5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#fff">
                {n + 1}
              </text>
              <text y={-36} textAnchor="middle" fontSize={10} fontWeight={700} fill="#14233b" stroke="#fff" strokeWidth={3} paintOrder="stroke" className="font-data">
                {formatDuration(p.min)}
              </text>
            </g>
          );
        })}
        {/* The walker where you point, and the height there. */}
        <line x1={wx} x2={wx} y1={TOP - 6} y2={H} stroke="#14233b" strokeWidth={1} opacity={0.35} />
        <g transform={`translate(${(wx - 9).toFixed(1)} ${(wy - 20).toFixed(1)}) scale(.75)`} style={{ color: "#1769d1" }} dangerouslySetInnerHTML={{ __html: UI_ICON.walker }} />
        {/* The height readout in the corner, clear of the points' times. */}
        <g transform="translate(6 6)">
          <rect x={0} y={0} width={68} height={22} rx={11} fill="#fff" opacity={0.94} />
          <text x={34} y={16} textAnchor="middle" fontSize={15} fontWeight={800} fill="#14233b" className="font-data">
            {z} m
          </text>
        </g>
      </svg>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 pt-1.5 text-[13px] text-[var(--muted)]">
        <span className="min-w-0">
          {near ? <strong className="text-[var(--foreground)]">{near.name}</strong> : t("po {km} km", { km: km(d, lang) })}
          {" · "}
          {t("asi {t} od štartu", { t: formatDuration(minAt) })}
        </span>
        <span className="shrink-0">{t("najnižšie {lo} m · najvyššie {hi} m", { lo: Math.round(scene.lo), hi: Math.round(scene.hi) })}</span>
      </p>
    </div>
  );
}
