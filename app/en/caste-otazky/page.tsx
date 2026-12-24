import { FaqPage } from "@/components/FaqPage";
import { JsonLd } from "@/components/JsonLd";
import { FAQ_EN, faqPageLd } from "@/content/faq";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Frequently asked questions",
  description:
    "Answers to common questions about Túruj: how we work out walking time, the latest time to leave, parking, bus and train, trail closures, weather and plans without signal.",
  path: "/caste-otazky",
  lang: "en",
});

export default function FaqEnPage() {
  return (
    <>
      <JsonLd data={faqPageLd(FAQ_EN)} />
      <FaqPage
        title="Frequently asked questions"
        intro="Answers to what people ask us most. Can't find your question? Write to us at"
        groupsLabel="Question groups"
        more="More"
        groups={FAQ_EN}
      />
    </>
  );
}
