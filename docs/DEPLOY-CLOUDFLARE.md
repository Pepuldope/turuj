# Deploying to Cloudflare Workers (free plan)

Túruj runs on Cloudflare Workers through the OpenNext adapter (`@opennextjs/cloudflare`).
The free Workers plan allows commercial use (Vercel Hobby does not) and gives 100k requests/day.

## One-time setup (Cloudflare dashboard)

1. **Workers & Pages → Create → Import a repository.** Authorise the Cloudflare GitHub app for
   `Pepuldope/turuj` only, then pick the repo.
2. Build settings:

   | Field | Value |
   |---|---|
   | Project / Worker name | `turuj` (must match `name` in `wrangler.jsonc`) |
   | Production branch | `main` |
   | Build command | `npx opennextjs-cloudflare build` |
   | Deploy command | `npx opennextjs-cloudflare deploy` |
   | Non-production branch deploy command | `npx opennextjs-cloudflare upload` (preview link per branch/PR) |
   | Root directory | `/` |

3. **Variables** (Worker → Settings → Variables and Secrets, and the build's variables):

   | Name | Where | Why |
   |---|---|---|
   | `ORS_API_KEY` | Runtime, as a **Secret** | drive time + route (`/api/drive*`); without it the OSRM demo fallback is used |

   Trip data ships as static files (`public/data`) plus the D1 database; nothing else is needed.

4. The site appears at `https://turuj.<your-subdomain>.workers.dev`. A custom domain is added later
   under Worker → Settings → Domains & Routes.

## Local commands

```bash
npm run cf:build     # build the Worker bundle into .open-next/
npm run cf:preview   # build + run it locally in the Workers runtime (wrangler)
npm run cf:deploy    # build + deploy from your machine (needs `npx wrangler login`)
```

Local runtime secrets go in `.dev.vars` (git-ignored), e.g. `ORS_API_KEY=...`.

## Limits worth knowing

- Free plan: 100k requests/day, 10 ms CPU per request. Files in `public/` are served without the
  Worker. Drawing a Next.js page costs the Worker several times 10 ms, so no page is drawn per visit
  (error 1102 on 2026-10-13 and 2026-10-14): the home, info and trip pages are all built ahead
  and shipped as files, so even a trip's first visit after a deploy is quick (2026-10-15: drawn on
  the first visit, it took a second or two). Only pages the build can't know (the route
  comparison `/trasa/<slug>/cesty`, a trip newer than the build) are drawn on their first visit and
  kept in the free KV store `PAGE_CACHE` until the next deploy (`lib/pageCache.ts`,
  `open-next.config.ts`). The first deploy with that binding creates the KV store by itself. CI runs
  `scripts/check-page-cache.mjs` after the build and fails on a page that would be drawn per visit,
  uses `revalidate`, a trip page not built ahead, or more files than the free plan's 20,000.
- Free plan: at most 20,000 files per deploy (`public/`, the built pages and the code). Each route
  has a trip file and a built page, and each place one GPX file holding all its routes, so ~15,500
  files for 6,463 routes at 2,131 places (2026-10-17; a GPX per route had reached 19,812). The check
  warns over 19,000. Past the limit, build only the main routes ahead in `app/trasa/[slug]/page.tsx`.
- Trip files are not static files any more (C198, 2026-11-20; the deploy had 18,478 of the 20,000).
  The address `/data/trips/<slug>.json` is answered by `worker.ts` from the `trip_json` table in D1
  (`lib/tripJson.ts`), with the same bytes as the file; `index.json` and `list.json` in that folder
  stay static files. One request reads one row by primary key, and the answer is kept in the edge
  cache for an hour, so repeats read no rows (D1 free: 5M rows read a day). It never starts Next.js.
  If D1 has no row or fails, the Worker falls back to the static asset (so local dev works).
  The weekly "Trip database" workflow (`pipeline/db.py`) fills `trip_json`, writing only changed rows.
  After the build, `scripts/prune-trip-assets.mjs` deletes the per-trip files from `.open-next/assets`,
  but only when D1 says `trip_json` holds about as many rows as there are files (otherwise it warns and
  the files stay). Then `scripts/asset-budget.mjs` prints `Static files: X of 20,000` in the run
  summary, warns from 19,000 and fails the deploy from 19,900, naming the biggest folders. Server code
  that reads a trip file through the assets (`lib/tripFiles.ts`) falls back to the `trip_json` row.
  First time: run the "Trip database" workflow by hand once before merging, so the table is full.
  To undo: remove the "prune-trip-assets" step from `deploy.yml` and `preview.yml` (the files then ship
  as before; the Worker route keeps working either way). The Worker now counts these requests against
  the 100k a day, which static files did not.
