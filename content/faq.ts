// Questions on /caste-otazky and /en/caste-otazky (C303, Peter OK'd the questions and the design on 22 Dec 2026).
// Each question comes from what testers, interviews or the questionnaire showed; the draft with the evidence:
// https://claude.ai/artifact/VXY1RRh4P4dj2saogxbAGw. Keep the answers true to the site: when a feature changes, change
// its answer here in both languages. Words in „…“ are real button names.

export interface FaqItem {
  q: string;
  a: string;
  /** A page that holds the detail (Slovak address; LangLink adds /en). */
  link?: { label: string; href: string };
  /** Not shown inside the iPhone app (paid extras and the "get the app" answer). */
  webOnly?: true;
}

export interface FaqGroup {
  id: string;
  title: string;
  items: FaqItem[];
}

export const FAQ_SK: FaqGroup[] = [
  {
    id: "zaciname",
    title: "Začíname",
    items: [
      {
        q: "Čo je Túruj?",
        a: "Túruj je plánovač jednodňových výletov do hôr a prírody na Slovensku. Ukáže, kam ísť z vášho mesta, kde zaparkovať alebo vystúpiť, ako dlho pôjdete a kedy najneskôr vyraziť, aby ste sa vrátili za svetla.",
        link: { label: "Ako Túruj funguje", href: "/ako-to-funguje" },
      },
      {
        q: "Je Túruj zadarmo? Musím sa registrovať?",
        a: "Túruj je zadarmo a bez reklám. Účet nepotrebujete: výlety hľadáte, plánujete aj ukladáte bez neho. Hodí sa, ak chcete mať uložené výlety na mobile aj na počítači.",
      },
      {
        q: "Neviem, kam ísť. Ako nájdem výlet?",
        a: "Zadajte, odkiaľ vyrážate. Túruj zoradí výlety podľa toho, ako ďaleko sú, a hore ukáže známe výlety, ktoré sa hodia na tento mesiac. Hľadať môžete aj podľa cieľa, napríklad vrchol, hrad, vodopád alebo jaskyňa.",
        link: { label: "Výlety okolo vášho mesta", href: "/vylety-z" },
      },
      {
        q: "Musím Túruju dať svoju polohu?",
        a: "Nie. Stačí napísať mesto alebo obec, odkiaľ pôjdete. Ak polohu povolíte, zaokrúhlime ju asi na 100 m a použijeme len na výpočet cesty. Na našom serveri sa neukladá, s jednou výnimkou: ak ste prihlásený, s uloženým výletom sa do účtu uloží aj jeho miesto štartu.",
        link: { label: "Súkromie", href: "/sukromie" },
      },
    ],
  },
  {
    id: "plan",
    title: "Plán dňa",
    items: [
      {
        q: "Ako počítate, ako dlho pôjdem?",
        a: "Podľa normy DIN 33466, z ktorej vychádzajú aj turistické smerovníky: 4 km za hodinu po rovine, 300 výškových metrov za hodinu do kopca a 500 z kopca, zaokrúhlené na 15 minút nahor. Prestávky si pridáte v kroku „Zastávky a prestávky“. Je to odhad pre bežného turistu.",
      },
      {
        q: "Čo znamená „Vyrazte najneskôr“?",
        a: "Je to najneskorší čas odchodu, pri ktorom túru dokončíte za svetla, s rezervou 30 minút pred západom slnka. Čas, pri ktorom by ste išli potme, vám Túruj neponúkne. Keď vyrazíte neskôr, uvidíte upozornenie.",
      },
      {
        q: "Idem s deťmi. Prispôsobí sa plán?",
        a: "Áno. Na stránke výletu zapnite „Idete s deťmi“. Ukážeme trasy vhodné pre deti, časy chôdze predĺžime 1,3-krát a podľa toho posunieme aj čas, kedy najneskôr vyraziť.",
      },
      {
        q: "Kde zaparkujem a budem na mieste niečo platiť?",
        a: "Pri každom výlete ukážeme parkoviská blízko štartu a koľko je od nich pešo na chodník. Ak vieme, že je parkovisko platené, napíšeme to; „zadarmo“ píšeme len vtedy, keď to vieme isto. Vstupné do jaskýň, na hrady a na niektoré chodníky uvádzame, ak ho poznáme. Ceny si overte na mieste.",
      },
      {
        q: "Dá sa ísť autobusom alebo vlakom?",
        a: "Áno. Zvoľte „Bus / vlak“ a ukážeme najbližšiu zastávku alebo stanicu a cestu od nej pešo. Čas cesty je len odhad, preto je pri ňom značka ~. Presný spoj nájdete tlačidlom cp.sk alebo v Google Mapách, ktoré otvoríme s vyplneným cieľom. Vlastné cestovné poriadky neukazujeme, lebo by neboli vždy aktuálne.",
      },
      {
        q: "Je chodník otvorený?",
        a: "Sezónne uzávery v národných parkoch porovnáme s dňom, na ktorý výlet plánujete, a uzavretý úsek jasne označíme. Pravidlá zatiaľ máme pre TANAP, Malú Fatru, sprístupnené jaskyne a hrady s otváracou sezónou. Keď o trase údaje nemáme, napíšeme „Stav chodníka neoverený“, nikdy „otvorené“. Mimoriadne uzávery, napríklad po víchrici, nepoznáme, preto si stav pred odchodom overte.",
        link: { label: "Uzávery", href: "/uzavery" },
      },
      {
        q: "Aké bude počasie?",
        a: "Predpoveď berieme od nórskeho meteorologického ústavu MET Norway asi na 9 dní dopredu a ukážeme ju pri každom dni aj po hodinách. Pre vzdialenejší deň predpoveď ešte nemáme. V horách sa počasie mení rýchlo, preto sa pozrite aj ráno pred odchodom.",
      },
    ],
  },
  {
    id: "partia",
    title: "S partiou a na trase",
    items: [
      {
        q: "Funguje Túruj bez signálu?",
        a: "Uložený výlet áno. Tlačidlom „Uložiť výlet“ si plán uložíte do mobilu aj s mapou a otvoríte ho aj tam, kde signál nie je. Hľadanie nových výletov a počasie potrebujú internet.",
      },
      {
        q: "Ako pošlem plán partii?",
        a: "Tlačidlom „Zdieľať“ vedľa „Uložiť výlet“. Link pošlete cez WhatsApp, Facebook, Telegram alebo e-mail, prípadne ho skopírujete. Kto ho otvorí, uvidí ten istý výlet s vaším dňom, časom stretnutia, parkoviskom alebo zastávkou a s tempom s deťmi, ak ste ho zapli.",
      },
      {
        q: "Otvorím trasu v Google Mapách alebo Mapy.com?",
        a: "Áno. Navigáciu na parkovisko alebo zastávku otvoríte jedným ťuknutím v Google Mapách alebo Mapy.com. Celú trasu túry si stiahnete ako súbor GPX a otvoríte v aplikácii, ktorú používate.",
      },
    ],
  },
  {
    id: "ucet",
    title: "Účet, appka a údaje",
    items: [
      {
        q: "Ako si označím výlety, na ktorých som bol?",
        a: "V deň výletu ťuknite v Moje výlety na „Už sme tu boli“. Výlet sa presunie medzi navštívené a zostane vám ako spomienka. Ak ste prihlásený, zoznam máte na každom zariadení.",
      },
      {
        q: "Má Túruj aplikáciu?",
        a: "Áno. Na iPhone je appka Túruj zadarmo v App Store. Na Androide si Túruj pridáte na plochu priamo z prehliadača, bez obchodu s aplikáciami.",
        link: { label: "Získať appku", href: "/aplikacia" },
        webOnly: true,
      },
      {
        q: "Čo robíte s mojimi údajmi?",
        a: "Čo najmenej. Účet je dobrovoľný, cookies máme len na prihlásenie a návštevnosť počítame bez cookies. Údaje nepredávame a na reklamu ich nepoužívame. Účet zmažete tlačidlom „Zmazať účet“.",
        link: { label: "Súkromie", href: "/sukromie" },
      },
      {
        q: "Odkiaľ máte údaje a ako sú presné?",
        a: "Chodníky, parkoviská a zastávky sú z OpenStreetMap a obnovujeme ich každý týždeň. Výšky sú z družicového modelu terénu, ktorý v lese zachytí aj stromy, preto stúpanie môže vyjsť o trochu vyššie ako v skutočnosti. Časy sú odhad, nie záruka.",
        link: { label: "Zdroje", href: "/zdroje" },
      },
    ],
  },
  {
    id: "pomozte",
    title: "Pomôžte nám",
    items: [
      {
        q: "Niečo nesedí alebo chýba miesto. Komu to poviem?",
        a: "Napíšte nám cez Nahlásiť chybu alebo na info@turuj.sk. Každú správu si prečítame. Máte z výletu vlastnú fotku? Pošlite nám ju cez Pošlite nám fotku, uvedieme pri nej vaše meno.",
        link: { label: "Nahlásiť chybu", href: "/nahlasit-chybu" },
      },
      {
        q: "Ostane Túruj zadarmo? Dá sa poskladať vlastná trasa?",
        a: "Výlety, plány, parkovanie, uzávery, zdieľanie aj uložené výlety bez signálu ostanú zadarmo navždy. Pripravujeme Túruj+ s funkciami navyše pre tých, čo chodia von často, napríklad vlastné trasy. Poradie výletov si nikto nekúpi a reklamy v Túruji nebudú.",
        link: { label: "Túruj+", href: "/plus" },
        webOnly: true,
      },
    ],
  },
];

