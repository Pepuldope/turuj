import { GOAL_COLOUR } from "@/lib/palette";
import type { TripSummary } from "@/lib/tripSchema";

type Ring = [number, number][];

/**
 * A drawn map of a hub (C250): Slovakia's outline, the region shaded, every trip as a dot in its kind's
 * colour and the best known named. Static SVG made at build time, so it costs nothing on the phone.
 */
export function HubMap({ border, area, trips, named, focus }: { border: Ring; area: Ring | null; trips: TripSummary[]; named: TripSummary[]; focus: [number, number, number, number] }) {
  // Equirectangular with the latitude squeeze of central Slovakia, cos(48.7°).
  const K = 0.66;
  const pad = 0.12;
  let [w0, s0, e0, n0] = focus;
  const dx = (e0 - w0) * pad + 0.02, dy = (n0 - s0) * pad + 0.02;
  w0 -= dx; e0 += dx; s0 -= dy; n0 += dy;
  const W = 1000;
  const H = Math.round((W * (n0 - s0)) / ((e0 - w0) * K));
  const x = (lon: number) => ((lon - w0) / (e0 - w0)) * W;
  const y = (lat: number) => ((n0 - lat) / (n0 - s0)) * H;
  const path = (ring: Ring) => "M" + ring.map(([lon, lat]) => `${x(lon).toFixed(1)} ${y(lat).toFixed(1)}`).join("L") + "Z";
  const big = W / 1000;
  const r = trips.length > 400 ? 4 : trips.length > 120 ? 5.5 : 7.5;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Mapa výletov" className="block h-auto w-full rounded-2xl bg-[var(--card-bg)]">
      <path d={path(border)} fill="var(--ground)"  stroke="var(--border)" strokeWidth={2 * big} />
      {area && <path d={path(area)} fill="var(--accent)" fillOpacity={0.1} stroke="var(--accent)" strokeOpacity={0.55} strokeWidth={2.5 * big} strokeDasharray="10 7" />}
      {trips.map((t) => (
        <circle key={t.slug} cx={x(t.destination.location.lon)} cy={y(t.destination.location.lat)} r={r} fill={GOAL_COLOUR[t.destination.kind] ?? GOAL_COLOUR.ine} fillOpacity={0.8} stroke="#fff" strokeWidth={1.2} />
      ))}
      {named.map((t, i) => {
        const cx = x(t.destination.location.lon), cy = y(t.destination.location.lat);
        const left = cx > W * 0.72;
        return (
          <g key={t.slug}>
            <circle cx={cx} cy={cy} r={r + 6} fill={GOAL_COLOUR[t.destination.kind] ?? GOAL_COLOUR.ine} stroke="#fff" strokeWidth={3} />
            <text x={cx} y={cy + 6} textAnchor="middle" fontSize={17} fontWeight={800} fill="#fff">
              {i + 1}
            </text>
            <text x={left ? cx - r - 12 : cx + r + 12} y={cy + 7} textAnchor={left ? "end" : "start"} fontSize={22} fontWeight={700} fill="var(--foreground)" style={{ paintOrder: "stroke", stroke: "var(--card-bg)", strokeWidth: 6, strokeLinejoin: "round" }}>
              {t.name.length > 24 ? t.name.slice(0, 23) + "…" : t.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
