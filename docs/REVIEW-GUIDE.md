# Review guide for outside reviewers

_Last updated 19 Dec 2026. Written for a person or an AI reviewing Túruj with no other
access than this public repository and the live site._

This page gives a reviewer the context that is not obvious from the code: what Túruj
is for, the limits it is built under, what an earlier review already fixed, what changed
since, and where to look first. The team's research files (user interviews, questionnaire
answers) stay private because they hold real people's words; section 8 summarises what
they found.

## 1. What Túruj is

- **Live site:** https://turuj.sk (Slovak), https://turuj.sk/en (English). Code: this repo, branch `main`.
- **Job:** plan a one-day trip into the mountains or nature in Slovakia in about 5 minutes.
  Túruj plans the chain around a hike: where you start, the drive or bus/train there, where
  you park, which trail, how long it takes, whether you are back before dark, closures and
  fees. It hands turn-by-turn navigation to Google Maps / Mapy.com and gives a GPX file.
- **Users:** people in Slovakia doing day trips: families with kids, young beginners, groups
  of friends, people without a car. Phone first.
- **Team:** two students (Peter: product, data, code with AI help; Radoslav: marketing and
  testers). It is their school-leaving project for 2026/27, but the goal is a real,
  long-term business. Most code is written by AI coding agents and reviewed by Peter.
- **Scope is locked:** no navigation, no multi-day trips, no parking prices or fullness, no
  community feed. Since 15 Dec 2026 a simple "Vlastná trasa" (build your own route from real
  stops near a place) is planned on top of the max 3 main routes per place; not built yet.
  New features are otherwise frozen until 31 Mar 2027.
