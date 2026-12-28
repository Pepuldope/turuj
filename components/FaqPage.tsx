"use client";

import { Here, PageBackLink } from "@/components/CameFrom";
import { SiteFooter } from "@/components/SiteFooter";
import type { FaqGroup } from "@/content/faq";
import { LangLink } from "@/lib/i18n";
import { useNativeApp } from "@/lib/nativeApp";
import { CONTACT_EMAIL } from "@/lib/site";

/**
 * Časté otázky (C303, design https://claude.ai/artifact/2Ja5ZaUj6aZRfoMPzYu86o, Peter 22 Dec 2026: "boring, but good").
 * The info-page look, wider on a computer: group list on the left, fold-out questions on the right; on a phone the
 * groups are chips above the questions. One question open at a time (<details name>), and it works without scripts.
 */
export function FaqPage({ title, intro, groupsLabel, more, groups }: {
  title: string;
  /** Text before the e-mail address. */
  intro: string;
  groupsLabel: string;
  /** "Viac" / "More", before the link to the page with the detail. */
  more: string;
  groups: FaqGroup[];
}) {
  // In the iPhone app there is no app to get and no paid extras to show (as on /plus).
  const inApp = useNativeApp() !== null;
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((it) => !(inApp && it.webOnly)) })).filter((g) => g.items.length > 0);
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 py-6 lg:max-w-5xl">
      <div className="flex items-center justify-between gap-3">
        <PageBackLink />
        <Here label={title} />
      </div>
      <header className="flex flex-col gap-1">
        <h1 className="text-[1.65rem] leading-tight font-extrabold">{title}</h1>
        <p className="text-sm text-[var(--muted)]">
          {intro}{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[var(--accent)] underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </header>
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-8">
        <nav aria-label={groupsLabel} className="lg:rounded-[var(--radius-card)] lg:border lg:border-[var(--border)] lg:bg-[var(--card-bg)] lg:p-3">
          <p className="hidden px-2 pb-1 text-xs font-bold text-[var(--muted)] lg:block">{groupsLabel}</p>
          <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-0.5">
            {shown.map((g) => (
              <li key={g.id}>
                <a
                  href={`#${g.id}`}
                  className="inline-flex min-h-9 items-center rounded-full bg-[var(--accent-soft)] px-3.5 text-[13px] font-semibold text-[var(--accent)] lg:flex lg:min-h-10 lg:justify-between lg:gap-2 lg:rounded-[10px] lg:bg-transparent lg:px-2.5 lg:text-sm lg:text-[var(--foreground)] lg:hover:bg-[var(--accent-soft)]"
                >
                  {g.title}
                  <span className="hidden text-xs font-medium text-[var(--muted)] lg:inline">{g.items.length}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-6">
          {shown.map((g) => (
            <section key={g.id} id={g.id} aria-labelledby={`${g.id}-h`} className="flex scroll-mt-4 flex-col gap-2">
              <h2 id={`${g.id}-h`} className="text-base font-bold lg:text-[17px]">
                {g.title}
              </h2>
              {g.items.map((it) => (
                <details key={it.q} name="caste-otazky" className="group details-roll rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)]">
                  <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-[15px] font-bold lg:text-base [&::-webkit-details-marker]:hidden">
                    <span>{it.q}</span>
                    <span
                      aria-hidden="true"
                      className="grid h-7 w-7 flex-none place-items-center rounded-full bg-[var(--accent-soft)] text-lg leading-none font-bold text-[var(--accent)]"
                    >
                      <span className="group-open:hidden">+</span>
                      <span className="hidden group-open:inline">−</span>
                    </span>
                  </summary>
                  <div className="flex flex-col gap-2 px-4 pb-4 text-sm leading-relaxed text-[var(--muted)]">
                    <p>{it.a}</p>
                    {it.link && (
                      <LangLink href={it.link.href} className="font-semibold text-[var(--accent)] underline">
                        {more}: {it.link.label}
                      </LangLink>
                    )}
                  </div>
                </details>
              ))}
            </section>
          ))}
        </div>
      </div>
      <SiteFooter wide />
    </main>
  );
}
