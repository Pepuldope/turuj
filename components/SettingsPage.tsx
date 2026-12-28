"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { optedOut, setOptedOut } from "@/lib/analytics";
import { clearThisDevice } from "@/lib/clearDevice";
import { LangLink, useLang, useT } from "@/lib/i18n";
import { langPath, skPath } from "@/lib/lang";
import { rememberLang } from "@/lib/langChoice";
import { asTracks, canWeatherAlerts, nativeNotifications, useNativeApp } from "@/lib/nativeApp";
import { EVE_HOURS, setEveHour, setWeatherAlerts, useEveHour, useWeatherAlerts } from "@/lib/notifyPrefs";
import { askHealthAccess, autoSaveToHealth, markHealthAsked, setHealthAuto, useHealthAuto } from "@/lib/healthPref";
import { openSignIn, useAccount } from "@/lib/account";
import { useSavedTrips } from "@/lib/savedTrips";
import { replantEve } from "@/lib/movePlan";
import { useUserLocation } from "@/lib/userLocation";
import { pickApp, useMapsApp } from "@/components/NavHandoff";
import { StartSheet } from "@/components/StartPill";
import { support } from "@/components/TrailReminders";
import { UiIcon } from "@/components/UiIcon";
import type { UiIconName } from "@/lib/uiIcons";

// /nastavenia, round 2 (Peter 27 Dec 2026: fuller, look B "calm blue", design https://claude.ai/artifact/3heBnRqdv87DvbFRcGMrKg):
// a small summary on top, then cards: trips, notifications, permissions, account and data. Kids and car or bus are
// picked with each trip. The menu keeps its one-tap language row.

const card = "flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--card-bg)]";
const rowCls = "flex min-h-[3.5rem] w-full items-center gap-3 px-4 py-2.5 text-left";
const line = "border-t border-[var(--border)]";
const seg = (on: boolean) =>
  `min-h-10 rounded-full px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
    on ? "bg-[var(--accent)] text-[var(--accent-contrast)]" : "text-[var(--foreground)] hover:bg-[var(--card-bg)]"
  }`;

type Perm = "granted" | "denied" | "prompt" | "unknown" | "unavailable";

function Icon({ name }: { name: UiIconName }) {
  return (
    <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
      <UiIcon name={name} size={17} />
    </span>
  );
}

function Lead({ icon, title, sub }: { icon: UiIconName; title: string; sub?: string | null }) {
  return (
    <>
      <Icon name={icon} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] font-semibold">{title}</span>
        {sub && <span className="text-[13px] leading-snug text-[var(--muted)]">{sub}</span>}
      </span>
    </>
  );
}

const Chev = () => <UiIcon name="chev" size={18} className="shrink-0 text-[var(--muted)]" />;

function Switch({ on, label, onFlip }: { on: boolean; label: string; onFlip: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onFlip}
      className={`flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[3px] transition-colors motion-reduce:transition-none ${on ? "justify-end bg-[var(--accent)]" : "justify-start bg-[var(--off-bg)]"}`}
    >
      <span className="h-6 w-6 rounded-full bg-white shadow" />
    </button>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      {title && <h2 className="mx-1.5 text-[13px] font-bold text-[var(--muted)]">{title}</h2>}
      <div className={card}>{children}</div>
    </section>
  );
}