- **Slogan:** "Neplánuj. Túruj." (always with the ú; on images its accent is the logo's yellow) UI text is Slovak (formal plural "vy"); `/en` mirrors it.

## 2. Constraints the code is built around

These explain many choices that may look odd. Please judge the code against them.

| Constraint | Effect in the code |
|---|---|
| **Zero budget:** only the domain is paid; everything is on free tiers. | Cloudflare Workers free plan: **10 ms CPU per request**, D1 free (5M reads, **100k row writes a day**), KV 1,000 writes a day, 3,000 build minutes a month. See `worker.ts`, `lib/pageCache.ts`, `lib/assetBudget.ts`, `lib/staticFileBudget.ts`. |
| **Max 20,000 files per deploy** (Workers static assets). | Only some trip pages are prebuilt; `scripts/check-page-cache.mjs` guards the count. |
| **Max 5 deploys a day** (team rule), deploys only from `main` via GitHub Actions. | `.github/workflows/deploy.yml` runs type check + tests first; fixes are batched. `ship-batch.yml` + `lib/shipTimer.ts` merge one labelled PR early each morning. |
| **OpenRouteService free key: 2,000 routes a day.** | `lib/orsBudget.ts` counts calls in D1 and falls back to estimates above 1,800; `lib/routeGuard.ts` limits new routes per visitor. |
| **Safety data must never lie.** | No closure data shows "Stav chodníka neoverený" (unverified), never "open". Every closure rule has `source_url` + `verified_on` (`data/closure-rules.json`, `lib/closures.ts`). The walk is judged against sunset at the end of the hike (`lib/dayPlan.ts`, `lib/sun.ts`). |
| **All times are Slovak time,** whatever the device's zone. | Everything goes through `lib/zoned.ts`; never `Date` local getters for trip times. |
| **Privacy first:** cookieless analytics (Umami), no ad networks, no tracking cookies. | Own counters in D1 (`lib/eventCounts.ts`, `lib/visitStore.ts`), shown at `/statistiky`. Full CSP in `next.config.ts`. |
| **No scraping:** no cp.sk, no Google Places, no Mapy.com API (their terms forbid caching). | Data comes from OpenStreetMap, Copernicus DEM, the national rail GTFS, MET Norway, Wikimedia Commons. |

## 3. Architecture map

| Area | Where |
|---|---|
| Worker entry, fast path for prebuilt pages, 5-minute cron (walk reminders, ship timer) | `worker.ts`, `scripts/fast-pages.mjs` |
| Next.js 16 App Router pages (Slovak) and `/en` mirror | `app/`, `app/en/`, English strings in `lib/en.ts` |
| Home: map + list of trips ranked by time from your start | `components/HomeExplorer.tsx`, `components/BrowseMap.tsx`, packed list `public/data/home-list.json` (packer and unpacker must stay in sync) |
| Trip page and the plan steps (route, stops, access, "Kedy" timeline, sun dial) | `app/trasa/[slug]/`, `components/TripPlanner.tsx`, `PlanStep.tsx`, `KedyStep.tsx`, `SunArc.tsx`, `TripMap.tsx`, `lib/kedyTimeline.ts`, `lib/dayPlan.ts` |
| Trip data: weekly pipeline from OSM into static files + D1 | `pipeline/` (Python), `docs/TRIP-DATA.md`, `.github/workflows/trips.yml`, `lib/tripDb.ts`, `lib/tripFiles.ts` |
| Bus/train (links out to cp.sk / Google / Apple Maps, no own timetable) | `components/TransitBlock.tsx`, `lib/useStopRides.ts`, `lib/links.ts` |
| Drive times | `app/api/drive`, `app/api/drives`, `lib/orsBudget.ts`, `lib/routeGuard.ts` |
| Weather | `app/api/weather`, `lib/weather.ts` (MET Norway) |
| **Accounts** (sign-up with password + emailed code, Google, email code sign-in) | `lib/auth.ts`, `lib/authMail.ts`, `app/api/auth/*` |
| **Account sync** of saved trips and visits across devices | `lib/syncCore.ts`, `lib/syncMerge.ts`, `lib/syncStore.ts`, `lib/accountSync.ts`, `app/api/sync` |
| **Web Push** walk reminders, no library (RFC 8291/8292 on Web Crypto) | `lib/webPush.ts`, `lib/pushPlan.ts`, `app/api/push` |
| Feedback, quick reviews, "Bol som tu" visits | `app/api/feedback`, `app/api/review`, `app/api/visit`, `lib/feedback.ts`, `lib/reviews.ts` |
| Offline saved trips (hand-written service worker) | `public/sw.js`, `components/SaveTripButton.tsx`, `lib/tiles.ts` |
| Closures (safety data) | `data/closure-rules.json`, `lib/closures.ts`, `components/ClosureBanner.tsx`, `content/uzavery-*`, `.github/workflows/tanap-check.yml` |
| Rate limits | `wrangler.jsonc` (`ROUTE_LIMIT`, `COUNT_LIMIT`), per-route limit files in `lib/` |
| Monitoring jobs | `.github/workflows/site-up.yml`, `weekly-red-flags.yml`, `d1-usage.yml`, `seo-check.yml` |

Size: about 63,000 lines of TypeScript/TSX and 9,000 lines of Python; 132 test files
(`npm test`, Vitest). Data files under `public/data/` are generated; skip them.

Run it: `npm install && npm run dev` (no keys needed; drive times fall back to the public
OSRM demo). Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run cf:build`.

## 4. Already reviewed: 21 Oct 2026 (PR #126)

An outside AI reviewed the code on 21 Oct 2026. PR #126 fixed:

- Times followed the device's timezone; all now use Slovak time (`lib/zoned.ts`), DST nights tested.
- The drier-day tip could suggest a closed, too-dark or already-passed day.
- Public APIs had no limits: per-minute limiter on visit, event, weather, vylety; same-site origin check; date validation; stats cached 5 min.
- ORS key could run out: daily counter with fallback above 1,800.
- Closures easy to miss: red banner and "zatvorené" pill; closure rules can match by route name.
- Offline saves: own cache first, old files removed on re-save, map style required.
- Data jobs: train timetable cut where the GTFS file ends, off-by-one in walk tracing, stricter photo matching with a 30% loss guard, minimal workflow permissions, pinned Python.

Decided on purpose then (please don't re-raise unless you have a new reason):
draggable maps; wording "štart", "cesta", "Bus/vlak"; two start pickers on home; no
positive "you'll make it" verdict line. Open since then: generated data in git (repo size),
branch protection, MapLibre 6 upgrade, keyboard/screen-reader work on the start picker,
closure data inside saved trips, Wikidata failure handling.

## 5. What changed since (PRs #127-#327, 22 Oct - 2 Dec 2026)

About 160 merged PRs. The parts with the most new risk, in rough order:

1. **Accounts and sessions** (#184, #186, #194): password sign-up with PBKDF2, emailed 6-digit codes, Google sign-in, httpOnly session cookie with only its SHA-256 stored, account deletion.
2. **Account sync** (#290, #295, #304): saved trips and visits merge across devices; several saved plans per route keyed by plan key.
3. **Web Push walk reminders** (#177, #211, #243) sent by the Worker cron.
4. **Worker fast path** (#179) that answers prebuilt pages without Next.js to stay under 10 ms CPU, and the edge page cache replacing KV (#196).
5. **Trip files served from D1** instead of static assets (#250), incremental DB loads (#237).
6. **Ship-batch automation** (#272, #277): a cron in the Worker starts a GitHub workflow with a fine-grained token that merges one labelled PR each morning.
7. **English version** under `/en` (#163), SEO work (unique titles, structured data, sitemaps split by type, IndexNow, redirects of old addresses: #182, #187, #201, #246, #260, #311, #316).
8. **Trip page redesign** into numbered plan steps with stops, side trips, a 24-hour timeline, weather per hour and warnings (#143-#152, #214-#245, #312).
9. **Data**: real start names, walk caps, photo re-check, terrain pictures for places without photos, routing moved to api.heigit.org (#188), TANAP closure chart checker (#224).
10. **Safety net** (#223): tests gate deploys, previews refuse writes, site-up and red-flag checks.

## 5b. Second review: 5 Dec 2026 (report 35, 64 findings)

An outside AI reviewed the code again on 5 Dec 2026 (findings A1-A64). Fixed on main since,
mostly in batches: #331 (safety times A6, A7, A20), #337, #342, #349, #352. Still open and
handed out as a separate job: A26 (run-time `CREATE TABLE` into `migrations/*.sql`), A39
(map controller refactor), A45 (home list caching), A49 (password pepper), A58 (service
worker pruning). Don't re-raise those unless you find something new about them.

## 5c. What changed since (PRs #328-#367, 3-18 Dec 2026)

1. **Routes rebuilt** (#332, #335, #355, #357, #363, #365): at most 3 main routes per place
   (main loop or there-and-back, second most popular, bus); routes avoid car roads and unsafe
   roads between villages; no figure-8 loops; park near the top and walk round it.
2. **Bus/train** (#336): own train timetable removed; only links out to cp.sk and the maps.
3. **Phone trip plan as step pages** (#366, #367): Trasa > Cesta > Zastávky > Kedy > Váš deň,
   step bar, Späť/Ďalej, a step map with a pull tab; the first page tells the trip story and is
   the one search engines index. Computer layout unchanged.
4. **Hub pages** by mountain range and theme (#328); Túruj+ page with planned features (#354).
5. **Process** (#358, #359, #362): failure emails only when `main` fails; `.githooks/pre-push`
   runs lint, types and tests; `AGENTS.md` holds the project rules and which test holds each.

## 6. Where we most want eyes

- Security of accounts, sessions, codes and sync: enumeration, brute force, CSRF, session fixation, the merge logic losing or leaking data, size limits.
- Anything that could burn a free-tier limit (CPU, D1 writes, emails, ORS) by accident or by abuse.
- Correctness of safety logic: closures, sunset judgement, time zones, timetable edges.
- The service worker and cache versioning (stale pages after deploys bit us before).
- The new route logic in `pipeline/` (#363, #365) and the phone step pages (`PlanStep.tsx`, `globals.css`, history/hash handling).
- Maintainability: the largest components (`HomeExplorer.tsx`, `BrowseMap.tsx`, `KedyStep.tsx`, `TrailMap.tsx`, `TripPlanner.tsx`), duplication between Slovak and English pages, test gaps.
- Whether the architecture still fits the free plan as traffic grows (today the traffic is small: a new site, launched 12 Nov 2026).

## 7. Known trade-offs

- Generated trip data lives in git (fast to ship, heavy repo).
- Many small hand-made rules in the pipeline (`pipeline/overrides.yaml`) instead of a general fix; climbs can be too high because the free DEM measures treetops.
- KV namespace `PAGE_CACHE` is unused but kept bound.
- The site works without accounts; accounts only add sync, reminders and tester tracking.

## 8. Product and research summary (from private files)

- **Research done:** 49 questionnaire answers, 5 user interviews, 1 mountain expert, user test sessions in November, and 34 outside-AI research reports (competitors, SEO, market, monetisation, legal, accessibility, scalability).
- **Main pains found:** planning a trip takes long and is spread over several apps (maps, timetable, weather, closure notices); people fear coming back after dark or finding a trail closed; families need realistic kid times; people without a car struggle to combine bus/train with a trail.
- **Competitors:** Mapy.com (main threat), hiking.sk / TuristickaMapa.sk, kamnavylet.sk, Freemap.sk, Komoot, AllTrails, Outdooractive. None plans the whole day from your door with transit, parking, sunset and closures together.
- **Testers' behaviour:** many skip "use my location"; the start-town search was easy to miss on phones.
- **Business model "Free + partners":** no ad networks, ranking never for sale; a clearly labelled partner block ("Na trase a v okolí") from summer 2027; a pay-what-you-want support page planned for early 2027; a paid tier "Túruj+" later.
- **Key dates:** soft launch 12 Nov 2026, MVP 1 5 Dec 2026, school Demo Day 9 Dec 2026; MVP 2 by March 2027 (goal: a product good enough that people would pay for it); a free iPhone app is next after the routes.
