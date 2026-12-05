import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/plesnivec*.json) and the linked official pages.
// Search Console 5 Dec: "chata plesnivec túra" and "túra na chatu plesnivec" ~230 impressions at position ~69.
export const plesnivec: PlaceGuide = {
  place: "plesnivec",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-03-01",
  route: [
    "Na chatu Plesnivec (1 290 m) vedú dva štarty. **Z Tatranskej Kotliny** je to tam a späť 9,1 km a 532 m stúpania, počítajte so 4 hodinami chôdze. **Z Kežmarských Žľabov** je cesta dlhšia (10,9 km), ale miernejšia (454 m stúpania), tiež asi 4 hodiny.",
    "Kto chce inou cestou späť, vyberie [okruh z Tatranskej Kotliny](/trasa/plesnivec-tatranska-kotlina-ina-cesta) (10,3 km, 631 m, asi 4 h 45 min). Celodenné varianty majú 18 až 20 km a vyše 850 m stúpania: [z Kežmarských Žľabov](/trasa/plesnivec-kezmarske-zlaby-ina-cesta) a [spod Štartu](/trasa/plesnivec-pod-startom). Pre deti a začiatočníkov je najlepšia hlavná cesta z Tatranskej Kotliny.",
  ],
  parking: [
    "Na štarte v Tatranskej Kotline je platené parkovisko pri zastávke autobusu Tatranská Kotlina, Čarda, takže sa sem dá prísť aj bez auta. Kežmarské Žľaby majú parkovisko aj zastávku pri ceste. Spoje nájdete na [cp.sk](https://cp.sk/).",
  ],
  when: [
    "Plesnivec je jediná chata v Belianskych Tatrách. Chodník k nej nepatrí medzi úseky zimnej uzávery TANAP-u, takže sa sem dá ísť po celý rok. Hrebene a sedlá nad chatou sa podľa [vyhlášky č. 26/2023](https://www.minv.sk/swift_data/source/verejna_sprava/vestnik_vlady_sr_rok_2022-2023/2023/vyhlaska_26.pdf) cez zimu zatvárajú (od 1. 11. 2026 do 31. 5. 2027).",
    "V zime môže byť chodník zľadovatený, preto si zbaľte nesmeky. Vyrazte skôr, v decembri sa stmieva už okolo 16. hodiny.",
  ],
  faq: [
    { q: "Ako dlho trvá túra na Plesnivec?", a: "Z Tatranskej Kotliny asi 4 hodiny tam a späť (9,1 km, 532 m stúpania). Z Kežmarských Žľabov tiež asi 4 hodiny, ale 10,9 km." },
    { q: "Odkiaľ je to na Plesnivec najkratšie?", a: "Z Tatranskej Kotliny: 9,1 km tam a späť." },
    { q: "Dá sa ísť na Plesnivec autobusom?", a: "Áno. Obe miesta štartu, Tatranská Kotlina aj Kežmarské Žľaby, majú zastávku autobusu pár krokov od chodníka." },
  ],
  sources: [
    { label: "Chata Plesnivec (stránka chaty)", url: "https://www.chataplesnivec.sk/" },
    { label: "Tatry.sk: Chata Plesnivec", url: "https://tatry.sk/en/from-tatranska-kotlina-or-kezmarske-zlaby-to-chalet-plesnivec" },
    { label: "Návštevný poriadok TANAP, vyhláška OÚ Prešov č. 26/2023", url: "https://www.minv.sk/swift_data/source/verejna_sprava/vestnik_vlady_sr_rok_2022-2023/2023/vyhlaska_26.pdf" },
  ],
};
