<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Túruj project rules (read before changing code)

Outside review A38 (6 Dec 2026). Each rule names the test or check that holds it.

## Time and safety
- All dates and times are **Slovak wall-clock time**, whatever the machine's zone. Use `lib/zoned.ts` (`wallClock`, `zonedDate`, `clock`, `hourOf`). Never use local `Date` getters or setters (`getHours`, `getDate`, `setHours`…) in app code: lint refuses them (`eslint.config.mjs`), and CI runs the tests a second time with `TEST_TZ=America/New_York` (`.github/workflows/ci.yml`).
- Every "be back by", "latest start" or "be at the goal by" time keeps `SAFE_MARGIN_MIN` (30 min) before sunset (`lib/dayPlan.ts`; `lib/dayPlan.test.ts`, `lib/onTrail.test.ts`, `lib/tripAnswers.test.ts`).
- Never offer a time that puts the walk into the dark (`lib/kedyTimeline.test.ts`, `lib/kedyWarnings.test.ts`).
- Missing closure data never reads as "open". Rules not checked for 13 months show as unverified (`lib/closures.test.ts`, `lib/eve.test.ts`).
- Sunset warnings are one line, never blockers. No green "stihnete" verdicts on saved plans.

## Language
- Site text is Slovak. Every string shown through `t()` needs its English line in `lib/en.ts` (`lib/en.test.ts`).
- Every page has an `/en` twin.

## Budgets (free Cloudflare plan)
- At most 5 deploys a day. Workflow-only and docs-only changes don't deploy (`deploy.yml` paths-ignore). Batch fixes.
- Workers: 10 ms CPU and 50 subrequests a request. D1: 100k row writes a day, at most one full trip load a day. Email: 100 a day. Sync, code emails and anonymous writes have daily caps (`lib/dayBudget.ts`; `lib/dayBudget.test.ts`). The cron's pushes fit the subrequest budget (`lib/pushPlan.test.ts`).
- Free tools by default. Paid options are marked as extras.

## Data and privacy
- Trip data comes from the weekly pipeline (`pipeline/`). Home loads `public/data/home-list.json`, packed from `trips/list.json`: keep the packer, the unpacker and their test in sync.
- Never scrape cp.sk and never call a Google transit API from the app.
- No personal data in URLs, logs or analytics events. Never commit secrets (ORS_API_KEY, Cloudflare tokens, Mapillary).
- New outside services must be added to the CSP in `next.config.ts`.

## Process
- iPhone app 1.1 (24 Dec 2026): `ios/HANDOFF-1.1.md` is the open task list for whoever builds the app in Xcode (Apple account setup, TestFlight, phone checks). Read it first when working on `ios/`.
- Tests: `npm test` (Vitest, `lib/**/*.test.ts`), `npm run typecheck`, `npm run lint`. Pipeline: `python -m pytest -q pipeline/tests`.
- Show visual changes to Peter as a clickable prototype before building them.
- Peter's past complaints (23 Dec 2026): before showing a preview, read the "Regression check" and "Device check" tables in the Preview run summary and fix every red row (the device check tries every page on phones, the iPhone app, foldables, iPads both ways round, laptops and monitors: `scripts/devices.mjs`; all three checks run against a local copy on the GitHub machine, never against workers.dev or turuj.sk, which share one free 100k Workers requests a day); then go through `docs/taste-checklist.md`. A new clear bug from Peter gets a check in `scripts/regression-check.mjs` + a row in `docs/regressions.md` in the same PR as its fix. Newest comment wins: retire old rows, don't bend them.
- Failure emails (16 Dec 2026): never add a workflow file for a one-off check: use `.github/workflows/probe.yml` (always ends green, result in its summary). A "Weekly trip data" run on your branch also ends green when a check fails: look for "BRANCH REBUILD FAILED" in its summary before trusting it. Every failed run emails Peter (threads act as him), so a failure must mean something real broke. `.githooks/pre-push` runs lint, type check and tests before every push that touches code (switched on by `.claude/settings.json`); never push with `--no-verify` to get round a red check.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
