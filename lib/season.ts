// Seasonal looks for the illustrated headers and the sun arc (Feel Lab,
// strategy/12-feel/): fresh green and flowers in spring, a bigger sun in
// summer, autumn trees, snow in winter.

import { wallClock } from "@/lib/zoned";

export type Season = "jar" | "leto" | "jesen" | "zima";

/** Meteorological seasons: winter = December to February. */
export function seasonOf(d: Date): Season {
  const m = wallClock(d).mo;
  if (m === 12 || m <= 2) return "zima";
  if (m <= 5) return "jar";
  if (m <= 8) return "leto";
  return "jesen";
}

interface Land {
  sky1: string;
  sky2: string;
  far: string;
  back: string;
  front: string;
  /** The walk's hill in the sun arc. */
  hill: string;
  /** Sun radius factor (summer sun is bigger). */
  sunScale: number;
  sun: string;
}

export const LAND: Record<Season, Land> = {
  jar: { sky1: "#bfe1f7", sky2: "#f2f8ea", far: "#a9c6dd", back: "#7fbf8e", front: "#a6d784", hill: "#93c38e", sunScale: 1.05, sun: "#ffbe2e" },
  leto: { sky1: "#9fd2f5", sky2: "#fff6dc", far: "#9ebcd8", back: "#5f9f62", front: "#c3cf63", hill: "#7aa56b", sunScale: 1.3, sun: "#ffb000" },
  jesen: { sky1: "#c6dcef", sky2: "#fde9cf", far: "#a9b7cc", back: "#a97a55", front: "#e59d4c", hill: "#b88a62", sunScale: 1, sun: "#ffbe2e" },
  zima: { sky1: "#d3e1ef", sky2: "#f6f1ea", far: "#b6c5d8", back: "#c8d4e3", front: "#f4f7fb", hill: "#d5dde8", sunScale: 0.82, sun: "#ffd27a" },
};

