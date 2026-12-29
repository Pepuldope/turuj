# Túruj for iPhone

**Building 1.1? Start with [HANDOFF-1.1.md](HANDOFF-1.1.md)** (Apple account steps, TestFlight, what to check).

The app shows the pages of turuj.sk in its own window and adds what a browser tab can't do:

- **Záznam trasy (OFF in 1.0, back in 1.1).** Switched off by `Bridge.recordingOn = false` (Peter 22 Dec 2026: launch with only what is sure to work); the pages hide it unless `window.TurujApp.features` has `"track"`. To bring it back: set `recordingOn = true`, put `location` back under `UIBackgroundModes` in `Info.plist`, set `recordingInThisVersion = true` in `WalkFlowTests`, and restore the /sukromie lines. When on, the walk is recorded with the phone locked or the app in the background, kept on the phone, and saved as a GPX file through iPhone's share sheet.
- **Live Activity with the way ahead (OFF, for 1.1 after test walks).** While a walk is recorded, the lock screen and the Dynamic Island show where the trail marking changes colour next ("o 650 m prejdite na zelenú značku"), the next stops (huts, springs, viewpoints, the goal) with distance and time, when to be at the goal and the sunset. The page sends the walk's plan with `track.start` (`lib/wayAhead.ts` `livePlan`); the app places each recorded GPS point on it (`Turuj/WalkGuide.swift`, the same rules as `lib/onTrail.ts`) and updates the Live Activity (`Turuj/LiveWalk.swift`), drawn by `TurujWidgets/TrailActivity.swift` from `Shared/TrailActivityAttributes.swift`. No server, no push; works without signal. Switched by `Bridge.liveActivityOn` (needs `recordingOn`). Design: https://claude.ai/artifact/PmPWQY9PCdmCWdB6A4BT8K.
- **Reminders without signal.** "Kedy sa otočiť", "pred západom slnka" and the evening-before reminder are planned on the phone itself, so they come at their time with no connection. A tap opens the trip.
- **Widget with the next trip (after 1.0).** A Home Screen and Lock Screen widget shows the next saved plan: its day, when to leave, the latest to be off the trail (sunset less 30 min) and sunset. See "Widget" below.
- **Saved trips without signal**, as in the home-screen web app: the site's service worker runs in the app because the web view is bound to `turuj.sk` (`WKAppBoundDomains`).

