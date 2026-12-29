# Trip data (schema v1)

Túruj's trips are plain static files generated from OpenStreetMap by a weekly
GitHub Actions job (`.github/workflows/trips.yml`, code in `pipeline/`). Every
destination near a marked trail that makes a good day trip is kept (2,131 places
with 6,463 routes on 2026-10-16; no per-region cap). The trip files are static assets in `public/data`, not
part of the site's code, so their number never counts against Cloudflare's Worker
size limit. Types: `lib/tripSchema.ts`. Server reads: `lib/tripFiles.ts` (ASSETS
binding on Cloudflare, the disk elsewhere). Small bundled data: `lib/trips.ts`.

| File | What | Written by |
|---|---|---|
| `public/data/trips/index.json` | `TripIndex`: the main route of every place as a `TripSummary` (home, sitemap, API, database load) | pipeline |
| `data/trip-variants.json` | The other routes of each place, same shape (database load only; the site never reads it, so pages stay light) | pipeline |
| `public/data/trips/list.json` | `TripList`: every main route (as in the index) without description and OSM ids; the home page fetches it | pipeline |
| `public/data/trips/<slug>.json` | `TripDetail`: summary + path, marking colours, other parking/stops, POIs. On the live site not a static file: the Worker serves the same address from the `trip_json` table in D1 (docs/DEPLOY-CLOUDFLARE.md) | pipeline |
| `public/data/drive/<town>.json` | `TownDriveFile`: car minutes and km from one of ~140 towns to every main route's parking | pipeline (OSRM) |
| `public/data/map/meta.json`, `overview.json`, `c/<ix>_<iy>.json` | Trip lines for the home map: a simplified overview for zoomed-out views and detailed lines per grid cell, so the map loads only the part in view (`pipeline/maplines.py`) | pipeline |
| `data/towns.json` | `Towns`: the towns of the drive table (bundled, small) | pipeline |
| `public/gpx/<main slug>.gpx` | full-resolution GPX of every route to a place, main route first, each `<trk>` with its trip's slug in `<desc>`; a trip's `gpx_url` is `/gpx/<main slug>.gpx`, or `…#<slug>` for another route | pipeline |
| `data/terrain.json` | The real skyline of every place without a photo, banner and card windows (build-time only, not a static asset; also the weekly job's cache) | `pipeline/terrain.py` |
| `public/data/terrain-cards.json` | The card windows only, `{v, places: {id: [kind, near, mid, far]}, trips: {slug: id}}`, the one static file the terrain pictures add | `pipeline/terrain.py` |
| `data/slug-redirects.json` | `{redirects: {old slug: new slug}}`: slugs that changed or routes that were retired; the trip page answers them with a permanent redirect to a trip that exists (`lib/slugRedirects.ts`, `pipeline/redirects.py`) | pipeline |
| `data/trip-lastmod.json` | `{dates: {slug: "YYYY-MM-DD"}}`: the day each trip's file last changed (bytes differ from the week before, or the trip is new); the sitemap's `lastModified`, so it is not the build day (`pipeline/lastmod.py`) | pipeline |
| `data/closure-rules.json` | `ClosureRules`: seasonal and one-off closures, each with an official source and check date | by hand |
| `data/fee-rules.json` | `FeeRules`: entry fees OSM doesn't carry, each with a source | by hand |
| `data/pipeline-report.md` | counts, regressions against the 10 hand-picked trips, unresolved rule names | pipeline |

## What a trip is

A walk from a **start** (a KST guidepost with public parking or a stop nearby; a guidepost that is only a junction or a walking time, "Odbočka …", "Rázcestie …", "… 8 min.", is named by the nearest named car park, stop or village instead, and the report lists the guidepost's own name next to it) to a
**destination** (named peak, viewpoint, castle, hut, tarn, waterfall) and back. Usually
the same way back (`route: "tam-a-spat"`); a loop (`"okruh"`) when a path is one-way,
like the gorges in Slovenský raj.

A route ends **at the goal**, not where the marked trail is nearest it (since 2026-12-06): the goal is
found on a marked trail (150 m for peaks and viewpoints, 350 m for other sights), then the route walks on
over any open path or road to the way nearest the goal, when that brings it at least 20 m closer and is at
most 3 times the gap and 700 m long (a castle may always take 600 m: the way in winds up through the gates,
517 m at Trenčiansky hrad). Lakes stay reached at the shore. Those last steps don't count against
`marked_share`. When they cross ground only for paying visitors (`access=customers` or `fee=yes`, a castle's
courtyards), the trip gets an entry fee without an amount, with that way as its source
(`TripBuilder.to_goal` in pipeline/trips.py).

**TANAP and Pieniny: marked trails only** (since 2026-12-29, report 48 B8). Inside the two national parks
(Slovak and Polish sides, `pipeline/pathmaps.py` `MARKED_ONLY_PARKS`) the walking graph has no unmarked paths
or forest roads; streets and car roads stay (`pipeline/graph.py` `off_limits`, config `marked_only_areas`).
Nature reserves elsewhere are left out of this rule for trips (`marked_only_reserves: false`: a show cave's own
path runs through one), though the custom route maps keep them. A peak, hut or viewpoint there must lie within
150 m of a marked trail (`marked_only_snap_m`); a tarn is left out when its trail leads more than 100 m nearer
another tarn. Closure rules still find their stretches on the whole map.

Key fields of `TripSummary` (see `lib/tripSchema.ts` for all):

- `slug`: one per destination and stable across runs, even when a better start is found (`pipeline/slugs.json`); safe for URLs, saved trips and share links.
- `name`, `description`: generated in Slovak; curated trips and `pipeline/overrides.yaml` can override.
  `name` is unique among main trips and says what the place is (pipeline/names.py): "Hrad Likava", "Vyhliadka na Choč"; when several places share a name, the best known keeps it and the others get the nearest village, "Kriváň (Ludrová)". `destination.name` stays the plain OpenStreetMap name.
- `region` (one of the regions in `pipeline/config.yaml`: the national parks first, then the rest of Slovakia), `region_name`, `protected_area`.
- `destination` (`kind`, `ele_m`, `location`), `start`, `parking` (drive destination, `fee`), `transit` (nearest stop).
- `distance_m`, `ascent_m`, `duration_min` are for the **whole walk**. Time is DIN 33466 without breaks, rounded up to 15 min. The whole walk the page shows (trail plus the walk from the first car park or the stop, both ways) stays within `max_duration_min` (540); `place_limits` in `pipeline/config.yaml` sets a different cap for one place (Rysy 555). Over the cap by car: the route is not kept; by bus only: those stops are left out. No route walks a via ferrata: paths with a `via_ferrata_scale` other than 0 are not in the walking network (`pipeline/osm.py`). The GPX download keeps the trail's own track and adds the car park or stop and the join point as waypoints (`lib/gpxMarks.ts`).
- `difficulty`: `lahka` ≤ 3 h and ≤ 400 m up and nothing harder than T2; `tazka` ≥ 6 h or ≥ 1,000 m up or any T4+; else `stredna`.
- `family_friendly`: `lahka`, ≤ 2.5 h, nothing harder than T2.
- `marking`: KST colours walked (`red`, `blue`, `green`, `yellow`, `black`), most-used first; `marked_share` 0..1.
  A pavement or side path that runs beside a marked road (within 15 m, same direction, 50 m or more) counts as that
  road's colour in `marking` and `marking_runs` (`pipeline/beside.py`); `marked_share` counts only ways that belong to a route.
- `fees`: entry fees from OSM tags or `fee-rules.json`. Empty means "none known", not "free".
- `closure_rule_ids`: rules from `closure-rules.json` that cover this trip. **Empty means "Stav chodníka neoverený", never "otvorené".** Use `isClosureActive()` in `lib/closures.ts` with the trip date to decide whether a rule is in force.
- `rank` 0..100 (how well known the destination is), `curated` (one of the 10 hand-picked trips), `gpx_url`, `bbox`.
- No city sights or city walks (since 2026-10-13): goals within 2.5 km of the centre of a 200k+ city (Bratislava, Košice) are left out (UFO, Bratislavský hrad, Slavín); towers and viewpoints in a built-up area too (castles, peaks, caves and waterfalls stay). A route that walks more than 1.5 km through built-up areas, or more than half of a short walk, is left out. For a goal in nature, a route with more than 1 km and over a third of the way on village or town streets (residential, living street, pedestrian, or any way in a built-up square) is used only when no start out of town is about as quick (within an hour, or half the time, more). Built-up = 250 m squares with at least 700 m of residential streets. `data/pipeline-report.md` lists what was dropped.
- Several routes per place (since 2026-10-13): `variant_of` is the main trip's slug on the other routes (absent on main routes); `route_label` (absent when a place has one route) says why to pick a route ("Hlavná cesta", "Cez <miesto>", "Autobusom", "Kratšia", "Na celý deň", "Dlhšia", "Menej do kopca", "Iným chodníkom" and "Okľukou" for another way from a start the place already has, "Zo severu" and the other sides, "Iná cesta"), each word once per place (`assign_labels`); main trips carry `route_count`. Up to 3 starts per place, and from each start one other way up when there is one (since 2026-10-15: over the top instead of round the hill; found by making the ways already found 4x dearer and routing again; at least 1 km and 35% of it new and mostly marked, not much longer), 5 routes per place at most. Its slug ends in `-ina-cesta`. A castle, cave, waterfall, viewpoint or tarn with a car park within 800 m of it also gets "Krátko od auta" (slug `<main>-od-auta`, at most 45 min), when the main route takes an hour or more and no route is short; never the main route, except for a castle or show cave (since 2026-11-07), where that visit is the main route and the hike another route. The main route is the best-known start (big car park, stop, food, several trails meeting, a village; see `known_score` in pipeline/trips.py), unless it is much longer. Other routes are full trips with their own file and a track in the place's GPX (no drive-table column: the trip page asks the router), but they are left out of `index.json`, `list.json` and the map lines. Each trip of such a place carries `routes` in its file: every route, main first, with its label, start, times and the way up (`up`, [lon, lat]), so the trip page reads only its own file. `also_here` (since 2026-12-09, every route of a place the same): up to 3 trips of other places whose route passes within 200 m of this goal (goals at most 3 km apart), one per place, ranked by the share of the walk within 1.5 km of the goal, a walk round the top first, then the shorter; trips that stop short on the way up don't count. The routes step lists them, folded, under "Tadiaľto vedú aj iné výlety" (pipeline/publish.py `_attach_also_here`).

`TripDetail` adds `path` (`[lon, lat, ele]`, ~10 m), `turnaround_index`, `marking_runs`
(index ranges of `path` with a KST colour, for drawing the route in trail colours),
`parking_alternatives`, `transit_alternatives`, `pois`.
`pois` lists huts, springs, viewpoints, castles, food and playgrounds within 150 m of the walk, then
up to 6 side trips (since 2026-10-23): a viewpoint, castle, hut or food off the walk that is at most
`detour_max_min` (30; viewpoints and castles `detour_view_max_min`, 40) minutes there and back,
by path or, within 300 m of the walk, cross-country, with `detour_min` (rounded to 5).
Food places carry `food` (since 2026-10-24): `restauracia`, `kaviaren` (café, pub, bar) or `bufet`
(fast food, or "bufet" in the name), which picks their pictogram (lib/food.ts).
In the trip's own file (not in `index.json`), each parking and stop may carry `walk`:
`{line: [[lon, lat], ...], m, min}`, the walk on paths to where the site joins the trail
(lib/trailJoin.ts), worked out weekly by pipeline/walks.py on a local OSRM (foot profile). The
trip page draws it instead of asking OpenRouteService (40 routes a minute on the free key).

## Drive times

`public/data/drive/<town>.json` holds car minutes (and km) by trip slug from one town
centre to each trip's parking, by OSRM on the same OSM data. The home page picks the
nearest town (`nearestTown()`) and fetches that town's file directly (no database
reads); the home list adds the way from the user's start to that town.

## Database and API

After each weekly build, `.github/workflows/db.yml` loads the same data into the
site's free Cloudflare D1 database (`python -m pipeline.db` writes the SQL; the visit
counter's tables are untouched). Tables: `region`, `protected_area`, `place` (goals and
starts), `trip` (with its walk as JSON), `parking`, `transit_stop` + `trip_transit_stop`,
`poi`, `closure_rule` + `trip_closure`, `fee` + `trip_fee`, `town`, `town_drive` (one row
per town, minutes and km as JSON arrays in trip id order), and
`data_version` (written last, so a half-finished load is never used).

