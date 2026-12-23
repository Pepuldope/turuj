import { FaqPage } from "@/components/FaqPage";
import { JsonLd } from "@/components/JsonLd";
import { FAQ_SK, faqPageLd } from "@/content/faq";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Časté otázky",
  description:
    "Odpovede na časté otázky o Túruji: ako počítame čas chôdze, kedy najneskôr vyraziť, parkovanie, autobus a vlak, uzávery, počasie a plán bez signálu.",
  path: "/caste-otazky",
});

export default function FaqSkPage() {
  return (
    <>
      <JsonLd data={faqPageLd(FAQ_SK)} />
      <FaqPage
        title="Časté otázky"
        intro="Odpovede na to, na čo sa ľudia pýtajú najčastejšie. Nenašli ste svoju otázku? Napíšte nám na"
        groupsLabel="Skupiny otázok"
        more="Viac"
        groups={FAQ_SK}
      />
    </>
  );
}
