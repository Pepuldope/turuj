# Regression list: Peter's past bug reports, checked automatically

Started 23 Dec 2026 (Peter: "test the current version against all of the things that I said were wrong").
Each row is a mistake Peter reported on a preview or the live site. It is checked again on every preview, so
the same mistake can't come back on another page or in a later change.

- **Browser checks (R..)**: `scripts/regression-check.mjs`. The Preview workflow runs them on every preview of a
  `claude/*` branch. A failed check is a yellow warning and a table in the run summary, never a failed run (a failed run
  emails Peter, failed-runs rule). Run by hand: `node scripts/regression-check.mjs http://localhost:3000 [R05 R08 …]`.
- **Text checks (S..)**: `lib/regressions.test.ts`, part of `npm test` (pre-push hook and CI).
- **Older rules (U..)**: already held by unit tests; listed so the whole history is in one place.
- **Taste** ("too cramped", "too AI-y"): a browser can't judge it. See `docs/taste-checklist.md`.

**How a thread uses it.** Before showing Peter a preview, read the "Regression check" table in the Preview run
summary. Fix every ❌ row first. A 🟡 row measures a rule with exceptions: look at it and say so if it stays.
When Peter reports a new clear bug, add a check (next free id, his words, the date) in the same PR as the fix.
**Newest comment wins:** when Peter changes his mind, retire the old row (`retired: "<date>, why"` in the
script, ~~struck through~~ here) instead of bending it.

