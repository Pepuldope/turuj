"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "@/lib/dialogFocus";
import { useHideTabBar } from "@/lib/tabBar";
import { useScrollLock } from "@/lib/useScrollLock";
import { useLeave } from "@/lib/usePresence";
import { longDay } from "@/lib/days";
import { formatDurationShort } from "@/lib/format";
import { decimal } from "@/lib/lang";
import { useLang, useT } from "@/lib/i18n";
import { canSaveToHealth, nativeApp, useNativeApp } from "@/lib/nativeApp";
import { askHealthAccess, autoSaveToHealth, healthAskDue, healthAsked, healthAutoSince, markHealthAsked, setHealthAuto } from "@/lib/healthPref";
import { keptReview } from "@/lib/reviewed";
import { sendReview } from "@/lib/sendReview";
import type { ReviewAnswers } from "@/lib/sendReview";
import { track } from "@/lib/analytics";
import { bigPhoto, planNumbers } from "@/lib/tripDone";
import { confirmPlanVisit } from "@/lib/confirmPlanVisit";
import { planKey, useSavedTrips } from "@/lib/savedTrips";
import type { SavedTrip } from "@/lib/savedTrips";
import type { DoneNumbers } from "@/lib/tripDone";
import { NO_ANSWERS, ReviewFields } from "@/components/ReviewFields";
import { photoFocus } from "@/lib/photoFocus";
import { useThumb } from "@/components/TripCard";
import { UiIcon } from "@/components/UiIcon";
import { PILL_SOFT } from "@/components/ActionMenu";
import { Reveal } from "@/components/Reveal";

/** Opens Apple's Health app: the iPhone app hands links that are not ours to the system (WebViewController). */
const HEALTH_APP = "x-apple-health://";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]";

type Health = "none" | "ask" | "saving" | "saved" | "failed";

/**
 * The screen after a trip (Peter 1 Jan 2027, design A, look "White 2": https://claude.ai/artifact/LqmUnZmEfLnx1WUEQxRBNe):
 * the trip's photo at the top fading into white, "Pekná túra!", what was walked (the recording's numbers in the iPhone app,
 * else the plan's), the stars, and after a star the three short choices. Rating stays optional and
 * goes out with Hotovo. The visit itself is already saved by whoever opens this. In the app: the walk's GPX and the
 * Health line ("Uložené v aplikácii Zdravie", a tap opens Health); asked once, here, if walks should go to Health.
 */
