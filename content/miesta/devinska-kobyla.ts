import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/devinska-kobyla*.json) and the linked official pages.
export const devinskaKobyla: PlaceGuide = {
  place: "devinska-kobyla",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-03-01",
  route: [
    "Najkrajšia cesta na Devínsku Kobylu (514 m) ide **z Devína spod hradu**: 6,8 km tam a späť, 366 m stúpania, asi 3 hodiny. Hore stojí vyhliadková veža.",
    "S deťmi alebo na krátku prechádzku je lepší štart [z Dúbravskej hlavice](/trasa/devinska-kobyla-dubravska-hlavica): 3,7 km a len 135 m stúpania, asi hodina a pol. [Z Rovnice](/trasa/devinska-kobyla-rovnica) je to 4,3 km a 239 m, asi 2 hodiny. Kto chce dlhšiu túru, zvolí [okruh z Devína](/trasa/devinska-kobyla-devin-pod-hradom-ina-cesta) (9,9 km, asi 3 h 45 min).",
  ],
  parking: [
    "V Devíne sa parkuje pri ceste pod hradom, odkiaľ je to na chodník pár minút. Autobusy MHD z Bratislavy chodia do Devína aj do Dúbravky, cestovné poriadky má [Dopravný podnik Bratislava](https://dpb.sk/). Dúbravská hlavica má parkovisko, ale zastávku pri štarte nie.",
  ],
  when: [
    "Devínska Kobyla je chránené územie (CHKO Malé Karpaty). Chodníky tu majú malé stúpanie a hodia sa aj na zimu.",
  ],
  faq: [
    { q: "Ako dlho trvá výstup na Devínsku Kobylu?", a: "Z Devína asi 3 hodiny tam a späť (6,8 km). Z Dúbravskej hlavice asi hodinu a pol (3,7 km)." },
    { q: "Je Devínska Kobyla vhodná pre deti?", a: "Áno, najlepšie zo štartu Dúbravská hlavica: 3,7 km a len 135 m stúpania." },
  ],
  sources: [
    { label: "Dopravný podnik Bratislava: cestovné poriadky", url: "https://dpb.sk/" },
    { label: "ŠOP SR: CHKO Malé Karpaty", url: "https://chkomalekarpaty.sopsr.sk/" },
  ],
};
