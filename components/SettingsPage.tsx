"use client";

import { useEffect, useState } from "react";
import { optedOut, setOptedOut } from "@/lib/analytics";
import { clearThisDevice } from "@/lib/clearDevice";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { langPath } from "@/lib/lang";
import { pickApp, useMapsApp } from "@/components/NavHandoff";
import { StartPill } from "@/components/StartPill";
import { UiIcon } from "@/components/UiIcon";

// /nastavenia (Peter's pick C, 27 Dec 2026, design https://claude.ai/artifact/3heBnRqdv87DvbFRcGMrKg): the language is
// one tap in the menu; this page keeps what people change rarely. Kids and car or bus are picked with each trip.

const card = "flex flex-col rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)]";
const row = "flex min-h-[3.5rem] items-center gap-3 px-4 py-2.5";
const line = "border-t border-[var(--border)]";
const seg = (on: boolean) =>
  `min-h-10 rounded-[10px] px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
    on ? "bg-[var(--accent)] text-[var(--accent-contrast)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"
  }`;

export function SettingsPage() {
  const t = useT();
  const lang = useLang();
  const app = useMapsApp();
  const [countOff, setCountOff] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCountOff(optedOut());
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-[var(--muted)]">{t("Jazyk zmeníte priamo v menu. Tu je to, čo meníte zriedka.")}</p>

      <section aria-label={t("Výlety")} className={card}>
        <div className="p-3">
          <StartPill quiet />
        </div>
        <div className={`${row} ${line} justify-between`}>
          <span className="text-[15px] font-semibold">{t("Navigácia")}</span>
          <div role="group" aria-label={t("Mapy na navigáciu")} className="grid grid-cols-2 gap-[3px] rounded-xl bg-[var(--segment-bg)] p-[3px]">
            <button type="button" aria-pressed={app === "google"} onClick={() => pickApp("google")} className={seg(app === "google")}>
              Google
            </button>
            <button type="button" aria-pressed={app === "mapy"} onClick={() => pickApp("mapy")} className={seg(app === "mapy")}>
              Mapy.com
            </button>
          </div>
        </div>
        <LangLink href="/ulozene" className={`${row} ${line} hover:bg-[var(--segment-bg)]`}>
          <span className="flex flex-1 flex-col">
            <span className="text-[15px] font-semibold">{t("Pripomienky")}</span>
            <span className="text-[13px] text-[var(--muted)]">{t("Zapínate ich pri uloženom výlete v Mojich výletoch")}</span>
          </span>
          <UiIcon name="chev" size={18} className="text-[var(--muted)]" />
        </LangLink>
      </section>

      <section aria-label={t("Údaje v tomto zariadení")} className={card}>
        {countOff !== null && (
          <label className={`${row} cursor-pointer`}>
            <span className="flex-1 text-[15px] font-semibold">{t("Nepočítať toto zariadenie v návštevách")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={countOff}
              onClick={() => {
                setOptedOut(!countOff);
                setCountOff(!countOff);
              }}
              className={`flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[3px] transition-colors motion-reduce:transition-none ${countOff ? "justify-end bg-[var(--accent)]" : "justify-start bg-[var(--off-bg)]"}`}
            >
              <span className="h-6 w-6 rounded-full bg-white shadow" />
            </button>
          </label>
        )}
        <div className={`${countOff !== null ? line : ""} flex flex-col gap-3 px-4 py-3`}>
          {asking ? (
            <>
              <p className="text-sm">{t("Vymaže uložené výlety, štart a ďalšie nastavenia v tomto zariadení. Výlety uložené v účte zostanú.")}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearThisDevice();
                    window.location.replace(langPath(lang, "/"));
                  }}
                  className="min-h-11 rounded-full bg-[var(--danger)] px-4 text-sm font-bold text-white"
                >
                  {t("Vymazať")}
                </button>
                <button type="button" onClick={() => setAsking(false)} className="min-h-11 rounded-full border border-[var(--border)] px-4 text-sm font-bold hover:border-[var(--accent)]">
                  {t("Nechať tak")}
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="min-h-11 text-left text-[15px] font-semibold text-[var(--danger)]">
              {t("Vymazať všetko z tohto zariadenia")}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