export const FAQ_EN: FaqGroup[] = [
  {
    id: "zaciname",
    title: "Getting started",
    items: [
      {
        q: "What is Túruj?",
        a: "Túruj plans one-day trips into the mountains and nature in Slovakia. It shows where to go from your town, where to park or get off, how long the walk takes and the latest time to leave to be back in daylight.",
        link: { label: "How Túruj works", href: "/ako-to-funguje" },
      },
      {
        q: "Is it free? Do I have to sign up?",
        a: "Túruj is free and has no ads. You don't need an account to find, plan or save trips. An account helps if you want your saved trips on your phone and your computer.",
      },
      {
        q: "I don't know where to go. How do I find a trip?",
        a: "Type where you're starting from. Túruj sorts trips by distance and shows well-known trips that suit this month at the top. You can also search by goal, such as a peak, castle, waterfall or cave.",
        link: { label: "Trips around your town", href: "/vylety-z" },
      },
      {
        q: "Do I have to share my location?",
        a: "No. Just type the town or village you're leaving from. If you allow location, we round it to about 100 m and use it only to work out the journey. It isn't stored on our server, with one exception: when you're signed in, a saved trip keeps its starting point in your account.",
        link: { label: "Privacy", href: "/sukromie" },
      },
    ],
  },
  {
    id: "plan",
    title: "Planning the day",
    items: [
      {
        q: "How do you work out the walking time?",
        a: "We use the DIN 33466 standard that trail signposts are based on: 4 km an hour on the flat, 300 m of climb an hour uphill and 500 m downhill, rounded up to 15 minutes. Add breaks in the \"Stops and breaks\" step. It's an estimate for an average walker.",
      },
      {
        q: "What does \"Leave by\" mean?",
        a: "It's the latest time to set off and still finish the walk in daylight, with 30 minutes to spare before sunset. Túruj won't offer a time that would put you on the trail in the dark. Leave later and you'll see a warning.",
      },
      {
        q: "I'm going with children. Does the plan adjust?",
        a: "Yes. Switch on \"Going with kids\" on the trip page. We show routes that suit children, make walking times 1.3 times longer and move the leave-by time to match.",
      },
      {
        q: "Where do I park, and will I pay anything there?",
        a: "Every trip shows car parks near the start and how far they are from the trail on foot. If we know a car park is paid, we say so, and we only say \"free\" when we're sure. We list entry fees for caves, castles and some trails when we know them. Check prices on the spot.",
      },
      {
        q: "Can I go by bus or train?",
        a: "Yes. Choose \"Bus / train\" and we show the nearest stop or station and the walk from it. The travel time is only an estimate, marked with ~. Find the exact connection with the cp.sk button or in Google Maps, which we open with the destination filled in. We don't show timetables ourselves because they wouldn't always be current.",
      },
      {
        q: "Is the trail open?",
        a: "We compare seasonal closures in national parks with the day you're planning for and mark any closed section clearly. For now we have the rules for TANAP, Malá Fatra, show caves and castles with an opening season. When we have no data for a trail we say \"trail status not checked\", never \"open\". We don't know about one-off closures, for example after a storm, so check before you go.",
        link: { label: "Trail closures", href: "/uzavery" },
      },
      {
        q: "What will the weather be?",
        a: "The forecast comes from the Norwegian Meteorological Institute (MET Norway), about 9 days ahead, shown for each day and hour by hour. Further out we don't have a forecast yet. Mountain weather changes fast, so look again on the morning you leave.",
      },
    ],
  },
  {
    id: "partia",
    title: "With your group and on the trail",
    items: [
      {
        q: "Does it work without signal?",
        a: "Saved trips do. Tap \"Save trip\" and the plan, map included, is stored on your phone, so it opens where there's no signal. Finding new trips and the weather need the internet.",
      },
      {
        q: "How do I send the plan to my group?",
        a: "Use \"Share\" next to \"Save trip\". Send the link by WhatsApp, Facebook, Telegram or e-mail, or copy it. Whoever opens it sees the same trip with your day, meeting time, car park or stop, and the children's pace if you switched it on.",
      },
      {
        q: "Can I open the route in Google Maps or Mapy.com?",
        a: "Yes. One tap opens directions to the car park or stop in Google Maps or Mapy.com. You can download the whole walk as a GPX file and open it in the app you use.",
      },
    ],
  },
  {
    id: "ucet",
    title: "Account, app and data",
    items: [
      {
        q: "How do I mark trips I've done?",
        a: "On the day of the trip, tap \"We've been here\" in My trips. The trip moves to the places you've visited. If you're signed in, the list follows you to every device.",
      },
      {
        q: "Is there a Túruj app?",
        a: "Yes. On iPhone the Túruj app is free on the App Store. On Android you add Túruj to your home screen straight from the browser, with no app store.",
        link: { label: "Get the app", href: "/aplikacia" },
        webOnly: true,
      },
      {
        q: "What do you do with my data?",
        a: "As little as we can. An account is optional, the only cookies are for signing in and we count visits without cookies. We don't sell data or use it for ads. You can delete your account with \"Delete account\".",
        link: { label: "Privacy", href: "/sukromie" },
      },
      {
        q: "Where does the data come from, and how exact is it?",
        a: "Trails, car parks and stops come from OpenStreetMap and are refreshed every week. Heights come from a satellite terrain model that also catches trees in forests, so climbs can come out a little higher than they are. Times are estimates, not promises.",
        link: { label: "Sources", href: "/zdroje" },
      },
    ],
  },
  {
    id: "pomozte",
    title: "Help us make it better",
    items: [
      {
        q: "Something's wrong or a place is missing. Who do I tell?",
        a: "Tell us through Report a problem or at info@turuj.sk. We read every message. Have your own photo from a trip? Send it through Send us a photo and we'll credit you by name.",
        link: { label: "Report a problem", href: "/nahlasit-chybu" },
      },
      {
        q: "Will Túruj stay free? Can I build my own route?",
        a: "Trips, plans, parking, closures, sharing and saved trips without signal stay free for good. We're preparing Túruj+ with extras for people who go out often, such as your own routes. Nobody can buy a place in the trip list, and Túruj will have no ads.",
        link: { label: "Túruj+", href: "/plus" },
        webOnly: true,
      },
    ],
  },
];

/** schema.org FAQPage for search engines: the questions every browser sees (the iPhone app only hides some). */
export function faqPageLd(groups: FaqGroup[]): object {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: groups.flatMap((g) => g.items).map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };
}