function PermPill({ state }: { state: Perm }) {
  const t = useT();
  if (state === "unavailable") return null;
  const ok = state === "granted";
  const text = ok ? t("Povolené") : state === "denied" ? t("Nepovolené") : t("Ešte nezistené");
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${ok ? "bg-[var(--ok-bg)] text-[var(--ok)]" : state === "denied" ? "bg-[var(--warn-bg)] text-[var(--warn)]" : "bg-[var(--neutral-bg)] text-[var(--muted)]"}`}>
      {text}
    </span>
  );
}

export function SettingsPage() {
  const t = useT();
  const lang = useLang();
  const app = useNativeApp();
  const maps = useMapsApp();
  const hour = useEveHour();
  const wx = useWeatherAlerts();
  const healthAuto = useHealthAuto();
  const { trips } = useSavedTrips();
  const { start } = useUserLocation();
  const { loaded, account } = useAccount();
  const [countOff, setCountOff] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [canPush, setCanPush] = useState(false);
  const [perms, setPerms] = useState<{ location: Perm; notify: Perm; health: Perm }>({ location: "unknown", notify: "unknown", health: "unavailable" });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCountOff(optedOut());
    const s = support();
    setCanPush(s === "ok" || s === "app");
    let gone = false;
    void (async () => {
      let location: Perm = "unknown";
      try {
        const q = await navigator.permissions?.query({ name: "geolocation" as PermissionName });
        if (q) location = q.state === "granted" ? "granted" : q.state === "denied" ? "denied" : "prompt";
      } catch {
        // Older Safari has no permissions.query for location: the pill says "not known yet".
      }
      let notify: Perm = "unavailable";
      if (app) {
        const n = await nativeNotifications();
        notify = n === "default" ? "prompt" : n;
      } else if (typeof Notification !== "undefined") {
        notify = Notification.permission === "default" ? "prompt" : Notification.permission;
      }
      let health: Perm = "unavailable";
      if (app?.features?.includes("health")) {
        try {
          const h = (await app.call("health.status", { id: "" })) as { permission?: string } | null;
          health = h?.permission === "allowed" ? "granted" : h?.permission === "denied" ? "denied" : h?.permission === "unavailable" ? "unavailable" : "prompt";
        } catch {
          health = "unknown";
        }
      }
      if (!gone) setPerms({ location, notify, health });
    })();
    return () => {
      gone = true;
    };
  }, [app]);

  const withEve = trips.filter((trip) => trip.eve === true);
  const offline = trips.filter((trip) => trip.offline === "ok").length;
  // A new hour or weather choice reaches the reminders already planned, not only the next ones.
  const replanAll = () => setTimeout(() => withEve.forEach((trip) => void replantEve(trip, lang)), 0);
  const weatherShown = canPush && (!app || canWeatherAlerts(app));
  const other = lang === "en" ? "sk" : "en";
  const here = usePathname() ?? "/nastavenia";

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 rounded-[var(--radius-card)] bg-[var(--accent-soft)] p-4">
        <h1 className="text-[1.9rem] leading-tight font-extrabold">{t("Nastavenia")}</h1>
        <div className="grid grid-cols-3 gap-2">
          {[
            [String(trips.length), t("uložené výlety")],
            [`${hour}:00`, t("pripomienka")],
            [String(offline), t("mapy offline")],
          ].map(([big, small]) => (
            <div key={small} className="flex flex-col rounded-xl bg-[var(--card-bg)] px-3 py-2.5">
              <span className="font-[family-name:var(--font-display)] text-xl font-extrabold tabular-nums">{big}</span>
              <span className="text-xs text-[var(--muted)]">{small}</span>
            </div>
          ))}
        </div>
      </header>

      <Section>
        <a
          href={other === "en" ? langPath("en", skPath(here)) : skPath(here)}
          hrefLang={other}
          onClick={() => rememberLang(other)}
          className={`${rowCls} hover:bg-[var(--segment-bg)]`}
        >
          <Lead icon="globe" title={t("Jazyk")} />
          <span className="text-[15px] text-[var(--muted)]">{lang === "en" ? "English" : "Slovensky"}</span>
          <Chev />
        </a>
        <button type="button" onClick={() => setStartOpen(true)} className={`${rowCls} ${line} hover:bg-[var(--segment-bg)]`}>
          <Lead icon="pin" title={t("Odkiaľ vyrážate")} sub={start?.label ?? t("Zatiaľ nevybraté")} />
          <Chev />
        </button>
        <div className={`${rowCls} ${line}`}>
          <Lead icon="map" title={t("Navigácia")} />
          <div role="group" aria-label={t("Mapy na navigáciu")} className="grid grid-cols-2 gap-[3px] rounded-full bg-[var(--segment-bg)] p-[3px]">
            <button type="button" aria-pressed={maps === "google"} onClick={() => pickApp("google")} className={seg(maps === "google")}>
              Google
            </button>
            <button type="button" aria-pressed={maps === "mapy"} onClick={() => pickApp("mapy")} className={seg(maps === "mapy")}>
              Mapy.com
            </button>
          </div>
        </div>
      </Section>

      <Section title={t("Upozornenia")}>
        <div className="flex flex-col gap-2.5 px-4 py-3">
          <div className="flex items-center gap-3">
            <Lead icon="moon" title={t("Večer pred výletom")} sub={t("Počasie a kedy vyraziť")} />
          </div>
          <div role="radiogroup" aria-label={t("Večer pred výletom")} className="grid grid-cols-4 gap-[3px] rounded-full bg-[var(--segment-bg)] p-[3px]">
            {EVE_HOURS.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={hour === h}
                onClick={() => {
                  setEveHour(h);
                  replanAll();
                }}
                className={seg(hour === h)}
              >
                {h}:00
              </button>
            ))}
          </div>
        </div>
        {weatherShown && (
          <label className={`${rowCls} ${line} cursor-pointer`}>
            <Lead icon="cloud" title={t("Keď sa zhorší počasie")} sub={t("Dáme vedieť skôr, ak prídu búrky či silný vietor")} />
            <Switch
              on={wx}
              label={t("Keď sa zhorší počasie")}
              onFlip={() => {
                setWeatherAlerts(!wx);
                replanAll();
              }}
            />
          </label>
        )}
        {app && (
          <button type="button" onClick={() => void app.call("settings.open")} className={`${rowCls} ${line} hover:bg-[var(--segment-bg)]`}>
            <Lead icon="walker" title={t("Na trase")} sub={t("Čas otočiť sa a západ slnka prejdú aj cez Sústredenie (v nastaveniach iPhonu: Upozornenia, Časovo citlivé)")} />
            <Chev />
          </button>
        )}
      </Section>

      <Section title={app ? t("Povolenia v iPhone") : t("Povolenia v prehliadači")}>
        <div className={rowCls}>
          <Lead icon="pin" title={t("Poloha")} sub={t("Výlety podľa vzdialenosti, kde ste na trase")} />
          <PermPill state={perms.location} />
        </div>
        {perms.notify !== "unavailable" && (
          <div className={`${rowCls} ${line}`}>
            <Lead icon="bell" title={t("Upozornenia")} sub={t("Pripomienky pred výletom a na trase")} />
            <PermPill state={perms.notify} />
          </div>
        )}
        {perms.health !== "unavailable" && (
          <div className={`${rowCls} ${line}`}>
            <Lead icon="heart" title={t("Apple Zdravie")} sub={t("Ukladá prejdené túry")} />
            <PermPill state={perms.health} />
          </div>
        )}
        {perms.health !== "unavailable" && (
          <label className={`${rowCls} ${line} cursor-pointer`}>
            <Lead
              icon="heart"
              title={t("Ukladať túry do Zdravia")}
              sub={
                perms.health === "denied"
                  ? t("Zápis do Zdravia je pre Túruj vypnutý: Zdravie → profil → Aplikácie → Túruj.")
                  : t("Každá ukončená túra sa uloží sama. Pri zapnutí sa iPhone hneď opýta na povolenie.")
              }
            />
            <Switch
              on={healthAuto}
              label={t("Ukladať túry do Zdravia")}
              onFlip={() => {
                const on = !healthAuto;
                setHealthAuto(on);
                if (!on || !app) return;
                markHealthAsked();
                // Build 12 on: Apple's Health sheet right away, so it can be tried at home (Peter 28 Dec 2026).
                // Older builds: the walk just done counts too, and saving it is what makes iPhone ask.
                void askHealthAccess().then((p) => {
                  if (p === "allowed") setPerms((x) => ({ ...x, health: "granted" }));
                  else if (p === "denied") setPerms((x) => ({ ...x, health: "denied" }));
                  return app.call("track.list");
                }).then(async (list) => {
                  for (const w of asTracks(list)) await autoSaveToHealth(w);
                  const h = (await app.call("health.status", { id: "" }).catch(() => null)) as { permission?: string } | null;
                  if (h?.permission === "allowed") setPerms((p) => ({ ...p, health: "granted" }));
                  else if (h?.permission === "denied") setPerms((p) => ({ ...p, health: "denied" }));
                }, () => {});
              }}
            />
          </label>
        )}
        <div className={`${line} px-4 py-3`}>
          {app ? (
            <button type="button" onClick={() => void app.call("settings.open")} className="min-h-11 w-full rounded-xl bg-[var(--accent-soft)] text-[15px] font-bold text-[var(--accent)]">
              {t("Otvoriť nastavenia iPhonu")}
            </button>
          ) : (
            <p className="text-[13px] text-[var(--muted)]">{t("Zmeníte ich v nastaveniach prehliadača, pri adrese stránky.")}</p>
          )}
        </div>
      </Section>

      <Section title={t("Účet a údaje")}>
        <button type="button" onClick={() => openSignIn()} className={`${rowCls} hover:bg-[var(--segment-bg)]`}>
          <Lead icon="person" title={t("Účet")} sub={!loaded ? null : account ? t("Prihlásený") : t("Prihláste sa a výlety budete mať aj na inom zariadení")} />
          <Chev />
        </button>
        <LangLink href="/ulozene" className={`${rowCls} ${line} hover:bg-[var(--segment-bg)]`}>
          <Lead icon="download" title={t("Mapy bez signálu")} sub={t("{n} z {all} uložených výletov v tomto zariadení", { n: offline, all: trips.length })} />
          <Chev />
        </LangLink>
        {countOff !== null && (
          <label className={`${rowCls} ${line} cursor-pointer`}>
            <Lead icon="lock" title={t("Nepočítať ma v návštevách")} />
            <Switch
              on={countOff}
              label={t("Nepočítať ma v návštevách")}
              onFlip={() => {
                setOptedOut(!countOff);
                setCountOff(!countOff);
              }}
            />
          </label>
        )}
        <div className={`${line} flex flex-col gap-3 px-4 py-3`}>
          {asking ? (
            <>
              <p className="text-sm">{t("Vymaže uložené výlety, štart a ďalšie nastavenia Túruj v tomto zariadení. Nič iné v ňom sa nezmení a výlety uložené v účte zostanú.")}</p>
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
            <button type="button" onClick={() => setAsking(true)} className="flex min-h-11 items-center gap-3 text-left">
              <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-[var(--danger-bg)] text-[var(--danger)]">
                <UiIcon name="trash" size={17} />
              </span>
              {/* Peter 27 Dec: "everything from this device" read as wiping the phone; say whose data and what goes. */}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px] font-semibold text-[var(--danger)]">{t("Vymazať údaje Túruj")}</span>
                <span className="text-[13px] leading-snug text-[var(--muted)]">{t("Uložené výlety, štart a nastavenia v tomto zariadení")}</span>
              </span>
            </button>
          )}
        </div>
      </Section>

      <Section>
        <LangLink href="/napiste-nam" className={`${rowCls} hover:bg-[var(--segment-bg)]`}>
          <Lead icon="chat" title={t("Napíšte nám")} sub={t("Nápad, chyba, pochvala")} />
          <Chev />
        </LangLink>
      </Section>

      {app && <p className="text-center text-xs text-[var(--muted)]">Túruj {app.version}</p>}
      {startOpen && <StartSheet onClose={() => setStartOpen(false)} />}
    </div>
  );
}
