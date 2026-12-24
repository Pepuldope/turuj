import { InfoPage } from "@/components/InfoPage";
import { InstallGuide, InstallIntro } from "@/components/InstallGuide";
import { JsonLd } from "@/components/JsonLd";
import { webApplicationLd } from "@/lib/appScreens";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Získať appku",
  description: "Túruj pre iPhone zadarmo v App Store, na Android priamo z prehliadača: krok za krokom, s obrázkami.",
  path: "/aplikacia",
});

export default function AppPage() {
  return (
    <InfoPage title="Túruj ako appka" intro={<InstallIntro />}>
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webApplicationLd("sk", "/aplikacia")] }} />
      <InstallGuide />
    </InfoPage>
  );
}
