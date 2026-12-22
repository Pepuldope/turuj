"use client";

import { useId, useState } from "react";
import { UiIcon } from "@/components/UiIcon";
import { tripsCount } from "@/lib/format";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { suggestTowns } from "@/lib/townSuggest";

interface FindTown {
  id: string;
  name: string;
  location: { lat: number; lon: number };
  hour: number;
}

/** The search box of /vylety-z: type a town, its page is one tap away. */
export function TownFinder({ towns }: { towns: FindTown[] }) {
  const t = useT();
  const lang = useLang();
  const id = useId();
  const [q, setQ] = useState("");
  const found = suggestTowns(q, towns, 6);
  const typed = q.trim().length >= 2;
  return (
    <div className="flex flex-col gap-2 lg:max-w-xl">
      <label htmlFor={id} className="text-sm font-semibold">
        {t("Odkiaľ vyrážate?")}
      </label>
      <span className="flex h-12 items-center gap-2 rounded-xl border border-[var(--card-edge)] bg-[var(--card-bg)] px-3.5 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-[var(--accent)]">
        <UiIcon name="search" size={20} className="shrink-0 text-[var(--muted)]" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Napíšte mesto")}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none"
        />
      </span>
      <div aria-live="polite">
        {found.length > 0 && (
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-bg)]">
            {found.map((town) => (
              <li key={town.id}>
                <LangLink href={`/vylety-z/${town.id}`} className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2 hover:bg-[var(--segment-bg)]">
                  <span className="font-bold">{town.name}</span>
                  <span className="shrink-0 text-[13px] text-[var(--muted)]">{t("{n} do hodiny", { n: tripsCount(town.hour, lang) })}</span>
                </LangLink>
              </li>
            ))}
          </ul>
        )}
        {typed && found.length === 0 && <p className="text-sm text-[var(--muted)]">{t("Také mesto v zozname nemáme. Skúste najbližšie väčšie.")}</p>}
      </div>
    </div>
  );
}