- Share pictures (C207, 2026-11-21): in the deploy and preview workflows, after `fetch-photos`,
  `scripts/share-pics.ts` makes a 1200x630 JPEG per place with a photo (photo, Túruj logo, kind icon and
  name, no numbers) in `public/og/p/` and sets `share` on its entry in `public/data/photos.json`;
  `shareImage()` then uses it as the og:image. The files are not in git and are cached by
  `actions/cache` (file names carry a hash of everything drawn, so only changed places are redrawn;
  bump `TEMPLATE_VERSION` to redraw all). It adds ~850 static files. Chromium is installed only when
  `--plan` finds something missing. A failure never stops a deploy: the place just keeps sharing the raw photo.
  Places without a photo (about 1,340 with terrain in `data/terrain.json`) get the same card with their drawn
  terrain picture (`lib/terrainScene.ts`, on the kind's colour, credit "Výškové dáta: AWS Terrain Tiles (Mapzen)")
  instead of the photo; the files share the folder and are listed in `data/share-terrain.json` (generated, not in
  git), which `getTerrainShare()` reads for `tripMetadata`. The key rule for a place is `terrainKeyOf()`, one
  for the trip page and the card; a failure just leaves the generic brand picture.
- KV's free plan writes 1,000 entries a day. A deploy starts the cache fresh; past the limit, those
  pages are drawn per visit again until the next day.
- `@opennextjs/cloudflare` requires Next.js ≥ 16.3.8, so `next` is pinned there.

## Pulling a trip (safety switch)

If a trip must come down at once (a closure or a wrong route found), no data run is needed:

1. Edit `data/pulled-trips.json` and add the trip's address name, e.g. `["vrsatec-od-auta"]`
   (the part after `/trasa/`; every variant is its own name, so list each one to pull them all;
   nothing is matched by prefix). Empty list `[]` = nothing pulled.
2. Push to `main` (a pull request merged is enough). The Deploy workflow publishes it, **live in
   about 12 minutes**.
3. From then on `/trasa/<name>`, its `/okruh` and `/cesty` pages and the `/en/...` copies answer
   "Tento výlet je dočasne stiahnutý" with HTTP 503, `Retry-After`, `noindex`, and links to the
   home page and `/upozornenie` (`worker.ts` checks the list first, `lib/pulledTrips.ts`).
   503 and not 410: "gone" would make search engines forget the page for good.
4. The trip stays in the home and town lists, search and the sitemap until the next data run
   drops it there; to put it back, remove it from the file the same way.

## Safety nets

- **Deploy guard:** `deploy.yml` runs `npm run typecheck` and `npm test` in a `test` job first;
  `deploy` needs it, so a failing check stops the deploy (pushes, data-workflow runs and manual runs alike).
- **Previews refuse writes:** every API route that writes (reviews, feedback, sign-in and sign-up,
  push, visit and event counts) answers 403 `{"error":"preview"}` on a host that is not in
  `COUNTED_HOSTS` (`lib/site.ts`; `lib/previewGuard.ts`). Previews share the live database.
  Router-budget counting (`lib/orsBudget.ts`) still runs there: it counts real router calls.
- **Automatic checks** (a failed run e-mails the repo owner): `site-up.yml`, set to every 30 minutes
  (GitHub really starts it 1-4 times a day, measured 22-25 Nov 2026);
  `weekly-red-flags.yml` (train timetable under 3 weeks left, live build is not `main`);
  `tanap-check.yml` (opens an issue; its fetcher is still a TODO). None of them blocks the data runs.

## Ship batch timer (since 25 Nov 2026)

`ship-batch.yml` ships the open pull request to `main` that carries the label `ship-next-morning`
(checks first, then merge, deploy, database load, a result comment on the pull request). Since
outside review A25 the pull request also needs a comment `/ship <commit>` by the owner or a
collaborator naming its newest commit; only that commit is merged (`--match-head-commit`), never
one pushed later, and never a pull request from a fork. The CI jobs `check` and `pipeline` must
have passed on that commit. It has no
timer of its own: GitHub started this repository's timed jobs hours late or not at all. The site's
Worker starts it instead, every day at 06:30 Slovak time (`lib/shipTimer.ts`, called from the
5-minute cron in `worker.ts`). With no labelled pull request the run ends in a few seconds.

**The token (one-time, and again when it expires).** The Worker needs a GitHub token that may start
workflows in this repository and nothing else:

1. github.com → profile picture → Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token.
2. Token name `turuj-ship-timer`; Expiration: the longest offered (or "No expiration"); Description
   `Cloudflare Worker starts the Ship batch workflow`; Resource owner `Pepuldope`; Repository access
   "Only select repositories" → `Pepuldope/turuj`; Permissions → Repository permissions → Actions:
   "Read and write" (Metadata: Read-only is added by itself). Nothing else. Generate token, copy it.
3. Store it in this repository's Actions secrets: github.com/Pepuldope/turuj → Settings → Secrets and variables →
   Actions → New repository secret; Name `SHIP_BATCH_TOKEN`, Secret: the token; Add secret. (Or in a terminal:
   `gh secret set SHIP_BATCH_TOKEN -R Pepuldope/turuj`, paste at the prompt.) Never put it in a file, a workflow
   or a chat.
4. The next deploy hands it to Cloudflare by itself (last step of `deploy.yml`): it is stored encrypted there and
   survives later deploys. To see whether it arrived: `npx wrangler secret list` in `~/dev/Turuj` (names only), or
   the deploy's log line "Success! Uploaded secret SHIP_BATCH_TOKEN".

**Why not `npx wrangler secret put` by hand (25 Nov 2026):** Cloudflare refuses it while a Worker version newer
than the deployed one exists ("the latest version of your Worker isn't currently deployed"), and every preview
build uploads one. Right after a deploy is the one moment it works, so the deploy does it. **Never use
`wrangler versions secret put` + `wrangler versions deploy` here:** it copies the NEWEST version, which is a
preview build, and deploying that puts preview code (which refuses writes) on turuj.sk.

**When it breaks:** if GitHub refuses the start (expired or deleted token, lost permission), the Worker
e-mails `info@turuj.sk` that morning ("Túruj: Ship batch did not start") and nothing ships; merge the
labelled pull request by hand, make a new token (steps 1-2) and replace the Actions secret (step 3); the next
deploy passes it on. Without the secret the Worker does
nothing at 06:30 and sends no e-mail. Its log line is `[ship] Ship batch workflow: started` (Workers
Logs). A dry run by hand: Actions → Ship batch → Run workflow (the box stays ticked).