export function TripDone({
  slug,
  name,
  date,
  numbers,
  planned,
  walkId,
  reviewed,
  onReviewed,
  sample = false,
  onClose,
}: {
  /** The preview's sample (?ukazka=): sends no review and asks nothing of Health. */
  sample?: boolean;
  /** The trip walked: its photo and the review are of this trip. */
  slug: string;
  name: string;
  /** The day of the trip, YYYY-MM-DD. */
  date: string;
  numbers: DoneNumbers;
  /** The plan's numbers, said small under a recording's own ("plán bol 5,4 km a 2 h 30"). */
  planned?: DoneNumbers | null;
  /** The recording just ended (iPhone app): GPX and Health. */
  walkId?: string;
  reviewed: boolean;
  onReviewed?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const app = useNativeApp();
  useHideTabBar(true);
  useScrollLock();
  const dlg = useRef<HTMLDivElement>(null);
  useModalFocus(dlg);
  const { state: motion, leave } = useLeave();
  const thumb = useThumb(slug);
  /** 0: the 960 px photo; 1: Commons refused that size, the card's own thumbnail; 2: no photo at all. */
  const [fallback, setFallback] = useState(0);
  const photo = fallback === 0 ? bigPhoto(thumb) : fallback === 1 ? thumb : null;
  const [answers, setAnswers] = useState<ReviewAnswers>(() => (reviewed ? keptReview(slug) : NO_ANSWERS));
  const [before] = useState(answers);
  const [sending, setSending] = useState<"idle" | "sending" | "error">("idle");
  const [health, setHealth] = useState<Health>("none");

  // A recorded walk: Health saves it by itself when switched on; the first time, the question is asked here.
  useEffect(() => {
    if (!walkId || !canSaveToHealth(app)) return;
    const ask = healthAskDue(true, healthAutoSince(), healthAsked());
    void (async () => {
      if (ask) return setHealth("ask");
      setHealth("saving");
      const r = await autoSaveToHealth({ id: walkId, endedAt: Date.now() });
      setHealth(r === "saved" || r === "already" ? "saved" : r === null ? "none" : "failed");
    })();
  }, [walkId, app]);

  const close = () => leave(onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave(onClose);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave, onClose]);

  async function healthYes() {
    markHealthAsked();
    setHealth("saving");
    await askHealthAccess();
    setHealthAuto(true);
    const r = walkId ? await autoSaveToHealth({ id: walkId, endedAt: Date.now() }) : null;
    setHealth(r === "saved" || r === "already" ? "saved" : "failed");
  }

  const changed = answers.stars !== before.stars || answers.fit !== before.fit || answers.crowded !== before.crowded || answers.timing !== before.timing;

  async function done() {
    if (sample) return close();
    if (health === "ask") markHealthAsked();
    if (answers.stars === 0 || !changed) return close();
    setSending("sending");
    const r = await sendReview(slug, answers);
    if (r === "error") return setSending("error");
    onReviewed?.();
    close();
  }

  const km = numbers.distanceM !== null ? decimal(lang, numbers.distanceM / 1000) : null;
  const source =
    numbers.from === "walk"
      ? planned?.distanceM != null
        ? t("Podľa záznamu v appke · plán bol {km} km a {time}", { km: decimal(lang, planned.distanceM / 1000), time: formatDurationShort(planned.minutes) })
        : t("Podľa záznamu v appke")
      : t("Podľa vášho plánu");

  return createPortal(
    <div ref={dlg} role="dialog" aria-modal="true" aria-label={t("Pekná túra!")} className="fixed inset-0 z-50 outline-none">
      {/* Phone: the whole screen. Computer: a window as wide as a phone over the dimmed page, not a screen-wide photo
          (Peter 1 Jan 2027: "a bit jarring on desktop. But on phone its good"). */}
      <div data-state={motion} onClick={(e) => e.target === e.currentTarget && close()} className="pres pres-backdrop absolute inset-0 flex md:items-center md:justify-center md:bg-black/45 md:p-6">
        <div className="flex h-full w-full flex-col overflow-y-auto overscroll-contain bg-[var(--card-bg)] md:h-auto md:max-h-full md:w-[600px] md:rounded-[28px] md:shadow-[var(--shadow-float)]">
        {/* The photo at the top melts into the page's white (Peter 1 Jan 2027, design round 4 "White 2"), and takes all the
            height the rest leaves free, so no blank space is left at the bottom; it gives way when the questions open. */}
        <div className="relative min-h-[300px] flex-1 shrink-0 basis-[300px] overflow-hidden md:h-[320px] md:min-h-0 md:flex-none md:basis-auto">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- a remote Wikimedia photo, as on the trip cards
            <img
              src={photo}
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              style={{ objectPosition: photoFocus(photo) }}
              onError={() => setFallback((f) => f + 1)}
              className="img-fade-in absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <NoPhotoHills />
          )}
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,transparent_45%,color-mix(in_srgb,var(--card-bg)_85%,transparent)_82%,var(--card-bg)_100%)]" />
        </div>
        <div className="relative mx-auto -mt-[70px] flex w-full max-w-[520px] shrink-0 flex-col gap-4 px-[18px] md:max-w-none md:gap-5 md:px-8 pb-[max(26px,env(safe-area-inset-bottom))] md:pb-8">
          <div className="flex flex-col gap-0.5">
            <p className="text-[15px] font-bold text-[var(--accent)]">{t("Pekná túra!")}</p>
            <h2 className="font-display text-[34px] leading-[1.05] md:text-[40px] font-extrabold break-words">{name}</h2>
            <p className="text-[15px] text-[var(--muted)]">{longDay(date, lang)}</p>
          </div>
          <dl className="flex gap-2.5 border-y border-[var(--border)] py-3">
            {km && <Num big={km} unit="km" small={numbers.from === "walk" ? t("prejdené") : t("podľa plánu")} />}
            <Num big={formatDurationShort(numbers.minutes)} small={numbers.from === "walk" ? t("na trase") : t("túra")} />
            {numbers.ascentM !== null && <Num big={String(numbers.ascentM)} unit="m" small={t("stúpanie")} />}
          </dl>
          <p className="-mt-2 text-[13px] text-[var(--muted)]">{source}</p>

          <div className="flex flex-col items-center gap-1.5">
            <p className="text-[20px] font-bold md:text-[24px]">
              {t("Aký bol výlet?")} <span className="text-[14px] font-medium text-[var(--muted)] md:text-[16px]">· {t("nepovinné")}</span>
            </p>
            <div className="flex w-full max-w-[340px] justify-between md:max-w-[440px]" role="radiogroup" aria-label={t("Hviezdičky")}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={answers.stars === n}
                  aria-label={t("{n} z 5", { n })}
                  onClick={() => setAnswers({ ...answers, stars: n })}
                  className={`px-1 text-[50px] leading-none md:text-[64px] transition-transform active:scale-90 ${focus} ${n <= answers.stars ? "text-[#f5b301]" : "text-[var(--border)]"}`}
                >
                  ★
                </button>
              ))}
            </div>
          </div>
          <Reveal open={answers.stars > 0}>
            <div className="flex flex-col gap-3">
              <ReviewFields value={answers} onChange={setAnswers} detail choices />
            </div>
          </Reveal>

          {walkId && app && (
            <button
              type="button"
              onClick={() => {
                track("walk_gpx", { trail: slug });
                void nativeApp()?.call("track.share", { id: walkId }).catch(() => {});
              }}
              className={PILL_SOFT}
            >
              <UiIcon name="download" size={18} />
              {t("Uložiť GPX")}
            </button>
          )}
          {health === "ask" && (
            <div className="flex items-center gap-3 rounded-2xl bg-[var(--accent-soft)] px-3.5 py-2.5">
              <UiIcon name="heart" size={18} className="text-[#e0245e]" />
              <p className="min-w-0 flex-1 text-[14.5px] leading-snug font-semibold">{t("Ukladať túry do aplikácie Zdravie?")}</p>
              <button type="button" onClick={() => void healthYes()} className={`min-h-11 shrink-0 rounded-full bg-[var(--accent)] px-4 text-[14.5px] font-bold text-[var(--accent-contrast)] ${focus}`}>
                {t("Áno")}
              </button>
            </div>
          )}
          {health === "saved" && (
            // A tap opens Apple's Health app (Peter 1 Jan 2027).
            <a href={HEALTH_APP} className={`inline-flex min-h-11 items-center justify-center gap-1.5 self-center text-[14.5px] font-bold text-[var(--ok)] underline-offset-4 hover:underline ${focus}`}>
              <UiIcon name="check" size={16} />
              {t("Uložené v aplikácii Zdravie")}
              <UiIcon name="chev" size={14} />
            </a>
          )}
          {health === "failed" && <p className="text-center text-[13.5px] text-[var(--muted)]">{t("Do aplikácie Zdravie sa to nepodarilo uložiť. Skúsite to v Moje výlety.")}</p>}

          {sending === "error" && (
            <p className="flex items-start gap-1.5 rounded-xl bg-[var(--danger-bg)] px-3 py-2 text-[13.5px] text-[var(--danger)]">
              <UiIcon name="warn" size={16} className="mt-0.5" />
              <span>{t("Hodnotenie sa nepodarilo odoslať. Skúste znova, alebo zavrite bez neho.")}</span>
            </p>
          )}
          <button
            type="button"
            autoFocus
            disabled={sending === "sending"}
            onClick={() => void done()}
            className={`min-h-[52px] w-full rounded-full bg-[var(--accent)] px-4 text-[16px] font-bold text-[var(--accent-contrast)] disabled:opacity-60 ${focus}`}
          >
            {sending === "sending" ? t("Odosielam…") : sending === "error" ? t("Skúsiť znova") : t("Hotovo")}
          </button>
          {sending === "error" && (
            <button type="button" onClick={close} className={`min-h-11 self-center text-[14.5px] font-bold text-[var(--accent)] underline ${focus}`}>
              {t("Zavrieť bez hodnotenia")}
            </button>
          )}
        </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Num({ big, unit, small }: { big: string; unit?: string; small: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <dd className="whitespace-nowrap tabular-nums">
        <b className="text-[24px] font-extrabold">{big}</b>
        {unit && <span className="text-[15px] font-semibold"> {unit}</span>}
      </dd>
      <dt className="order-last text-[13px] text-[var(--muted)]">{small}</dt>
    </div>
  );
}

