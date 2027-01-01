// The names the smart link (/vylet?do=…, lib/smartLink.ts) matches against, built in "prebuild" (1 Jan 2027):
// public/data/trips/list.json is 1.7 MB, too much to read on a Worker's 10 ms of CPU for one redirect, so this
// keeps only [slug, name, rank, other names…] per main route, best known first (about 100 KB).
import { readFileSync, writeFileSync } from "node:fs";

const list = JSON.parse(readFileSync("public/data/trips/list.json", "utf8"));
const searched = JSON.parse(readFileSync("data/search-names.json", "utf8"));
const rows = list.trips
  .map((t) => {
    const s = searched[t.slug];
    const alt = new Set();
    if (s && typeof s === "object") {
      alt.add(s.name);
      alt.add(s.osm);
    }
    if (t.destination?.name) alt.add(t.destination.name);
    alt.delete(t.name);
    return [t.slug, t.name, t.rank, ...alt];
  })
  .sort((a, b) => b[2] - a[2]);
writeFileSync("public/data/link-names.json", JSON.stringify({ v: 1, trips: rows }));
console.log(`link-names.json: ${rows.length} trips`);
