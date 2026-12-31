import { isoDate } from "@/lib/days";
import { getAllTrails } from "@/lib/tripFiles";
import { closedLast } from "@/lib/homeOrder";
import { getKnownTownIds } from "@/lib/townTrips";
import { Here } from "@/components/CameFrom";
import { HomeExplorer } from "@/components/HomeExplorer";
import { HOME_WAIT_SCRIPT } from "@/lib/homeSettle";
import { JsonLd } from "@/components/JsonLd";
import { webApplicationLd } from "@/lib/appScreens";
import { pageMetadata } from "@/lib/seo";
import { CONTACT_EMAIL, FACEBOOK_URL, INSTAGRAM_URL, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, absoluteUrl } from "@/lib/site";

// Built once per deploy and served as a stored file (open-next.config.ts): new trip
// data deploys with every push to main, so the page never re-renders per visit.
export const dynamic = "force-static";

export const metadata = pageMetadata({
  title: `${SITE_TITLE} | ${SITE_NAME}`,
  description: SITE_DESCRIPTION,
  path: "/",
  absoluteTitle: true,
});

const HOME_FIRST = 30;

export default async function Home() {
  // The best known trips are in the page itself; the browser then loads every trip.
  const [all, knownTowns] = await Promise.all([getAllTrails(), getKnownTownIds()]);
  // Trips closed today sink below the open ones (Rysy and Kriváň in winter), as in the browser list.
  const trails = closedLast(all).slice(0, HOME_FIRST);

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "WebSite",
              "@id": `${SITE_URL}/#website`,
              url: absoluteUrl("/"),
              name: SITE_NAME,
              alternateName: ["Turuj", "turuj.sk"],
              description: SITE_DESCRIPTION,
              inLanguage: "sk",
              publisher: { "@id": `${SITE_URL}/#organization` },
            },
            {
              "@type": "Organization",
              "@id": `${SITE_URL}/#organization`,
              name: SITE_NAME,
              url: absoluteUrl("/"),
              logo: absoluteUrl("/icons/icon-512.png"),
              description: SITE_DESCRIPTION,
              // G9: names as on /o-nas. sameAs = the profiles the footer links (C192).
              sameAs: [FACEBOOK_URL, INSTAGRAM_URL].filter(Boolean),
              founder: [
                { "@type": "Person", name: "Peter Nemčok" },
                { "@type": "Person", name: "Radoslav Nemec" },
              ],
              foundingDate: "2026",
              areaServed: { "@type": "Country", name: "Slovensko" },
              contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: CONTACT_EMAIL, availableLanguage: ["sk", "en"] },
            },
            webApplicationLd("sk", "/"),
          ],
        }}
      />
      {/* Before the home is drawn: on a phone that has been here before, its lower part waits until it has settled (lib/homeSettle.ts). */}
      <script dangerouslySetInnerHTML={{ __html: HOME_WAIT_SCRIPT }} />
      <HomeExplorer trails={trails} knownTowns={knownTowns} builtOn={isoDate(new Date())} />
      <Here label="Všetky výlety" translate />
    </>
  );
}