/** No photo of the place: a calm evening sky over hills, in the site's colours. */
function NoPhotoHills() {
  return (
    <svg aria-hidden viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <defs>
        <linearGradient id="done-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fb4e6" />
          <stop offset="0.55" stopColor="#f3c98b" />
        </linearGradient>
      </defs>
      <rect width="390" height="844" fill="url(#done-sky)" />
      <circle cx="290" cy="300" r="36" fill="#ffe2a0" />
      <path d="M0 430 L80 360 L150 410 L240 330 L390 420 L390 844 L0 844 Z" fill="#6f8f9f" />
      <path d="M0 500 L110 440 L200 490 L300 430 L390 480 L390 844 L0 844 Z" fill="#4d6f61" />
    </svg>
  );
}

/**
 * "Áno, boli sme" on a saved plan (Moje výlety, home, the trip page): the plan becomes a visit on its own day at once,
 * and the done screen shows the plan's numbers (Peter 1 Jan 2027: the same screen as after a walk in the app).
 */
export function PlanDone({ trip, how, reviewed, onClose }: { trip: SavedTrip; how: "ask" | "home" | "list"; reviewed?: boolean; onClose: () => void }) {
  const { patch } = useSavedTrips();
  const confirmed = useRef(false);
  useEffect(() => {
    if (confirmed.current) return;
    confirmed.current = true;
    confirmPlanVisit(trip, trip.date, patch, how);
  }, [trip, patch, how]);
  return (
    <TripDone
      slug={trip.slug}
      name={trip.name}
      date={trip.date}
      numbers={planNumbers(trip)}
      reviewed={reviewed ?? !!trip.reviewed}
      onReviewed={() => patch(planKey(trip), { reviewed: true })}
      onClose={onClose}
    />
  );
}
