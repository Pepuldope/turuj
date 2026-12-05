import type { PlaceGuide } from "./types";

// Draft 5 Dec 2026 from Túruj route data (public/data/trips/plesnivec*.json) and the linked official pages.
// Search Console 5 Dec: "chata plesnivec túra" and "túra na chatu plesnivec" ~230 impressions at position ~69.
export const plesnivec: PlaceGuide = {
  place: "plesnivec",
  verifiedOn: "2026-12-05",
  by: "P.N.",
  draft: true,
  recheckBy: "2027-03-01",
  route: ["**Z Tatranskej Kotliny** je to najkratšie a najlepšie pre deti aj začiatočníkov. **Z Kežmarských Žľabov** sa ide dlhšie, ale miernejšie do kopca. Kto chce ísť späť inou cestou, vyberie [okruh z Kotliny](/trasa/plesnivec-tatranska-kotlina-ina-cesta). Na celý deň sú cesty [z Kežmarských Žľabov](/trasa/plesnivec-kezmarske-zlaby-ina-cesta) a [spod Štartu](/trasa/plesnivec-pod-startom)."],
  when: ["Plesnivec je jediná chata v Belianskych Tatrách a podľa [Tatry.sk](https://tatry.sk/en/from-tatranska-kotlina-or-kezmarske-zlaby-to-chalet-plesnivec) má otvorené celý rok (overené 5. 12. 2026). Chodník k nej nie je v zimnej uzávere TANAP-u, takže je to dobrý zimný cieľ."],
  sources: [
    { label: "Chata Plesnivec (stránka chaty)", url: "https://www.chataplesnivec.sk/" },
    { label: "Tatry.sk: Chata Plesnivec", url: "https://tatry.sk/en/from-tatranska-kotlina-or-kezmarske-zlaby-to-chalet-plesnivec" },
    { label: "Návštevný poriadok TANAP, vyhláška OÚ Prešov č. 26/2023", url: "https://www.minv.sk/swift_data/source/verejna_sprava/vestnik_vlady_sr_rok_2022-2023/2023/vyhlaska_26.pdf" },
  ],
};