/** Small seeded random numbers, so a scene looks the same on the server and in the browser. */
export function seeded(seed: number): () => number {
  let x = seed;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

interface SceneOptions {
  seed?: number;
  /** Sun position as a share of width / height. */
  sunX?: number;
  sunY?: number;
  /** Push the mountains down (0..0.3) to leave room for a headline. */
  drop?: number;
  /** Prefix for gradient ids, unique per scene on the page. */
  id: string;
  /** Leave the sun out when it is drawn separately (the home header's pull-to-refresh sun). */
  noSun?: boolean;
  /** Trees stand on the far hills' top edge instead of the front meadow, so the home header's start card
   *  doesn't hide them (Peter 1 Dec 2026: show the trees; their foot must touch the ground). */
  onHills?: boolean;
  /** Paler snow caps and far range, so the mountains sit quietly behind a headline (phone home header, Peter 1 Dec 2026). */
  soft?: boolean;
  /** How many trees / flowers to scatter (default 18; winter and summer draw every second one). */
  details?: number;
}

const r1 = (n: number) => n.toFixed(1);

/** `a` moved share `k` of the way to `b` (both #rrggbb). */
function mix(a: string, b: string, k: number): string {
  const c = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(c(a, i) + (c(b, i) - c(a, i)) * k).toString(16).padStart(2, "0")).join("")}`;
}

/** The SVG body of a seasonal landscape (sky, sun, ranges, hills, details), w x h. */
export function sceneSvg(season: Season, w: number, h: number, o: SceneOptions): string {
  const L = LAND[season];
  const r = seeded(o.seed ?? 7);
  const D = o.drop ?? 0;
  const snowFill = o.soft ? mix("#ffffff", L.far, 0.3) : "#fff";
  const sunR = 11 * L.sunScale * 1.5;
  const sx = w * (o.sunX ?? 0.78);
  const sy = h * (o.sunY ?? 0.3);
  const peak = (x0: number, x1: number, top: number, base: number, jag: number) => {
    let d = `M${x0} ${base}`;
    for (let i = 0; i <= 9; i++) {
      const x = x0 + ((x1 - x0) * i) / 9;
      const k = Math.sin((Math.PI * i) / 9);
      d += ` L${r1(x)} ${r1(base - (base - top) * k - (i % 2 ? jag : 0) * k)}`;
    }
    return `${d} L${x1} ${h} L${x0} ${h}Z`;
  };
  const cap = (x0: number, x1: number, top: number, base: number, jag: number) => {
    // Snow follows the mountain's own outline (the same points as peak()), down to a snow line
    // under the summit, with a ragged lower edge, so it sits ON the top instead of inside it.
    const pts: [number, number][] = [];
    for (let i = 0; i <= 9; i++) {
      const k = Math.sin((Math.PI * i) / 9);
      pts.push([x0 + ((x1 - x0) * i) / 9, base - (base - top) * k - (i % 2 ? jag : 0) * k]);
    }
    // Low, wide ranges get a shallower cap, so the snow stays on the summit instead of a long band.
    const depth = (base - top) * Math.min(0.3, (0.6 * (base - top)) / (x1 - x0));
    const snow = top + depth;
    const s = pts.findIndex((p) => p[1] < snow), e = pts.length - 1 - [...pts].reverse().findIndex((p) => p[1] < snow);
    const cross = (a: [number, number], b: [number, number]) => a[0] + ((b[0] - a[0]) * (snow - a[1])) / (b[1] - a[1]);
    const xl = cross(pts[s - 1], pts[s]), xr = cross(pts[e + 1], pts[e]);
    let d = `M${r1(xl)} ${r1(snow)}`;
    for (let i = s; i <= e; i++) d += ` L${r1(pts[i][0])} ${r1(pts[i][1])}`;
    d += ` L${r1(xr)} ${r1(snow)}`;
    // Snow in gullies (Peter 30 Nov, option C4): steep close-up peaks get two tongues and one notch,
    // medium ones three tongues and one notch, low wide ranges (site headers) more small notches.
    const slope = (base - top) / (x1 - x0);
    const edge = slope > 0.6
      ? [[0.2, 0.05], [0.23, 0.7], [0.32, 0.06], [0.5, 0.1], [0.55, 0], [0.6, 0.08], [0.66, 0.55], [0.76, 0.05]]
      : slope > 0.3
      ? [[0.15, 0.06], [0.17, 0.45], [0.25, 0.05], [0.37, 0.1], [0.4, 0.85], [0.5, 0.08], [0.6, 0.12], [0.64, 0], [0.69, 0.08], [0.71, 0.55], [0.8, 0.05]]
      : [[0.1, 0.1], [0.13, -0.05], [0.15, 0.06], [0.17, 0.45], [0.25, 0.05], [0.3, 0.12], [0.33, -0.04], [0.37, 0.1], [0.4, 0.85], [0.5, 0.08], [0.55, 0.14], [0.6, 0.12], [0.64, 0], [0.69, 0.08], [0.71, 0.55], [0.8, 0.05], [0.85, 0.12], [0.88, -0.03]];
    for (const [f, t] of edge) d += ` L${r1(xr + (xl - xr) * f)} ${r1(snow + depth * t)}`;
    return `<path d="${d}Z" fill="${snowFill}" />`;
  };

  let out = `<defs><linearGradient id="${o.id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.sky1}"/><stop offset="1" stop-color="${L.sky2}"/></linearGradient></defs>`;
  out += `<rect width="${w}" height="${h}" fill="url(#${o.id}-sky)"/>`;
  if (season === "leto" && !o.noSun) {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      out += `<line x1="${r1(sx + Math.cos(a) * (sunR + 3))}" y1="${r1(sy + Math.sin(a) * (sunR + 3))}" x2="${r1(sx + Math.cos(a) * (sunR + 10))}" y2="${r1(sy + Math.sin(a) * (sunR + 10))}" stroke="#ffb000" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>`;
    }
  }
  if (!o.noSun) out += `<circle cx="${r1(sx)}" cy="${r1(sy)}" r="${r1(sunR + 6)}" fill="#ffd36b" opacity=".35"/><circle cx="${r1(sx)}" cy="${r1(sy)}" r="${r1(sunR)}" fill="${L.sun}"/>`;

  const f1: [number, number, number, number] = [-20, w * 0.62, h * (0.38 + D), h * (0.66 + D * 0.6)];
  const f2: [number, number, number, number] = [w * 0.38, w + 30, h * (0.44 + D), h * (0.68 + D * 0.6)];
  const far = o.soft ? mix(L.far, L.sky2, 0.3) : L.far;
  out += `<path d="${peak(...f1, 6)}" fill="${far}"/><path d="${peak(...f2, 7)}" fill="${far}"/>`;
  if (season === "zima" || season === "jar") out += cap(...f1, 6) + cap(...f2, 7);

  let back = `M0 ${r1(h * (0.74 + D * 0.5))}`;
  // Each curve piece (start x, start y, control y, end y), to find the hills' top edge for trees.
  const ridge: [number, number, number, number][] = [];
  let y0 = h * (0.74 + D * 0.5);
  for (let x = 0; x <= w; x += w / 8) {
    const cy = h * (0.62 + D * 0.6 + r() * 0.08);
    const ey = h * (0.72 + D * 0.5 + r() * 0.05);
    ridge.push([x, y0, cy, ey]);
    back += ` Q${r1(x + w / 16)} ${r1(cy)} ${r1(x + w / 8)} ${r1(ey)}`;
    y0 = ey;
  }
  // The control point sits halfway along, so x moves evenly with t.
  const ridgeY = (x: number) => {
    const [x0, ya, cy, yb] = ridge[Math.min(ridge.length - 1, Math.floor(x / (w / 8)))];
    const t = (x - x0) / (w / 8);
    return (1 - t) * (1 - t) * ya + 2 * t * (1 - t) * cy + t * t * yb;
  };
  out += `<path d="${back} L${w} ${h} L0 ${h}Z" fill="${L.back}"/>`;
  let front = `M0 ${r1(h * 0.86)}`;
  for (let x = 0; x <= w; x += w / 5) front += ` Q${r1(x + w / 10)} ${r1(h * (0.78 + r() * 0.06))} ${r1(x + w / 5)} ${r1(h * (0.84 + r() * 0.04))}`;
  out += `<path d="${front} L${w} ${h} L0 ${h}Z" fill="${L.front}"/>`;
  const at = o.onHills
    ? () => {
        // Foot on the hill's edge or a little down its slope, never in the sky.
        const x = r() * w;
        return [x, ridgeY(x) + 1.5 + r() * h * 0.025] as [number, number];
      }
    : () => [r() * w, h * (0.8 + r() * 0.17)] as [number, number];
  out += seasonDetails(season, r, at, o.details ?? 18);
  return out;
}

/** Trees, flowers or snowy firs scattered on the ground. */
export function seasonDetails(season: Season, r: () => number, at: (i: number) => [number, number], n: number): string {
  let out = "";
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    if (season === "jesen")
      out += `<circle cx="${r1(x)}" cy="${r1(y - 6)}" r="${r1(4 + r() * 3)}" fill="${["#d9532c", "#f0a030", "#b8452a", "#e8c040"][i % 4]}"/><rect x="${r1(x - 0.8)}" y="${r1(y - 3)}" width="1.6" height="6" fill="#6b4a33"/>`;
    else if (season === "jar") out += `<circle cx="${r1(x)}" cy="${r1(y)}" r="1.9" fill="${["#fff", "#ffd84d", "#f59bc0"][i % 3]}"/>`;
    else if (season === "leto" && i % 2 === 0) out += `<path d="M${r1(x)} ${r1(y)} l3 -9 l3 9z" fill="#3f7d42"/>`;
    else if (season === "zima" && i % 2 === 0)
      out += `<path d="M${r1(x)} ${r1(y)} l3.5 -11 l3.5 11z" fill="#3f6b57"/><path d="M${r1(x + 1.6)} ${r1(y - 6)} l1.9 -5 l1.9 5z" fill="#fff"/>`;
  }
  return out;
}

/** Falling snow (winter only); hidden for people who prefer less motion. */
/** `travel`: how far each flake falls (default half the height); the tall home layer keeps the header's pace. */
export function snowSvg(w: number, h: number, seed: number, n = 24, travel = h * 0.5): string {
  const r = seeded(seed);
  let out = "";
  for (let i = 0; i < n; i++) {
    const x = r() * w;
    const y = r() * h;
    out += `<circle class="mt-flake" cx="${r1(x)}" cy="${r1(y)}" r="${r1(0.9 + r() * 1.3)}" fill="#fff" opacity=".9"><animate attributeName="cy" from="${r1(y - travel / 2)}" to="${r1(y + travel / 2)}" dur="${r1(5 + r() * 5)}s" repeatCount="indefinite"/></circle>`;
  }
  return out;
}
