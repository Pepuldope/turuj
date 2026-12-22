import { tr } from "@/lib/lang";
import type { Lang } from "@/lib/lang";
import { photoSource } from "@/lib/tripFiles";
import type { PlacePhoto } from "@/lib/tripFiles";

/** Who took the photos on a browse page, folded: author, licence and where each one comes from. */
export function PhotoCredits({ items, lang }: { items: { key: string; name: string; photo: PlacePhoto }[]; lang: Lang }) {
  if (!items.length) return null;
  return (
    <details className="details-roll text-[13px] text-[var(--muted)]">
      <summary className="cursor-pointer font-semibold">{tr(lang, "Autori fotiek")}</summary>
      <ul className="mt-2 flex flex-col gap-1">
        {items.map(({ key, name, photo }) => (
          <li key={key}>
            {name}:{" "}
            <a href={photo.page} className="underline" rel="noopener">
              {photo.author}
            </a>
            , <LicenseName name={photo.license} url={photo.license_url} lang={lang} />, {photoSource(photo)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** "CC BY-SA 4.0" linked to the licence text, as the CC licences ask; CC0 and public domain as plain text. */
function LicenseName({ name, url: given, lang }: { name: string; url?: string | null; lang: Lang }) {
  const m = /^CC (BY(?:-SA)?) (\d\.\d)(?: ([a-z]{2}))?$/.exec(name);
  if (given?.startsWith("https://") || m) {
    const url = given?.startsWith("https://") ? given : `https://creativecommons.org/licenses/${m![1].toLowerCase()}/${m![2]}/${m![3] ? `${m![3]}/` : ""}`;
    return (
      <a href={url} className="underline" rel="noopener license">
        {name}
      </a>
    );
  }
  if (name === "CC0") {
    return (
      <a href="https://creativecommons.org/publicdomain/zero/1.0/" className="underline" rel="noopener license">
        CC0
      </a>
    );
  }
  return <>{name === "Public domain" ? tr(lang, "voľné dielo") : name}</>;
}
