# Taste checklist: Peter's look-and-feel comments

Started 23 Dec 2026. These can't be checked by a browser, so a thread reads this list and looks at its own preview
(phone 390 px and computer 1366 px screenshots) before showing it to Peter. A clear miss gets fixed first; a
doubt goes to Peter as a question. The clear bugs are in `docs/regressions.md`.

**Newest comment wins.** Peter's taste moves, and it should: on 23 Dec the desktop steps went from too empty, to
too cramped, to roomy. When he changes his mind, strike the old line through with the date and add the new one.
Only the lines that aren't struck through count.

## Layout and space
- **Computer steps are roomy** (23 Dec 17:34): no filler cards to make them look full; space is for the decision. Column 500 px at zoom 1.06 (17:58; if it feels wrong, 560 px at 1.12).
  ~~Computer steps need extras so they don't look empty (23 Dec 16:49)~~ reverted 17:34: "cramped, pulls attention away".
- **Each computer step fits the screen** (23 Dec 16:59): 70-95 % of the screen height, scrolling only for long lists; Váš deň scrolls (check R20).
- **Cards in a step process** (23 Dec 17:41): important info together in one card, decisions in another, extras plain below (own cards only if there are many). Never at the cost of the overview page (Váš deň stays as it is).
- **Phone needs breathing room, but not too much** (29 Dec): after the redesign "a tiny bit too large, acts eerily": one notch tighter (planner cards 18 px). ~~(29 Nov, spacing variant 2): "too much at once"; don't pack rows tighter.~~
- **One column, one left edge** on list cards (16 Nov, C175): "too much info, all aligned differently".
- **Buttons look arranged, not like "sad marbles"** (29 Nov, Moje výlety card buttons).
- **Content of every length** (27 Oct): 0/1/10/100 items, short and very long names; nothing overlaps or jumps (layout check helps, eyes still look).

## Flow
- **No day in titles** (29 Dec): "Výlety na zajtra" assumed people plan for tomorrow; titles are general ("Výlety okolo vás").
- **Other routes only while choosing the route** (29 Dec): after the route step they are not on the map and not tappable (replaces the grey lines of C186). In the route step each is a thin line in its own list colour, not grey, so you see which goes where.
- **Intro page map: routes only** (29 Dec): each route in its own list colour, no marking colours, arrows or sign pins; the step maps keep them. Other routes leave out the stretches they share with the picked one.
- **Route before day** (29 Nov 12:04): order Trasa > Cesta > Zastávky > Kedy > Váš deň (17 Dec: parking changes the route, so Cesta comes right after Trasa).
- **The start is never its own step** (29 Nov, "hates it"): it is a chip/card, and "Zadať štart" draws the eye to that card.
- **Not a form** (29 Nov): the plan must never feel like "filling out an airplane ticket form". Redesign inside the real page, never as a hand-drawn standalone mockup.
- **Every step shows the map** (16 Dec, "very important"); on computers the map stays on the right, steps on the left.
- **No map grows/folds by itself on scroll, no "Viac nižšie" fade** (17 Dec, disliked both); the map has two heights and a pull tab.
- **We make trips, we're not an info page** (23 Dec): the intro pulls people into planning; no button on the photo or above the map, photo not shorter.

## Words
- **"link", never "odkaz"** (29 Nov) — also checked (S01).
- **Toggles say what they do**, not the current state (22 Oct).
- **Never point at something that isn't on the page** ("z ponuky nižšie" when there is no list below, 22 Oct).
- **Plain Slovak, not "AI-sounding"**: short sentences, no marketing words, no "bezpečný výlet" (S03), no "5 minút" pitch on the site (school only).
- **Hints and warnings stand out** (29 Nov): especially the no-start hint in every step; sunset warnings stay one line, never blockers.
- **Calm words, not pushy** (28 Dec, light redesign): "Vyrazte do" read as pushy; times say "Štart do / Odchod do", headings describe ("Vyberte si trasu", "O výlete"), they don't order.
- **"aj pre deti"**, never "pre deti" alone (16 Nov) — also checked (S04).

## Look
- **Location button lights up whole**, no inset highlight (15 Dec) — also checked (R16).
- **Hand cursor on everything you can click** (23 Dec) — also checked (R14).
- **Map lines stay**: base map paths and our trail lines always show (23 Dec; hiding them for a misread made Peter angry).
- **Trail colour shows as a wide band on the route** (23 Dec, custom routes); custom routes are the purple family, the 3rd main route teal (23 Dec 16:02).
- **Arrows on day strips: arrows only, no mouse drag; big and filled** (29 Nov).
- **Temperature numbers**: amber looked a bit fuzzy (29 Nov), may be revisited.
- **Dark left stripe + round "?" for highlights** (29 Nov, liked).
- **Weekly-tip look across the site** (28 Dec): photos lead, rounded soft cards, pill buttons. **Go easy on yellow**: a big yellow band "looks weird"; yellow stays for hints/warnings only, time chips are neutral grey.

## Before every preview message
1. Read the Preview run summary: layout check and regression check tables; fix every ❌.
2. Look at the changed screens on a phone and a computer against this list.
3. Put the preview link in the message (5 Nov rule).
