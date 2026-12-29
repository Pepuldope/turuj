"use client";
import { useEffect, useState } from "react";
import { cancelEveFor, planKey, useSavedTrips } from "@/lib/savedTrips";
import { canRecord, canWeatherAlerts, nativeNotifications, useNativeApp } from "@/lib/nativeApp";
import {
  EVE_HOURS,
  setEveHour,
  setEveReminders,
  setStartReminders,
  setWalkReminders,
  setWeatherAlerts,
  useEveHour,
  useEveReminders,
  useStartReminders,
  useWalkReminders,
  useWeatherAlerts,
} from "@/lib/notifyPrefs";
import { replantEve } from "@/lib/movePlan";
import { shortDay } from "@/lib/days";
import { todayIso } from "@/lib/homeOrder";
import { useLang, useT } from "@/lib/i18n";
import { support } from "@/components/TrailReminders";
import { Chev, Lead, PermPill, Section, Switch, line, rowCls, seg, type Perm } from "@/components/SettingsPage";

// /nastavenia/upozornenia (Peter 28 Dec 2026: "a specific notifications tab in settings to be able to change everything
// that goes through notifications in one spot"; option A of round 3, design https://claude.ai/artifact/3heBnRqdv87DvbFRcGMrKg):
// the permission first, then grouped by when each one comes, then each saved trip's own reminder switch.