The pages find the app at `window.TurujApp` (put there by `Turuj/Bridge.swift` before the page's own scripts) and talk to it with `await window.TurujApp.call("track.start", { slug, name })`. The page side is `lib/nativeApp.ts` and `components/WalkRecorder.tsx`; in a browser `window.TurujApp` is not there and nothing changes.

## Layout

| Path | What |
|---|---|
| `Turuj.xcodeproj` | Written by hand, no generator. Sources are picked up from the folders below (Xcode 16 "synchronized folders"), so a new file needs no project edit. |
| `TurujWidgets/` | The widget extension: `TurujWidgets` (the bundle), `NextTripWidget` (next saved trip). |
| `Shared/` | Code in both the app and the widget extension: `NextTrips` (the widget's list in the app group). |
| `Turuj.entitlements`, `TurujWidgets.entitlements`, `TurujWidgets-Info.plist` | The app group for both, the extension's Info.plist. |
| `Turuj/` | The app. `WebViewController` (the one screen), `Bridge` (commands from the page), `TrackRecorder` + `TrackStore` + `Track` (the walk and its GPX), `Reminders` (local notifications), `SpikeHarness` (debug only). |
| `TurujTests/` | Unit tests: distance and climb, which fixes are kept, the GPX file, the store. |
| `TurujUITests/` | The walk flow tapped through in the simulator, and the first start without connection. |
| `Info.plist`, `Info-Debug.plist` | Release and Debug settings. Debug also binds `localhost` so the app can show a site on this Mac. Keep the two in step. |
| `AppIcon.svg` | Source of `Assets.xcassets/AppIcon.appiconset/icon-1024.png` (the year-round icon, square, no transparency). |

## Widget

The widget extension is `TurujWidgets/` (target TurujWidgets, `sk.turuj.ios.widgets`). It is the one extension for everything Túruj shows outside its window: the walk's Live Activity is added to the same `WidgetBundle` in its own file. Code both targets compile is in `Shared/`.

How the trips get there: saved trips live in the page's storage, which a widget can't read. So on every page `components/WidgetSync.tsx` sends the plans still ahead (`lib/widgetFeed.ts`, at most 6, only name, day and times, no start place) to the app with `widget.set` each time the saved list changes. The app keeps them in the app group `group.sk.turuj.ios` (`Shared/NextTrips.swift`) and redraws the widget. The widget reads them there, so it works with no signal and with the app closed, and moves to the next plan at midnight (Slovak time). A tap opens `turuj://open?path=/ulozene?otvorit=<plan>`, which opens that plan as a tap in Moje výlety would. App builds without the widget (1.0) don't list `"widget"` in `features`, and the page then sends nothing.

Before the first build with the widget, in the Apple developer account (Webikon's, team WVS6T7YTLN), someone with access to Certificates, Identifiers & Profiles registers:

1. The app group `group.sk.turuj.ios` (Identifiers, App Groups).
2. App Groups switched on for `sk.turuj.ios`, with that group ticked.
3. A new App ID `sk.turuj.ios.widgets` with App Groups on and the same group ticked.

Xcode's automatic signing can do all three by itself when the person signed in to Xcode has that access (Admin, or App Manager with "Access to Certificates, Identifiers & Profiles"). Never with a Personal Team.

## Notifications

Reminders are planned on the phone (`Turuj/Reminders.swift`), so they come without signal. "Time to turn back" and "sunset is close" (group `walk:`) are **Time Sensitive**: they come through Focus and Do Not Disturb, because people walk with Focus on (tester feedback, 27 Dec 2026, C314). The evening-before reminder is not. People can switch Time Sensitive off for Túruj in Settings.

The one message the site sends the app itself is the **forecast-got-worse alert** (`lib/weatherWatch.ts`): from three days before a saved plan's walk the cron asks the forecast again every few hours, and writes at most twice when storms, heavy rain or snow, or strong wind appear in the walk's hours. The page hands the server the plan's watch with the app's push token (`push.token`, `Turuj/PushToken.swift`, `lib/eveNative.ts`); the server sends it by Apple push (`lib/apns.ts`). Nothing is sent until the Cloudflare secrets `APNS_KEY` and `APNS_KEY_ID` hold the push key.

Before the first build with this (1.2), in the Apple developer account: tick **Time Sensitive Notifications** and **Push Notifications** on `sk.turuj.ios`, and make a key with **Apple Push Notifications service (APNs)** under Keys (`Turuj.entitlements` has both entitlements, so signing fails until then).

## Run and test

Needs Xcode 16 or newer. iOS 17 is the oldest supported system.

```sh
# the site on this Mac, for the tests and for trying page changes in the app
npm run dev -- --port 3210

# every test (21 unit, 2 UI); the UI tests take about 6 minutes
xcodebuild test -project ios/Turuj.xcodeproj -scheme Turuj -destination 'platform=iOS Simulator,name=iPhone 17'
```

Or open `ios/Turuj.xcodeproj` in Xcode and press Run. A Debug build takes these launch arguments (Release ignores them all):

| Argument | Effect |
|---|---|
| `-site http://localhost:3210` | Show the site on this Mac instead of turuj.sk. Only `localhost` is accepted. |
| `-open /trasa/sitno` | Start on this page. |
| `-fastReminders` | Debug builds only: every reminder comes 20 s after it is set (then 40 s, 60 s), to test them without waiting. |
| `-walkTest` | Debug builds only: switches walk recording and the Live Activity on, for a test walk before they ship. |
| `-reset` | Start as a freshly installed app: no saved trips, recorded walks or reminders. |
| `-spike save\|cold\|bridge\|track\|shot\|page\|remind` | Scripted checks without tapping; results are printed as `SPIKE …` lines (`xcrun simctl launch --console-pty <device> sk.turuj.ios -spike …`). `save` then `cold` is the saved-trip-without-signal check. `remind` plans a reminder 6 s ahead and prints the phone's notification settings and what it delivered. |

What was checked in the iPhone 17 simulator (iOS 27.2) on 5 Dec 2026: all 15 tests pass against the site on this Mac; against live turuj.sk a trip saved in about 30 s and, from a cold start with no network, the saved trip and Moje výlety opened and an unsaved page showed "Ste bez signálu".

## Upload to TestFlight

Who can: a member of Webikon's team in App Store Connect with the role App Manager (or Admin), access to Certificates, Identifiers & Profiles, and access to the cloud-managed distribution certificate. In Xcode, sign in with that account under **Settings › Accounts**. The team is always Webikon s.r.o., never a Personal Team.

1. Page changes the build needs are live on turuj.sk (the app shows the live site).
2. On an up-to-date `main`, raise the build number: `CURRENT_PROJECT_VERSION` in `Turuj.xcodeproj/project.pbxproj`, the same number for every target. Apple takes each number once per version. Commit it.
3. Archive and upload, from the repository's folder:

```sh
xcodebuild archive -project ios/Turuj.xcodeproj -scheme Turuj -configuration Release \
  -destination 'generic/platform=iOS' -archivePath ios/build/Turuj.xcarchive -allowProvisioningUpdates

xcodebuild -exportArchive -archivePath ios/build/Turuj.xcarchive \
  -exportOptionsPlist ios/ExportOptions-TestFlight.plist -exportPath ios/build/export -allowProvisioningUpdates
```

It ends with "Upload succeeded". Apple then processes the build and e-mails if something is wrong. When it shows under TestFlight in App Store Connect, add it to the internal testing group. By hand in Xcode: **Product › Archive**, then **Distribute App › TestFlight Internal Only**.

These builds are for internal testers only and can't be sent to App Review. For a build that can go to App Review, export with `ios/ExportOptions-AppStore.plist` instead (it still shows in TestFlight first), or in Xcode **Distribute App › App Store Connect**.

- "No Accounts", or a keychain error -25308: Xcode's saved login is broken. Sign in again under **Settings › Accounts**.
- An e-mail "ITMS-90683: Missing purpose string": the app's code can reach something private that `Info.plist` has no text for. Add the key it names to `Info.plist` and `Info-Debug.plist`, raise the build number and upload again. (Build 3 was refused for `NSHealthShareUsageDescription`: Apple wants it even though Túruj never reads Health.)

## Before the App Store

Nothing here has run on a real iPhone or been uploaded. Still to do, most of it needs the Apple Developer account:

1. **Deploy the page side first.** The record, reminder and screen controls live in the site's pages. Until they are live on turuj.sk, the app shows the site as it is today, without them.
2. **Apple Developer Program:** the app is published from Webikon s.r.o.'s account, and the project's team is set to it (22 Dec 2026). Never build with a Personal Team: that takes the identifier away from Webikon's account.
3. **`sk.turuj.ios`** is the app's identifier, registered in Webikon's account (`sk.turuj.app` was already taken by another Apple team). It cannot change after the first upload.
4. **A real iPhone:** a walk of an hour or more with the phone locked (battery, gaps in a valley), a reminder with no signal, and the location question on iOS 17 to 26, where the web view asks a second time, naming turuj.sk (iOS 27 asks once).
5. **Sign-in.** Google sign-in is hidden in the app: Google refuses it inside an app's window, and Apple asks for Sign in with Apple wherever Google is offered (guideline 4.8). People sign in with their e-mail. Bringing Google back means the system sign-in sheet plus Sign in with Apple, on the app and the server.
6. **Privacy.** Check `Turuj/PrivacyInfo.xcprivacy` and the App Store "App Privacy" answers against `/sukromie`, and add the recorded walk (kept on the phone only) and the on-phone reminders to `/sukromie`.
7. **Listing.** Texts, review notes, privacy and age rating answers: `ios/app-store.md`. Screenshots: 1320×2868.
8. **Review notes.** Say what is native in 1.0 (reminders planned on the phone, which arrive without signal; saved trips open without signal), that location is used only while the app is open, and that no account is needed.

## Known limits

- iPhone and iPad (from 1.2): on iPad full screen in every orientation and in Split View / Stage Manager windows. The widget works on iPad; iPad has no Live Activities, so recording runs without the lock screen card there.
- The evening-before reminder's weather line is the forecast from the last time the trip was open in the app; the web version asks for a fresh forecast at 19:00.
- A recording ends if iPhone closes the app in the background; what was recorded until then is kept and shows in Moje výlety at the next start.
- Reminders set in the app are separate from those set in a browser on the same phone.
