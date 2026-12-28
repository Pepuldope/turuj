# iPhone app 1.1: to do in Xcode and App Store Connect

**For the person doing the Xcode builds (and their AI): this is the open task list for Túruj 1.1.**
Written 24 Dec 2026. Once you've done a step, tick it here in a commit, or tell Peter.

1.1 adds three things to the 1.0 that's on the App Store:

| What | State in this build |
|---|---|
| **Home Screen widget** with the next saved trip | On |
| **Walk recording + Live Activity**: the walk is recorded with the phone locked, and the lock screen and Dynamic Island show the next trail sign ("o 650 m prejdite na zelenú značku"), the next stops, when to be at the goal and sunset | **On in TestFlight only** (`Bridge.walkTest`). Off in App Store installs until it has been tested on real walks |
| **Apple Health**: a finished walk is saved as a hike | Prepared, stays off (`Bridge.healthOn = false`). Only the Apple account step below is needed now |

**Status 25 Dec 2026:** #384 is merged, so the code is on `main`. The app group and the widget's App ID are registered (section 1, except HealthKit). Build 3 was refused for a missing Health text; **1.1 (4)** has it and is the build for TestFlight, internal testers only. Peter tried 1.1 (4) on 25 Dec: everything works, but the look of the permission prompts, the widget and the live card needed work. That polish is #416, on `main`. **26 Dec:** Peter now does the Xcode work himself (App Manager on Webikon's account). Build number is 5 on `main`, with the two code review fixes below. **Next: Peter archives and uploads build 5** (section 3), then section 4. The 30-minute test walk has not been done yet.

## 1. Apple developer account (once, ~10 min)

In Webikon's account (team `WVS6T7YTLN`), go to developer.apple.com, then **Account › Certificates, Identifiers & Profiles › Identifiers**. You need Admin access, or App Manager with "Access to Certificates, Identifiers & Profiles".

1. Click **+**, choose **App Groups**, then **Continue**. Description `Túruj`, identifier `group.sk.turuj.ios`. Click **Continue**, then **Register**.
2. Open the identifier `sk.turuj.ios`. Tick **App Groups**, click **Configure**, tick `group.sk.turuj.ios`, then **Continue** and **Save**. In the same list, tick **HealthKit** (needed later for Health, it does nothing yet) and click **Save**. Apple warns that profiles become invalid. That's expected, and Xcode makes new ones.
3. Click **+**, choose **App IDs › App**. Description `Túruj Widgets`, Explicit Bundle ID `sk.turuj.ios.widgets`. Tick **App Groups** and configure it with `group.sk.turuj.ios`. Click **Continue**, then **Register**.

Xcode's automatic signing can do steps 1 to 3 itself on the first build. Doing them here first avoids signing errors. Never build with a Personal Team: it takes the identifiers away from Webikon's account.

## 2. Build on a real iPhone first (~10 min)

1. `git switch main && git pull`, then open `ios/Turuj.xcodeproj`.
2. Under **Signing & Capabilities**, check that both targets, **Turuj** and **TurujWidgets**, show team Webikon s.r.o. with no red errors.
3. Plug in an iPhone, pick it at the top, and press **▶**. To test recording from Xcode, add `-walkTest` under **Product › Scheme › Edit Scheme › Run › Arguments**. TestFlight doesn't need it.
4. Quick check: on the Home Screen, long-press, **+**, search "Túruj" and add the widget. It shows a saved trip. In the app, open **Moje výlety › Začať výlet › Spustiť záznam** and lock the phone. The Live Activity should appear.

Red errors: send their text or a screenshot to Peter.

## 3. Upload to TestFlight (~30 min, mostly waiting)

The app shows the live turuj.sk, so the page side must be deployed before a build is tested: without it the widget stays empty and the Live Activity never starts.

1. At the top of Xcode, set the destination to **Any iOS Device (arm64)**.
2. **Product › Archive**. The Organizer window opens when it's done.
3. **Distribute App › TestFlight Internal Only › Distribute**. This upload includes the widget extension.
4. In App Store Connect, open the Túruj app, then **TestFlight**. The build shows up after about 15 to 30 minutes of processing.
5. Under **Internal Testing**, add a group, add Peter as a tester, and add the build. Internal testers need no Apple beta review. Peter gets an e-mail and installs the build with the **TestFlight** app.

**Don't send 1.1 for App Review from this build.** Recording is off for App Store installs, but `Info.plist` declares background location, and Apple rejects unused background modes (2.5.4). See "Shipping to the App Store" below.

## 4. What Peter checks on his phone (TestFlight build)

- [ ] Widget: add it. It shows the next saved trip and opens it on a tap.
- [ ] Reminders still arrive (as in 1.0).
- [ ] A test walk of 30+ minutes past a change of trail colour, with the phone locked most of the time:
  - [ ] the blue location pill stays on, and the walk is in Moje výlety afterwards, with its distance
  - [ ] the lock screen card shows the next trail sign and stop, and its distance goes down as you walk
  - [ ] the Dynamic Island (with another app open) shows the two trail signs and the distance
  - [ ] a tap on the card opens the trip; **Ukončiť** ends the card
  - [ ] battery use is acceptable
- [ ] Note anything wrong, with the time it happened.

New in build 5 (#416, the new look):
- [ ] Widget: the new card, in light and dark mode, also on a day with no trip saved.
- [ ] Live card on the lock screen: light card in light mode, dark card in dark mode, text readable in both.
- [ ] First recording only: the **Pred prvou túrou** screen appears before the location prompt and explains it. The location (and Health) prompts show the new texts. It doesn't come back on the second recording.

## Code review fixes for this build (Peter, 26 Dec 2026)

- [x] `ios/Turuj/Reminders.swift`: answer "planned" only once `UNUserNotificationCenter.add` has come back without an error for every reminder (else "failed"), and report the time each one was really set for.
- [x] A small test (`lib/nativeBridge.test.ts`) that the bridge calls the site uses (`lib/nativeApp.ts`: `reminders.set`, `reminders.cancel`, `settings.open`, `track.*`, `widget.set`, `live.turned`, `info`) are all still answered by `ios/Turuj/Bridge.swift`, so a site deploy can't break the installed app unnoticed.

## Shipping to the App Store

**26 Dec 2026:** Peter decided to ship recording and the Live Activity in 1.1 without a test walk. Steps 1 to 3 are done on `main`; build 6 is uploaded with `ios/ExportOptions-AppStore.plist`. Screenshots (step 6) are on the 1.1 page in App Store Connect.

1. In `ios/Turuj/Bridge.swift`, set `recordingOn` and `liveActivityOn` to `true` (in place of `walkTest`).
2. In `ios/TurujUITests/WalkFlowTests.swift`, set `recordingInThisVersion = true`. Port `localhost:9` becomes `:3999` (WebKit blocks port 9).
3. Website: put the walk recording lines back into `/sukromie` and `/en/privacy` (the recorded walk stays on the phone).
4. App Store Connect, App Privacy: location is still used only in the app. Check that the answers match.
5. Review notes: say the app records hikes in the background, with the walk shown in a Live Activity, and that the walk stays on the phone.
6. Screenshots (Peter accepted them on 24 Dec; he has the files): first the three new ones, `turuj-1-neplanuj-turuj.png`, `turuj-2-spat-za-svetla.png` and `turuj-3-bez-signalu.png`, then numbers 2, 3 and 4 of the 24 Dec set. Size 1320×2868.
7. Bump the build number, Archive, upload, then **Add for Review**.

Health ships later: step 2 in `ios/HEALTH.md` (the HealthKit keys in `Turuj.entitlements`), plus a website button, are still to do.