export function NotificationsPage() {
  const t = useT();
  const lang = useLang();
  const app = useNativeApp();
  const { trips, patch } = useSavedTrips();
  const eveOn = useEveReminders();
  const hour = useEveHour();
  const wx = useWeatherAlerts();
  const walkOn = useWalkReminders();
  const startOn = useStartReminders();
  const [can, setCan] = useState<ReturnType<typeof support>>("no");
  const [perm, setPerm] = useState<Perm>("unknown");

  useEffect(() => {
    const s = support();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCan(s);
    let gone = false;
    void (async () => {
      let p: Perm = "unavailable";
      if (app) {
        const n = await nativeNotifications();
        p = n === "default" ? "prompt" : n;
      } else if (typeof Notification !== "undefined") {
        p = Notification.permission === "default" ? "prompt" : Notification.permission;
      }
      if (!gone) setPerm(p);
    })();
    return () => {
      gone = true;
    };
  }, [app]);

  const canPush = can === "ok" || can === "app";
  const today = todayIso();
  const upcoming = trips.filter((trip) => trip.date >= today && !trip.doneAt).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const withEve = upcoming.filter((trip) => trip.eve === true);
  // A change reaches the reminders already planned, not only the next ones.
  const replanAll = () => setTimeout(() => withEve.forEach((trip) => void replantEve(trip, lang)), 0);
  const weatherShown = canPush && (!app || canWeatherAlerts(app));

  function flipEve() {
    const on = !eveOn;
    setEveReminders(on);
    if (on) replanAll();
    else for (const trip of withEve) void cancelEveFor(planKey(trip));
  }

  function flipTrip(key: string, on: boolean) {
    const trip = upcoming.find((x) => planKey(x) === key);
    if (!trip) return;
    patch(key, { eve: on });
    if (on) setTimeout(() => void replantEve({ ...trip, eve: true }, lang), 0);
    else void cancelEveFor(key);
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1.5 rounded-[var(--radius-card)] bg-[var(--accent-soft)] p-4">
        <h1 className="text-[1.9rem] leading-tight font-extrabold">{t("Upozornenia")}</h1>
        <p className="text-[15px]">{t("Všetko, čo vám Túruj pošle, na jednom mieste.")}</p>
      </header>

      {perm !== "unavailable" && (
        <Section>
          <div className={rowCls}>
            <Lead icon="bell" title={app ? t("Upozornenia v iPhone") : t("Upozornenia v prehliadači")} sub={t("Bez nich nepríde nič z tohto zoznamu")} />
            <PermPill state={perm} />
          </div>
          <div className="px-4 pb-3">
            {app ? (
              <button type="button" onClick={() => void app.call("settings.open")} className="min-h-11 w-full rounded-xl bg-[var(--accent-soft)] text-[15px] font-bold text-[var(--accent)]">
                {t("Otvoriť nastavenia iPhonu")}
              </button>
            ) : (
              <p className="text-[13px] text-[var(--muted)]">{t("Zmeníte ich v nastaveniach prehliadača, pri adrese stránky.")}</p>
            )}
          </div>
        </Section>
      )}
      {!canPush && can === "iphone-browser" && (
        <p className="mx-1.5 text-[13px] text-[var(--muted)]">{t("Na iPhone posiela Túruj upozornenia v aplikácii alebo po pridaní stránky na plochu.")}</p>
      )}

      <Section title={t("Pred výletom")}>
        <label className={`${rowCls} cursor-pointer`}>
          <Lead icon="moon" title={t("Večer pred výletom")} sub={t("Počasie a kedy vyraziť")} />
          <Switch on={eveOn} label={t("Večer pred výletom")} onFlip={flipEve} />
        </label>
        <div role="radiogroup" aria-label={t("Čas pripomienky")} className="mx-4 mb-3 ml-[3.6rem] grid grid-cols-4 gap-[3px] rounded-full bg-[var(--segment-bg)] p-[3px]">
          {EVE_HOURS.map((h) => (
            <button
              key={h}
              type="button"
              role="radio"
              aria-checked={hour === h}
              disabled={!eveOn}
              onClick={() => {
                setEveHour(h);
                replanAll();
              }}
              className={`${seg(hour === h)} disabled:opacity-50`}
            >
              {h}:00
            </button>
          ))}
        </div>
        {weatherShown && (
          <label className={`${rowCls} ${line} cursor-pointer`}>
            <Lead icon="cloud" title={t("Keď sa zhorší počasie")} sub={t("Búrky či silný vietor, najviac 2-krát")} />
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
      </Section>

      <Section title={t("V deň výletu")}>
        {app && canRecord(app) && (
          <label className={`${rowCls} cursor-pointer`}>
            <Lead icon="boot" title={t("Ste na štarte?")} sub={t("V čase odchodu, ťuknutím začnete záznam")} />
            <Switch
              on={startOn}
              label={t("Ste na štarte?")}
              onFlip={() => {
                setStartReminders(!startOn);
                replanAll();
              }}
            />
          </label>
        )}
        <label className={`${rowCls} ${app && canRecord(app) ? line : ""} cursor-pointer`}>
          <Lead icon="walker" title={t("Na trase")} sub={t("Čas otočiť sa a 45 min pred západom slnka")} />
          <Switch on={walkOn} label={t("Na trase")} onFlip={() => setWalkReminders(!walkOn)} />
        </label>
        {app && (
          <button type="button" onClick={() => void app.call("settings.open")} className={`${rowCls} ${line} hover:bg-[var(--segment-bg)]`}>
            <Lead icon="clock" title={t("Aj cez Sústredenie")} sub={t("V iPhone: Upozornenia › Túruj › Časovo citlivé")} />
            <Chev />
          </button>
        )}
      </Section>

      <Section title={t("Tipy")}>
        <div className={`${rowCls} text-[var(--muted)]`}>
          <Lead icon="star" title={t("Tipy na víkend")} sub={t("3 výlety na pekný víkend, raz za týždeň. Pribudnú vo februári.")} />
          <span className="shrink-0 rounded-full bg-[var(--neutral-bg)] px-2.5 py-0.5 text-xs font-bold">{t("od februára")}</span>
        </div>
      </Section>

      {canPush && upcoming.length > 0 && (
        <Section title={t("Výlety s pripomienkou")}>
          {upcoming.map((trip, i) => {
            const key = planKey(trip);
            return (
              <label key={key} className={`${rowCls} ${i ? line : ""} ${eveOn ? "cursor-pointer" : "text-[var(--muted)]"}`}>
                <Lead icon="pin" title={trip.name} sub={`${shortDay(trip.date, lang)}, ${t("vyrážate {time}", { time: trip.time })}`} />
                {eveOn ? <Switch on={trip.eve === true} label={trip.name} onFlip={() => flipTrip(key, trip.eve !== true)} /> : null}
              </label>
            );
          })}
          <p className={`${line} px-4 py-2.5 text-[13px] text-[var(--muted)]`}>
            {eveOn ? t("Vypnete pripomienku len pre jeden výlet.") : t("Večerné pripomienky sú vypnuté pre všetky výlety.")}
          </p>
        </Section>
      )}
    </div>
  );
}
