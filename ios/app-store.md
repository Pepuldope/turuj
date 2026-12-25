# App Store listing, version 1.0

Copy these into App Store Connect. Checked against the code on 22 Dec 2026. 1.0 has no walk recording, so nothing here
may mention it.

## App information

| Field | Value |
|---|---|
| Name (max 30) | Túruj: výlety do prírody |
| Subtitle (max 30) | Výlety na deň, späť za svetla |
| Primary language | Slovak |
| Bundle ID / SKU | `sk.turuj.ios` / `turuj-ios` |
| Primary / secondary category | Travel / Navigation |
| Content rights | Contains third-party content, with the rights to use it (map data and photos, credited at turuj.sk/zdroje) |
| Privacy policy URL | https://turuj.sk/sukromie |
| Support URL | https://turuj.sk/napiste-nam |
| Marketing URL | https://turuj.sk |
| Copyright | 2026 Peter Nemčok a Radoslav Nemec (confirm once the agreement with Webikon is signed) |
| Price | Free, no in-app purchases |
| Release | Manual |

## Promotional text (max 170)

Vyberte deň a miesto, odkiaľ vyrážate. Túruj ukáže výlety v okolí, parkovanie, trasu aj to, kedy najneskôr vyraziť, aby ste sa vrátili za svetla.

## Keywords (max 100 bytes)

turistika,túry,hory,Tatry,parkovanie,vlakom,západ slnka,offline,mapa,rodina,deti

## Description (max 4000)

Kam na výlet? S Túrujom si vyberiete jednodňový výlet do hôr alebo do prírody na Slovensku a naplánujete ho za pár minút.

Vyberte deň a miesto, odkiaľ vyrážate. Pri výlete potom uvidíte:
• ako dlho trvá cesta autom a kde zaparkovať
• odkaz na autobusové a vlakové spojenia
• trasu na mape, jej dĺžku a čas chôdze
• predpoveď počasia
• kedy najneskôr vyraziť, aby ste sa vrátili za svetla

Na výber je vyše 2 000 výletov po celom Slovensku.

NA TRASE AJ BEZ SIGNÁLU
Uložený výlet otvoríte aj bez signálu, s plánom, mapou aj trasou. Na trase vidíte, kde práve ste.

PRIPOMIENKY V SPRÁVNY ČAS
Večer pred výletom vám Túruj pripomenie, kedy vyraziť. Na trase vám dá vedieť, kedy sa otočiť, a ozve sa aj pred západom slnka. Pripomienky plánuje priamo iPhone, preto prídu aj bez signálu.

BEZ ÚČTU, ZADARMO A BEZ REKLÁM
Účet nepotrebujete. Ak si ho založíte, uložené výlety nájdete na každom zariadení, kde sa prihlásite.

Časy chôdze a cesty sú odhady. Pred túrou si overte počasie, uzávery a stav trasy.

Našli ste chybu alebo vám niečo chýba? Napíšte nám na info@turuj.sk.

## Review notes (English, for Apple)

Túruj helps people in Slovakia plan a one-day hike and get back before dark. No account is needed; everything below works signed out. The app opens in Slovak. For English, tap the menu (top right) and then "English".

What the app does beyond the website turuj.sk:
1. Reminders are scheduled on the iPhone as local notifications, so they arrive with no connection: the evening before the trip, when it is time to turn back, and before sunset.
2. Saved trips (plan, map and route) open with no connection.

How to save a trip and turn on its reminder (Slovak button names in brackets):
1. Menu > "English". On the home page, scroll down and open any trip.
2. Tap "Plan the trip" (Naplánovať výlet) and go through the steps with the blue "Next" button (Ďalej). On the step "When" (Kedy) choose a day at least two days ahead. Then tap "Done: see your day" (Hotovo).
3. Tap "Save trip" (Uložiť výlet) at the bottom. It changes to "Trip saved".
4. Scroll down, past the map and the day card, to "Remind you the evening before?". Tap "Turn on the reminder" (Zapnúť pripomienku) and allow notifications.
5. The reminder is planned for 19:00 Slovak time (CET) on the evening before the trip, so it will not arrive during a short review. The attached video shows one arriving; it was recorded in a test build that shortens the wait to 20 seconds. A tap on the reminder opens the trip.

How to try offline use:
1. Save a trip and leave it open for about a minute while its map is stored.
2. Turn on Airplane Mode, close the app and open it again.
3. The app says there is no signal and lists the saved trips. Tap the trip to open it. (This page is in Slovak.)

Location is optional. It is used only while the app is open, to show the walker on the map and to find trips nearby. The app has no ads, no tracking and no purchases.

An account is optional. A person signs in by e-mail and can delete the account in the account menu with "Delete account" (Zmazať účet).

The app is made by Peter Nemčok and Radoslav Nemec, who run turuj.sk. Webikon s.r.o. publishes it with their consent: https://turuj.sk/en/podmienky, point 1.3.

## App Privacy answers

Tracking: **No** for everything. Purposes: App Functionality, or Analytics where marked.
Keep this table, `Turuj/PrivacyInfo.xcprivacy` and /sukromie in step.

| Apple's data type | Linked to the person | Purpose | What it is |
|---|---|---|---|
| Email Address | Yes | App Functionality | Optional account; reply address in a message to us |
| Name | Yes | App Functionality | Optional in the account |
| User ID | Yes | App Functionality | The account's own number |
| Precise Location | Yes | App Functionality | Start of a saved trip, kept in the account. Rounded to about 100 m, which is three decimals, and Apple counts that as precise |
| Other User Content | Yes | App Functionality | Saved and visited trips in the account, quick reviews (reviews carry no name) |
| Customer Support | Yes | App Functionality | Messages from Napíšte nám and Nahlásiť chybu |
| Product Interaction | No | Analytics | Pages opened and steps such as "trip saved" (Umami, own totals; app visits are marked as app so they can be counted apart, still not linked to anyone) |
| Performance Data | No | Analytics | Page load speed (Cloudflare Web Analytics) |

Judgement call: the monthly visit fingerprint (hash of IP address and browser type, deleted each month) is counted under
Product Interaction, not as a Device ID, because it can't be traced to a device or an account.

## Age rating

Answer "None" or "No" to every question. Reviews show only as totals, there is no chat, and links to other sites open
outside the app.

## Still needed

- Screenshots: 1320 × 2868 (6.9-inch); Apple scales them down for smaller iPhones.
- Contact name, phone and e-mail for App Review (enter only in App Store Connect; this repo is public).
- Countries: Slovakia first; add Czechia if you want it.
