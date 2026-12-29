# Apple Health (from 1.3)

A finished walk recorded in the app can be saved to the iPhone's **Health** app as a **hiking workout** with its
start and end time, distance, climb and route on a map. Túruj only writes; it never reads anything from Health.

Status (28 Dec 2026): **switched on for 1.3** (`Bridge.healthOn = true`, HealthKit keys in `Turuj.entitlements`, build 1.3 (11)). Compiled and unit-tested on a GitHub Mac; saving to Health is checked by Peter from TestFlight. It needs walk recording (`Bridge.recordingOn`, on since 1.1).

## What is in the code

| File | What |
|---|---|
| `Turuj/HealthExport.swift` | Asks for write permission (workouts, routes, walking distance) and saves the workout with `HKWorkoutBuilder` + a route builder. `HealthMath` = the plain arithmetic (minute-long distance pieces, start/end, climb), tested. |
| `Turuj/Bridge.swift` | `health.status {id}` → `{ permission: "unavailable"/"ask"/"allowed"/"denied", saved }`; `health.save {id}` → `{ state: "saved"/"already"/"denied"/"unavailable"/"empty"/"running"/"error" }`. Feature `"health"` only when recording and Health are both on. |
| `Info.plist`, `Info-Debug.plist` | `NSHealthUpdateUsageDescription` (the Slovak line in the permission sheet). |
| `Turuj.entitlements` | The app's entitlements (wired in since the widget: app group). The HealthKit keys are **not in it yet** (see below). |
| `TurujTests/HealthTests.swift` | The distance pieces add up to the walk's length, start/end, climb, no workout for short or running walks. |

What a workout gets: activity Hiking, outdoor, distance as ~1-minute samples (so Health can show pace), climb
(`HKMetadataKeyElevationAscended`), the route, sync id `turuj-<walk id>` so the same walk is never there twice.
No calories and no heart rate: the phone can't measure them and Apple forbids writing guessed health data (5.1.3(ii)).

What it needs from a finished walk (agreed with the tracking work): `TrackMeta` with `id`, `startedAt`, `endedAt` and
the points file (lat, lon, height, time, accuracy). Nothing else.

## Switching it on: who does what

1. **Webikon (account holder) or Peter with App Manager + certificates access:** in developer.apple.com →
   Certificates, Identifiers & Profiles → Identifiers → `sk.turuj.ios` → tick **HealthKit** → Save. Free.
2. **Code:** add the HealthKit keys to `Turuj.entitlements` (already wired into the project for the widget's app group):
   `com.apple.developer.healthkit` = true and `com.apple.developer.healthkit.access` = empty array (or Xcode → target
   Turuj → Signing & Capabilities → + Capability → HealthKit, which does the same), then `Bridge.healthOn = true`.
   Doing this before step 1 makes signing fail.
3. **Site (PR 406):** "Uložiť do Zdravia" on each recorded walk in Moje výlety (`components/WalkRecorder.tsx`
   `RecordedWalks`, `lib/nativeApp.ts` `canSaveToHealth` / `saveToHealth`), shown only when `TurujApp.features` has
   `"health"`; English lines in `lib/en.ts`; an "Apple Zdravie" paragraph in `/sukromie` and its English twin.
   Merge it with the app update that turns recording on, so the privacy page doesn't describe it too early.
4. **App Store Connect:** App Privacy answers do **not** change (Health data never leaves the phone through Túruj,
   so it is not "collected"). Add one line to the description and the review notes: "Saves recorded hikes to Apple
   Health (write only)". Apple asks that the Health link is clear in the app (2.5.1): the button text does that.
5. **Peter on a real iPhone (only he can):** record a short walk, tap the button, allow in the sheet, then open
   Health → Browse → Activity → Workouts: a Túruj hike with map, distance and climb. Tap again: no second copy.
   In Fitness the hike shows too.

## Apple rules that apply

- 5.1.3(i): no Health data for ads, marketing or data mining; say what we write. (2.5.1: HealthKit only for health
  and fitness, and it must work with the Health app.)
- 5.1.3(ii): no false or guessed data, no personal health data in iCloud.
- 5.1.1: privacy policy must cover it (step 3).

## Not doing (and why)

- **Strava:** Strava imports from Health only workouts made by Apple's own Workout app, not other apps' hikes, so
  Health does not get our walks into Strava. Its API is free but a new app may connect only 1 athlete (10 by
  self-upgrade); more needs a review that has taken weeks to months in 2026, and the token exchange needs our server.
  Until then the GPX share already in the app works for Strava (upload on strava.com), Garmin, Komoot and Mapy.com.
- **Reading from Health** (steps, heart rate): nothing in Túruj needs it, and it adds a second permission and
  stricter review.

## Build 12 (28 Dec 2026): testable at home, asks once, saves by itself

Peter: "I was not able to test it", "it is kind of deep", "I would want it to activate itself". Design: https://claude.ai/artifact/NTvwii1A953kxTxpz3BWpa

- `health.ask`: Apple's Health sheet without a walk. The Nastavenia switch "Ukladať túry do Zdravia" calls it the moment it is turned on.
- `health.auto {on}`: the app's own copy of that switch (UserDefaults `healthAuto`). With it on, `track.stop` saves the walk to Health itself. The page's save after it answers "already" (one workout: `saving` set + `healthSavedTracks`).
- Feature `healthAuto` tells the page this build has both. Older builds keep the page-only path.
- After the first kept walk, the page asks once: "Ukladať túry do Zdravia?" (Áno, ukladať / Teraz nie; `turuj-health-asked`).
- "Sitno: ste na štarte?" at the plan's start time: a local notification planned with the evening reminder (`lib/eveNative.ts` startReminder, kind `start`). Tap opens `/ulozene?na-trase=<plan>&zaznam=1`, which starts recording. No new permission (Peter picked the planned time over "Always" location).

Test at home: TestFlight build 12 → Nastavenia → turn on "Ukladať túry do Zdravia" → Apple's sheet → allow → the pill says Povolené. Then record a 2-minute walk around the block, end it, and look in Zdravie → Prehľadávať → Aktivita → Tréningy.
