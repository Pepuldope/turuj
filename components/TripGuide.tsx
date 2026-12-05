import type { ReactNode } from "react";
import { guideFor } from "@/content/miesta";
import type { PlaceGuide } from "@/content/miesta/types";
import { formatDateSk } from "@/lib/format";
import type { Lang } from "@/lib/lang";
import { LegalText } from "@/lib/legalText";
import { directionTo } from "@/lib/slovakCase";
import type { DestinationKind } from "@/lib/tripSchema";

/**
 * The hand-written place guide ("Sprievodca", C41 D1, Peter 6 Nov 2026) on the trip page, above the question rows.
 * Plain server HTML, open (not folded), so people, search engines and AI crawlers read the same text. Each heading
 * is a question a person types (content plan §3.2). Nothing shows for a place without a guide.
 */
export function TripGuide({ lang, place, name, kind }: { lang: Lang; place: string; name: string; kind: DestinationKind }) {
  // Slovak pages only: the guides are written in Slovak and English pages keep the generated text.
  if (lang !== "sk") return null;
  const g = guideFor(place);
  if (!g) return null;
  return <GuideCard guide={g} name={name} kind={kind} />;
}

const P = "flex flex-col gap-2 text-[15px] leading-relaxed [&_a]:underline [&_a]:underline-offset-2 [&_p]:m-0";

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-[17px] leading-snug font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Paras({ items }: { items: string[] }) {
  return (
    <div className={P}>
      <LegalText text={items.join("\n\n")} />
    </div>
  );
}

/** The card itself, exported for the preview of a sample guide in tests. */
export function GuideCard({ guide: g, name, kind }: { guide: PlaceGuide; name: string; kind: DestinationKind }) {
  const to = directionTo(name, kind);
  return (
    <article aria-labelledby="sprievodca" className="flex flex-col gap-5 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)] p-4 sm:p-5">
      <header className="flex flex-col gap-0.5">
        <p id="sprievodca" className="text-[13px] font-bold tracking-wide text-[var(--accent)] uppercase">
          Sprievodca
        </p>
        <p className="text-sm text-[var(--muted)]">
          {g.draft ? "Návrh: ešte ho nikto neoveril" : `Overené ${formatDateSk(g.verifiedOn, "sk")}, ${g.by}`}
        </p>
      </header>
      {g.route && g.route.length > 0 && (
        <Part title={to ? `Ktorá cesta ${to} sa oplatí?` : `Ktorá cesta sa oplatí: ${name}?`}>
          <Paras items={g.route} />
        </Part>
      )}
      {g.parking && g.parking.length > 0 && (
        <Part title="Parkovanie a doprava">
          <Paras items={g.parking} />
        </Part>
      )}
      {g.when && g.when.length > 0 && (
        <Part title="Kedy ísť a čo v zime?">
          <Paras items={g.when} />
        </Part>
      )}
      {g.tip && (
        <Part title="Tip od nás">
          <blockquote className="flex flex-col gap-1 border-l-4 border-[var(--accent)] pl-3">
            <div className={P}>
              <LegalText text={g.tip.text} />
            </div>
            <footer className="text-sm text-[var(--muted)]">
              {g.tip.by}, {formatDateSk(g.tip.date, "sk")}
            </footer>
          </blockquote>
        </Part>
      )}
      {g.faq && g.faq.length > 0 && (
        <Part title="Časté otázky">
          <dl className="flex flex-col gap-3">
            {g.faq.map((f) => (
              <div key={f.q} className="flex flex-col gap-0.5">
                <dt className="text-[15px] font-semibold">{f.q}</dt>
                <dd className={`${P} m-0 text-[var(--muted)]`}>
                  <LegalText text={f.a} />
                </dd>
              </div>
            ))}
          </dl>
        </Part>
      )}
      <Part title="Zdroje a overenie">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm [&_a]:underline">
          {g.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.label}
              </a>
            </li>
          ))}
          <li>Údaje o trase: © prispievatelia OpenStreetMap</li>
        </ul>
        <p className="text-xs text-[var(--muted)]">
          {g.draft ? "Návrh na kontrolu." : `Overené ${formatDateSk(g.verifiedOn, "sk")}, ${g.by}.`} Uzávery a poplatky na tento deň sú v políčkach vyššie a nižšie, nie v tomto texte.
        </p>
      </Part>
    </article>
  );
}