| Id | Peter reported | What is checked |
|---|---|---|
| R01 | 8 Nov 2026 (C118): tapping the search bar on the phone zooms the site in | Every text field on a phone is at least 16 px (home, trip, steps, compare, Moje výlety, town page) |
| R02 | 8 Nov 2026 (C101): "Hľadať výlet alebo pohorie" cut off at 360 and 390 px | Placeholders fit their box at 360 and 390 px |
| R03 | 10 Dec 2026 (C278): "I can't swipe left to go back" | No overscroll-behavior-x none/contain on the page or its tall columns on computers |
| R04 | 1 Dec 2026 (C260): iPad landscape panel wobbled sideways | No tall panel scrolls sideways at 1180x820 |
| R05 | 16 Dec and 23 Dec 2026: back must go one step back | Phone: Ďalej, Späť and the phone's own Back land on the right step |
| R06 | 23 Dec 2026: desktop step pages | The same on a computer |
| R07 | 23 Dec 2026: back fixed on one page, still wrong on the compare page | /cesty Späť links to and lands on #krok-1 |
| R08 | 23 Dec 2026: "Naplánovať výlet" reloaded the page | Phone and computer: no reload, step 1 opens |
| R09 | 1 Dec 2026 (C259): "4 clicks before All trips appeared" | Trying routes doesn't grow the back history |
| R10 | 28 Nov 2026 (C239): Moje výlety ↔ trip back-link loop | Moje výlety's back link never points at a trip |
| R11 | 15 Nov 2026 (C170, C99): trip from a town page | ?z=<town> shows "Okolo <town>" back to the town page |
| R12 | 8 Nov 2026 (C100): town rows opened scrolled to the far right | Every sideways row starts at its left end (3 towns, 1280 px) |
| R13 | 15 Nov 2026 (C166): back button on top of the kind pill | Phone: the back pill overlaps nothing, with a very long trip name |
| R14 | 23 Dec 2026: hand cursor on buttons | Every button, link, switch and summary shows the hand on a computer |
| R15 | 8 Nov 2026 (C115, C120): double outline on the search fields | A focused field never has a border plus a separate outline |
| R16 | 15 Dec 2026: no inset highlight on "Použiť moju polohu" | No inset shadow resting, on hover or on focus |
| R17 | 15 Nov 2026 (C164): every page in English | 18 pages each have an /en twin in English |
| R18 | 22 Dec 2026 (C295), 15 Nov (C164): no Slovak left on the English site | English trip page and steps show no Slovak button words |
| R19 | 23 Dec 2026 (React key warning), 22 Oct (buggy first visit) | No script errors or React warnings on 9 page loads |
| R20 🟡 | 23 Dec 2026 16:59: computer steps fit the screen, scroll only for long lists | Steps 1-4 at 1366x860 don't scroll (soft: a long list may) |
| R21 | 16 Dec 2026: 44 px tap targets | Phone step pages: Späť, Ďalej and the round back button are 44 px or more (the step bar's dots and the "Ešte N nižšie" pill were Peter's own smaller picks) |
| R22 | 24 Dec 2026 (iPhone app and web): the first tap after a load or refresh does nothing | Phone home: the first tap works, the map starts only after the tap is over and still comes |
| R23 | 24 Dec 2026: other routes of a place had no photo at the top | Kamzík's three routes all show the same place photo |
| R24 | 24 Dec 2026: big "Naplánovať výlet" on the first screen, full map under it | Computer intro at 1366x643: the big button ends inside the window, map at least 300 px |
| R25 | 24 Dec 2026: intro map showed the routes but not where they lead | The map card shows the goal pin (`[data-kind="goal"]`) |
| R26 | 24 Dec 2026 (a tester): "Áno, zapísať" did nothing; the "Na trase uvidíte" cards looked tappable but were not | Kamzík intro, phone and computer: the link opens the visit window; the sights have no box and no button (Peter's pick C) |
| R27 | 24 Dec 2026 (custom route on the phone): tops cut off, next-step button at the end of the list, car park list open, "more below" only at the end, no pull tab, top bar taller than the normal steps | Phone custom route start step: Ďalej in the bottom bar on the first screen, pull tab, at most 3 car parks + "Zobraziť ďalšie", the "nižšie" pill when the step goes on, map starts where the normal step 1's does (not lower). The same kinds of mistakes on every page and screen: `scripts/device-check.mjs` |
| R28 | 27 Dec 2026: the English choice is lost after closing the app and opening it again | iPhone app (stubbed): English in the menu, reopen on the Slovak start page, lands on /en; Slovensky sticks too |
| R29 | 27 Dec 2026 (iPad app): "ipad works in vertical mode like a big phone, and in horizontal like pc" | iPad Pro 13 upright (1032 px, touch): phone layout on home and trip page; sideways and a tall computer window: computer layout |
| R30 | 27 Dec 2026 (iPad app): content only in the middle 80%, "no other app or mainstream app has this problem" | Upright iPad Pro 13 and iPad Air: home and trip page headers run edge to edge (cards and maps follow the page width with 24 px margins) |
| R31 | 28 Dec 2026: Slovak counts on Nastavenia had the wrong word form for low numbers ("1 uložené výlety") | Nastavenia with one saved trip says "1 uložený výlet", "0 máp offline", "z 1 uloženého výletu" |
| R32 | 29 Dec 2026: on a planning step people touch the map straight away, but the first touch only grew the map; the drag itself did nothing | Phone step 1: a finger drag that starts on the resting map grows it and moves the map with the finger (a pin follows within 12 px) |
| R33 | 30 Dec 2026: Moje výlety cards had up to five same-weight buttons, and "Odstrániť" deleted a plan in one tap | A future plan card shows at most 3 buttons and no "Začať výlet"; "Zrušiť plán" in the "⋯" window asks "Áno, zrušiť plán" first |
| R35 | 31 Dec 2026 (iPhone app): opening the app again "starts on a weird page or kind of sends in a ghost input" | Phone home in the app with a saved trip and a start: visible layout shift under 0.05 in the first 5 s, and Moje výlety ends up shown |
| S01 | 29 Nov 2026: "link", NEVER "odkaz" | No "odkaz" anywhere in site text (3 pages fixed when this was added) |
# Regression list: Peter's past bug reports, checked automatically

Started 23 Dec 2026 (Peter: "test the current version against all of the things that I said were wrong").
Each row is a mistake Peter reported on a preview or the live site. It is checked again on every preview, so
the same mistake can't come back on another page or in a later change.

- **Browser checks (R..)**: `scripts/regression-check.mjs`. The Preview workflow runs them on every preview of a
  `claude/*` branch. A failed check is a yellow warning and a table in the run summary, never a failed run (a failed run
  emails Peter, failed-runs rule). Run by hand: `node scripts/regression-check.mjs http://localhost:3000 [R05 R08 …]`.
- **Text checks (S..)**: `lib/regressions.test.ts`, part of `npm test` (pre-push hook and CI).
- **Older rules (U..)**: already held by unit tests; listed so the whole history is in one place.
- **Taste** ("too cramped", "too AI-y"): a browser can't judge it. See `docs/taste-checklist.md`.

**How a thread uses it.** Before showing Peter a preview, read the "Regression check" table in the Preview run
summary. Fix every ❌ row first. A 🟡 row measures a rule with exceptions: look at it and say so if it stays.
When Peter reports a new clear bug, add a check (next free id, his words, the date) in the same PR as the fix.
**Newest comment wins:** when Peter changes his mind, retire the old row (`retired: "<date>, why"` in the
script, ~~struck through~~ here) instead of bending it.

| Id | Peter reported | What is checked |
|---|---|---|
| R01 | 8 Nov 2026 (C118): tapping the search bar on the phone zooms the site in | Every text field on a phone is at least 16 px (home, trip, steps, compare, Moje výlety, town page) |
| R02 | 8 Nov 2026 (C101): "Hľadať výlet alebo pohorie" cut off at 360 and 390 px | Placeholders fit their box at 360 and 390 px |
| R03 | 10 Dec 2026 (C278): "I can't swipe left to go back" | No overscroll-behavior-x none/contain on the page or its tall columns on computers |
| R04 | 1 Dec 2026 (C260): iPad landscape panel wobbled sideways | No tall panel scrolls sideways at 1180x820 |
| R05 | 16 Dec and 23 Dec 2026: back must go one step back | Phone: Ďalej, Späť and the phone's own Back land on the right step |
| R06 | 23 Dec 2026: desktop step pages | The same on a computer |
| R07 | 23 Dec 2026: back fixed on one page, still wrong on the compare page | /cesty Späť links to and lands on #krok-1 |
| R08 | 23 Dec 2026: "Naplánovať výlet" reloaded the page | Phone and computer: no reload, step 1 opens |
| R09 | 1 Dec 2026 (C259): "4 clicks before All trips appeared" | Trying routes doesn't grow the back history |
| R10 | 28 Nov 2026 (C239): Moje výlety ↔ trip back-link loop | Moje výlety's back link never points at a trip |
| R11 | 15 Nov 2026 (C170, C99): trip from a town page | ?z=<town> shows "Okolo <town>" back to the town page |
| R12 | 8 Nov 2026 (C100): town rows opened scrolled to the far right | Every sideways row starts at its left end (3 towns, 1280 px) |
| R13 | 15 Nov 2026 (C166): back button on top of the kind pill | Phone: the back pill overlaps nothing, with a very long trip name |
| R14 | 23 Dec 2026: hand cursor on buttons | Every button, link, switch and summary shows the hand on a computer |
| R15 | 8 Nov 2026 (C115, C120): double outline on the search fields | A focused field never has a border plus a separate outline |
| R16 | 15 Dec 2026: no inset highlight on "Použiť moju polohu" | No inset shadow resting, on hover or on focus |
| R17 | 15 Nov 2026 (C164): every page in English | 18 pages each have an /en twin in English |
| R18 | 22 Dec 2026 (C295), 15 Nov (C164): no Slovak left on the English site | English trip page and steps show no Slovak button words |
| R19 | 23 Dec 2026 (React key warning), 22 Oct (buggy first visit) | No script errors or React warnings on 9 page loads |
| R20 🟡 | 23 Dec 2026 16:59: computer steps fit the screen, scroll only for long lists | Steps 1-4 at 1366x860 don't scroll (soft: a long list may) |
| R21 | 16 Dec 2026: 44 px tap targets | Phone step pages: Späť, Ďalej and the round back button are 44 px or more (the step bar's dots and the "Ešte N nižšie" pill were Peter's own smaller picks) |
| R22 | 24 Dec 2026 (iPhone app and web): the first tap after a load or refresh does nothing | Phone home: the first tap works, the map starts only after the tap is over and still comes |
| R23 | 24 Dec 2026: other routes of a place had no photo at the top | Kamzík's three routes all show the same place photo |
| R24 | 24 Dec 2026: big "Naplánovať výlet" on the first screen, full map under it | Computer intro at 1366x643: the big button ends inside the window, map at least 300 px |
| R25 | 24 Dec 2026: intro map showed the routes but not where they lead | The map card shows the goal pin (`[data-kind="goal"]`) |
| R26 | 24 Dec 2026 (a tester): "Áno, zapísať" did nothing; the "Na trase uvidíte" cards looked tappable but were not | Kamzík intro, phone and computer: the link opens the visit window; the sights have no box and no button (Peter's pick C) |
| R27 | 24 Dec 2026 (custom route on the phone): tops cut off, next-step button at the end of the list, car park list open, "more below" only at the end, no pull tab, top bar taller than the normal steps | Phone custom route start step: Ďalej in the bottom bar on the first screen, pull tab, at most 3 car parks + "Zobraziť ďalšie", the "nižšie" pill when the step goes on, map starts where the normal step 1's does (not lower). The same kinds of mistakes on every page and screen: `scripts/device-check.mjs` |
| R28 | 27 Dec 2026: the English choice is lost after closing the app and opening it again | iPhone app (stubbed): English in the menu, reopen on the Slovak start page, lands on /en; Slovensky sticks too |
| R29 | 27 Dec 2026 (iPad app): "ipad works in vertical mode like a big phone, and in horizontal like pc" | iPad Pro 13 upright (1032 px, touch): phone layout on home and trip page; sideways and a tall computer window: computer layout |
| R30 | 27 Dec 2026 (iPad app): content only in the middle 80%, "no other app or mainstream app has this problem" | Upright iPad Pro 13 and iPad Air: home and trip page headers run edge to edge (cards and maps follow the page width with 24 px margins) |
| R31 | 28 Dec 2026: Slovak counts on Nastavenia had the wrong word form for low numbers ("1 uložené výlety") | Nastavenia with one saved trip says "1 uložený výlet", "0 máp offline", "z 1 uloženého výletu" |
| R32 | 29 Dec 2026: on a planning step people touch the map straight away, but the first touch only grew the map; the drag itself did nothing | Phone step 1: a finger drag that starts on the resting map grows it and moves the map with the finger (a pin follows within 12 px) |
| R33 | 30 Dec 2026: Moje výlety cards had up to five same-weight buttons, and "Odstrániť" deleted a plan in one tap | A future plan card shows at most 3 buttons and no "Začať výlet"; "Zrušiť plán" in the "⋯" window asks "Áno, zrušiť plán" first |
| R35 | 31 Dec 2026 (iPhone app): opening the app again "starts on a weird page or kind of sends in a ghost input" | Phone home in the app with a saved trip and a start: visible layout shift under 0.05 in the first 5 s, and Moje výlety ends up shown |
| S01 | 29 Nov 2026: "link", NEVER "odkaz" | No "odkaz" anywhere in site text (3 pages fixed when this was added) |
| ~~S02~~ | AGENTS.md: no green "stihnete" verdicts on saved plans | Retired 23 Dec 2026 before it ran: "Stihnete to za svetla" is right on the live planner; the rule is only about saved plans, which a text search can't tell apart |
| S03 | positioning rule | The site never promises a "bezpečný výlet / túra / trasa" |
| S04 | 16 Nov 2026 (C174): "pre deti" scares people off | The kids tag is "aj pre deti" |
| S05 | 23 Dec 2026: Naplánovať reloaded (Next reloads on a made-up popstate) | No `new PopStateEvent` in app code |
| S06 | 22 Dec 2026 (C295): "Have you ever been here?" | Not in the English lines |
| S07 | 22 Oct 2026: a toggle says what it does, not its state | No "Zapnuté" / "Vypnuté" labels |
| S08 | 26 Dec 2026: "show more" on the custom routes page had no animation | Every "Zobraziť ďalšie / menej" button is the shared `ShowMore`, its rows are `Reveal`s (`lib/regressions.test.ts`) |
| S09 | 26 Dec 2026 (animation check): FAQ answers popped open | Every `<details>` carries `details-roll` (`lib/regressions.test.ts`) |
| S10 | 31 Dec 2026: a closed trip on home said it is closed "zajtra", as if only tomorrow mattered | Home cards name no day (no "{Day}" lines); a closed card says "Momentálne uzavretý · otvára sa …", "Uzavretý do odvolania" or the from-to dates (`lib/regressions.test.ts`, `lib/closures.test.ts`) |
| U01 | Safety rule (A38) | Every "back by" keeps 30 min before sunset: `lib/dayPlan.test.ts`, `lib/onTrail.test.ts`, `lib/tripAnswers.test.ts` |
| U02 | Safety rule | No time that puts the walk into the dark: `lib/kedyTimeline.test.ts`, `lib/kedyWarnings.test.ts` |
| U03 | Safety rule | Missing closure data never reads as open: `lib/closures.test.ts`, `lib/eve.test.ts` |
| U04 | 15 Nov 2026 (C164) | Every Slovak line has its English line: `lib/en.test.ts` |
| U05 | 21 Oct 2026 (C126) | Slovak wall-clock time on any machine: tests run again with `TEST_TZ=America/New_York` |
| U06 | 22 Oct 2026 | The packed home list matches trips/list.json: packer/unpacker test |
| U07 | 27 Oct 2026 | Layout at 0/1/10/100 saved trips, long and short names: `scripts/layout-check.mjs` (Preview run) |

Not checked automatically yet (need a real phone or judgement): map blink or "teleport" on a route switch (19 Dec),
a tap that only highlights a route row on iPhone (C173), the walker on the day map (C189).
 | AGENTS.md: no green "stihnete" verdicts on saved plans | Retired 23 Dec 2026 before it ran: "Stihnete to za svetla" is right on the live planner; the rule is only about saved plans, which a text search can't tell apart |
| S03 | positioning rule | The site never promises a "bezpečný výlet / túra / trasa" |
| S04 | 16 Nov 2026 (C174): "pre deti" scares people off | The kids tag is "aj pre deti" |
| S05 | 23 Dec 2026: Naplánovať reloaded (Next reloads on a made-up popstate) | No `new PopStateEvent` in app code |
| S06 | 22 Dec 2026 (C295): "Have you ever been here?" | Not in the English lines |
| S07 | 22 Oct 2026: a toggle says what it does, not its state | No "Zapnuté" / "Vypnuté" labels |
| S08 | 26 Dec 2026: "show more" on the custom routes page had no animation | Every "Zobraziť ďalšie / menej" button is the shared `ShowMore`, its rows are `Reveal`s (`lib/regressions.test.ts`) |
| S09 | 26 Dec 2026 (animation check): FAQ answers popped open | Every `<details>` carries `details-roll` (`lib/regressions.test.ts`) |
| U01 | Safety rule (A38) | Every "back by" keeps 30 min before sunset: `lib/dayPlan.test.ts`, `lib/onTrail.test.ts`, `lib/tripAnswers.test.ts` |
| U02 | Safety rule | No time that puts the walk into the dark: `lib/kedyTimeline.test.ts`, `lib/kedyWarnings.test.ts` |
| U03 | Safety rule | Missing closure data never reads as open: `lib/closures.test.ts`, `lib/eve.test.ts` |
| U04 | 15 Nov 2026 (C164) | Every Slovak line has its English line: `lib/en.test.ts` |
| U05 | 21 Oct 2026 (C126) | Slovak wall-clock time on any machine: tests run again with `TEST_TZ=America/New_York` |
| U06 | 22 Oct 2026 | The packed home list matches trips/list.json: packer/unpacker test |
| U07 | 27 Oct 2026 | Layout at 0/1/10/100 saved trips, long and short names: `scripts/layout-check.mjs` (Preview run) |

Not checked automatically yet (need a real phone or judgement): map blink or "teleport" on a route switch (19 Dec),
a tap that only highlights a route row on iPhone (C173), the walker on the day map (C189).
