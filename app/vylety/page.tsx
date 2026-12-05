import { HubIndex } from "@/components/HubView";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";

export const metadata = pageMetadata({
  title: "Výlety na Slovensku podľa pohoria a témy",
  description: "Jednodňové výlety a túry na Slovensku podľa pohoria: Tatry, Malá Fatra, Slovenský raj a ďalšie. Aj výlety s deťmi, k hradom, vodopádom a bez auta.",
  path: "/vylety",
  english: false,
});

export default function HubsPage() {
  return <HubIndex />;
}
