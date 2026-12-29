/**
 * The parts of a line that do not run along another one. In the route step the other routes are drawn thin in their
 * own colours; where one shares the trail with the picked route, it is left out, so the picked route keeps its own
 * colour there (Peter, 29 Dec 2026: "no overlap, just make the one which is not selected disappear").
 * Points are [lat, lon].
 */
type Pt = [number, number];

const M_PER_DEG_LAT = 111_320;

export function cutAlong(line: readonly Pt[], along: readonly Pt[], tolM = 20, minRunM = 40): Pt[][] {
  if (line.length < 2) return [];
  if (along.length < 2) return [line.slice()];
  const lat0 = along[0][0];
  const kx = M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180);
  const xy = (p: Pt): [number, number] => [(p[1] - along[0][1]) * kx, (p[0] - lat0) * M_PER_DEG_LAT];
  // The picked route's segments in a grid of tolM cells: each point looks only at the cells around it.
  const cell = Math.max(tolM, 1);
  const grid = new Map<string, number[]>();
  const segs: [number, number, number, number][] = [];
  for (let i = 1; i < along.length; i++) {
    const [ax, ay] = xy(along[i - 1]);
    const [bx, by] = xy(along[i]);
    const s = segs.push([ax, ay, bx, by]) - 1;
    for (let gx = Math.floor(Math.min(ax, bx) / cell); gx <= Math.floor(Math.max(ax, bx) / cell); gx++)
      for (let gy = Math.floor(Math.min(ay, by) / cell); gy <= Math.floor(Math.max(ay, by) / cell); gy++) {
        const k = `${gx},${gy}`;
        const list = grid.get(k);
        if (list) list.push(s);
        else grid.set(k, [s]);
      }
  }
  const near = (p: Pt): boolean => {
    const [x, y] = xy(p);
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++)
        for (const s of grid.get(`${gx},${gy}`) ?? []) {
          const [ax, ay, bx, by] = segs[s];
          const dx = bx - ax;
          const dy = by - ay;
          const len2 = dx * dx + dy * dy;
          const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
          if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= tolM) return true;
        }
    return false;
  };
  const runs: Pt[][] = [];
  let run: Pt[] = [];
  const flush = () => {
    let m = 0;
    for (let i = 1; i < run.length; i++) {
      const [ax, ay] = xy(run[i - 1]);
      const [bx, by] = xy(run[i]);
      m += Math.hypot(bx - ax, by - ay);
    }
    if (run.length >= 2 && m >= minRunM) runs.push(run);
    run = [];
  };
  for (const p of line) {
    if (near(p)) flush();
    else run.push(p);
  }
  flush();
  return runs;
}