- `GET /api/vylety?z=<town>&den=YYYY-MM-DD&limit=N`: trips nearest first from a town
  (an id from `data/towns.json`), drive there and back plus the walk, with
  `closed` for that day.
- `GET /api/vylety/<slug>`: one trip in the `TripDetail` shape.
- Trip pages read the database too.

Every read falls back to the files in `public/data` when the database is missing or not
loaded (local dev, Vercel, before the first load); the `zdroj` field and `X-Zdroj`
header say which one answered (`databaza` or `subory`). The loader needs the GitHub
secrets `CLOUDFLARE_API_TOKEN` (D1 Edit) and `CLOUDFLARE_ACCOUNT_ID`; without them it
only checks the SQL. It skips a load the database already holds (fingerprint in
`data_version`), since D1's free plan writes 100k rows a day. Otherwise it reads which trips the
database holds (each trip row carries a `content_hash` of itself and its parking, stops and POIs; ids
are hashes of the slug, so they stay the same week to week) and writes only the trips and shared rows
that changed. A full load (the first one, or after a schema change) writes about 65k rows
(2026-10-16), so at most one full load fits in a day. `trip_json` (each trip's file, exact text, plus a hash) is outside that schema: it is never dropped and only changed rows are written; a body over one statement's limit is written in pieces.

## Place photos (which ones go live)

`pipeline/photos.py` (weekly, `photos.yml`) writes `public/data/photos.json`. A photo that a person chose
(Wikidata, Wikipedia lead image, a hand pick) goes live by itself. A photo matched only by where it was taken
or by its title (`near`, `category`, `area`) goes live **only when its file is listed in
`data/photo-checked.json`** (Peter, 21 Nov 2026: Revín showed a street, and after blocking it the next run
picked another street). New matches wait in `data/photo-waiting.json`; the place shows its terrain picture.

Looking through the waiting list: view each `url`, then put good files in `photo-checked.json` (`ok`), bad
ones in `data/photo-overrides.json` (`block`), and a place whose nearby photos never show it in `no_auto`
(no automatic match at all). The bar: the picture shows the place, the view there, or something that stands
at the place and that a visitor would look forward to (Peter, 21 Nov: a summit signpost with the peak's name, a
summit cross, a carved tree or figure, a footbridge on the route are fine). Not a random road sign, info board,
mast, street, building that isn't the goal, close-up, person or drawing.

## Terrain pictures (places without a photo)

About 1,300 of the 2,100 places have no free photo. Instead of a generic hill scene their home-list card and the header
of their trip page show a picture drawn from the place's **real terrain** (C201, Peter 20 Nov 2026). Drafts and the
approved mockups: `Túruj/brand-ux/mockups/2026-11-20-terrain-outlines/`.

How it is made (`pipeline/terrain.py`, drawing in `lib/terrainScene.ts`):

- Input: the main trip of every destination (not `variant_of`, highest `rank`) whose OSM id is not in `photos.json`.
- Elevation: AWS Terrain Tiles (terrarium PNG, zoom 12, Mapzen, open data), downloaded into `pipeline/.cache/terrain`
  (`TERRAIN_TILES` to move it) and decoded once per run.
- Peaks, castles, lookouts, huts: a viewer 3.5-13 km out and 200 m above the ground, 12 directions x 4 distances; the
  view where the place stands out best wins, with a bias to the side the trail comes from. Three depth bands (near, the
  place's own, far). Summits snap to the highest elevation point within 120 m of the mapped spot; **huts stay where they are mapped**.
- Waterfalls, lakes, gorges, caves, other: the viewer stands at the place (a lake: 120 m back on the approach side), eye
  2 m up (gorge 3 m), bands 60-700 / 700-3000 / 3000+ m, and the look direction with the highest skyline wins (a gorge:
  walls high, middle low).
- The 241 columns of the 80 degree view are cut to the two windows that are drawn (card: 34 degrees with the place at 0.75
  across; banner: 64 degrees, centred), simplified to within half a pixel and stored as ints in 0.05 degree, delta coded
  (`pack_layer`). All numpy, one vectorised ray march per view: about 0.2 s a place once the tiles are on disk.
- Places are kept between runs by (id, lat, lon, `ALGO`): a normal week computes only new places and drops those that now
  have a photo. **Raise `ALGO` in `pipeline/terrain.py` to recompute everything** after changing the algorithm or the packing.
  The files hold no date, so a week with nothing new changes nothing and starts no deploy.
- Re-run: `.github/workflows/terrain.yml` (after "Place photos" on main, or by hand from the Actions tab). Locally:
  `python -m pipeline.terrain` (everything; network and a few minutes) or `python -m pipeline.terrain --only "Kriváň,Mača" --out /tmp/terrain`
  (a sample into another folder). `python -m pytest -q pipeline/tests/test_terrain.py` has the synthetic-terrain tests.

Where it is used: `components/TripCard.tsx` (`NoPhotoScene`) loads `/data/terrain-cards.json` once for all cards and draws
card A; where a trip has no entry (or the file is missing) the old hills of `lib/cardScenes.ts` stay. `components/TripSheet.tsx`
draws the banner inline, at build time, from `data/terrain.json` (read through `getTerrainBanner` in `lib/tripFiles.ts`;
a page first drawn in the Worker has no disk and keeps its season picture). Credit: the trip page's header and `/zdroje`.

Hard rules from Peter (each is a test in `lib/terrainScene.test.ts` and `pipeline/tests/test_terrain.py`):

1. A building or feature touches the ground along its whole base, never floats: castle, hut and tower get the ground
   raised under the footprint with gentle slopes; water lands in a pool on the ground; a lake has ground all round; a
   cave's floor is the ground line; every tree's base is on a ground line.
2. Card: the summit / sign / feature sits at x = 0.75 of the 96 wide strip, never under the white kind icon.
3. No flag marker. The banner's waterfall is drawn 1.4 x the card's scale.
4. Deterministic: the same place always gives the same picture (seeded by the place id, not by slug or time).

The card file must stay under 150 KB gzipped (`lib/assetBudget.test.ts`); the deploy is near Cloudflare's 20,000-file
limit, so no other static file is added for this.

## Licences and credit

- OpenStreetMap data, © OpenStreetMap contributors, ODbL 1.0. Commercial use allowed;
  every page showing trip data must credit "© OpenStreetMap contributors" with a link
  to https://www.openstreetmap.org/copyright.
- Elevation: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space
  GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. Free, commercial use allowed.
- Terrain pictures: elevation data from AWS Terrain Tiles (Mapzen, open data; per-source credits in the Tilezen attribution list), credited on the trip page header and `/zdroje`.
- Drive times: OSRM (BSD-2) on OSM data.
- Wikidata (ranking only): CC0.

## Changing things

- Regions, limits, hand-picked trips: `pipeline/config.yaml`.
  Hand-picked trips are routed like all others, preferring marked trails, so their
  `expect` values in the report can drift from the 2026-10-07 build.
- Search: `public/data/search.json` (`pipeline/search.py`, rebuilt with the trips) lists every named start, car park, stop, hut and sight by a trip with the trips that touch it. The home search matches it, so "Železná studnička" also finds Červený most next door and its trips.
- Rename a trip, rewrite its description or drop it: `pipeline/overrides.yaml`. A new name also goes to the other routes to that place.
- A well-known place is missing: add it to `watch` in `pipeline/config.yaml`; the next report says what became of it (no marked trail near it, too long, merged into a nearby goal, ...).
- Gorges (`roklina`): OSM valleys with a Wikipedia article up to 4.5 km long, or any valley or attraction named roklina / tiesňava / diery / prielom (`pipeline/osm.py`). A gorge is a line, so the trip goes to its upper end. Tatra "dolina" valleys stay out (long glacial valleys). Other sights with an article (Kláštorisko, a rock town) come in as `ine`.
- The database load runs in parts of at most 2 MB / 20 statements (`pipeline.db --parts`): one big file ran out of D1's CPU time. The version row goes last, so the site reads the static files until every part is in.
- Closure or fee: edit the JSON rule files (needs a source URL and a check date). Dates
  and texts apply at the next site build; a new rule area needs the next pipeline run
  (Actions → "Weekly trip data" → Run workflow).
- TANAP closures follow the official list of closed stretches (príloha č. 3 of the visitor
  rules): each `sections` entry is a marked route number with the named places it runs between,
  found on the OSM route relation (`pipeline/rules.py`). A trip is closed when it walks 400 m of a
  stretch or its goal lies on one. The weekly run (`--strict-rules`) keeps last week's trips when
  a stretch or place isn't found on the map or a rule covers no trip; a pull request that changes
  the rules runs `python -m pipeline.run --pbf <extract> --rules-only` to show each stretch and
  its length. The report's "Closure rules" section lists each rule's trips, lowest first.
