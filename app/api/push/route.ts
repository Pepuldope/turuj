import { refuseOnPreview } from "@/lib/previewGuard";
import { getDb } from "@/lib/d1";
import { REMINDER_KINDS, cancelEve, cancelReminders, cancelWatch, cleanName, eveText, planEve, planReminders, planWatch, vapidKeys } from "@/lib/pushPlan";
import { apnsConfig, apnsEndpoint, apnsSubOf } from "@/lib/apns";
import type { PlanItem, ReminderKind } from "@/lib/pushPlan";
import { eveAtFor, eveHourOf } from "@/lib/eve";
import type { EveJob } from "@/lib/eve";
import { OTHER_SITE, TOO_MANY, declaredTooBig, fromOtherSite, overCallLimit } from "@/lib/routeGuard";
import { isPushEndpoint, pushKeysLookRight, sendPush, vapidPublicKey } from "@/lib/webPush";
import type { PushSub } from "@/lib/webPush";

// Reminders during a walk (lib/pushPlan.ts). GET: the key the browser subscribes with.
// POST {action: "plan" | "cancel", sub, slug, ...}: our pages only, a few calls a minute.
// The iPhone app plans its reminders on the phone; it comes here only for the forecast watch
// (action "watch" / "watch-cancel", sub = {apns, env}: lib/apns.ts, lib/weatherWatch.ts).

const MAX_BODY = 3000;
const NO_DB = () => Response.json({ error: "Pripomienky teraz nefungujú." }, { status: 503 });

export async function GET(request: Request): Promise<Response> {
  // The first call makes and stores the signing key: a write.
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  const db = await getDb();
  if (!db) return NO_DB();
  return Response.json({ key: vapidPublicKey(await vapidKeys(db)) });
}

function subOf(v: unknown): PushSub | null {
  const s = v as PushSub | null;
  if (!s || typeof s.endpoint !== "string" || !isPushEndpoint(s.endpoint)) return null;
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return null;
  if (s.keys.p256dh.length > 200 || s.keys.auth.length > 100 || s.endpoint.length > 1000) return null;
  if (!pushKeysLookRight(s.keys)) return null;
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

/** The evening reminder's job, checked: numbers in Slovakia, a few short dates, a plain name. */
function eveJob(b: Record<string, unknown>, slug: string, lang: "sk" | "en"): EveJob | null {
  const j = b.job as Record<string, unknown> | undefined;
  if (!j) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const lat = n(j.lat);
  const lon = n(j.lon);
  const from = n(j.from);
  const to = n(j.to);
  const leave = j.leave === null || j.leave === undefined ? null : n(j.leave);
  if (lat === null || lon === null || from === null || to === null || to < from) return null;
  if (lat < 47 || lat > 50 || lon < 16 || lon > 23) return null;
  const closed = (Array.isArray(j.closedUntil) ? j.closedUntil : []).filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 5);
  return { name: cleanName(b.name), slug, lang, lat, lon, from, to, leave, closedUntil: closed };
}

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request)) return OTHER_SITE();
  if (await overCallLimit(request, "push")) return TOO_MANY();
  let body: Record<string, unknown>;
  try {
    if (declaredTooBig(request, MAX_BODY * 4)) throw new Error("too long");
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw new Error("too long");
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const slug = typeof body.slug === "string" && /^[a-z0-9-]{1,140}$/.test(body.slug) ? body.slug : null;
  const lang = body.lang === "en" ? "en" : "sk";
  if (body.action === "watch" || body.action === "watch-cancel") {
    const app = apnsSubOf(body.sub);
    if (!app || !slug) return Response.json({ error: "bad request" }, { status: 400 });
    // No Apple key on the server yet: say so, and the app keeps only its own reminders.
    if (!apnsConfig({ APNS_KEY: process.env.APNS_KEY, APNS_KEY_ID: process.env.APNS_KEY_ID })) return Response.json({ planned: false });
    // The key is for Apple's production server only (TestFlight, App Store): a build run from Xcode gets no alerts.
    if (app.env === "sandbox" && body.action === "watch") return Response.json({ planned: false });
    const db = await getDb();
    if (!db) return NO_DB();
    try {
      if (body.action === "watch-cancel") {
        await cancelWatch(db, apnsEndpoint(app), slug);
        return Response.json({ ok: true });
      }
      const job = eveJob(body, slug, lang);
      if (!job) return Response.json({ error: "bad request" }, { status: 400 });
      return Response.json({ planned: await planWatch(db, app, job) });
    } catch (err) {
      console.warn("[push] watch failed:", err);
      return Response.json({ error: "Pripomienky sa teraz nepodarilo nastaviť." }, { status: 503 });
    }
  }
  const sub = subOf(body.sub);
  if (!sub || !slug) return Response.json({ error: "bad request" }, { status: 400 });
  const db = await getDb();
  if (!db) return NO_DB();
  try {
    if (body.action === "cancel") {
      const kind = REMINDER_KINDS.includes(body.kind as ReminderKind) ? (body.kind as ReminderKind) : undefined;
      await cancelReminders(db, sub.endpoint, slug, kind);
      return Response.json({ ok: true });
    }
    if (body.action === "eve" || body.action === "eve-test") {
      const job = eveJob(body, slug, lang);
      const date = typeof body.date === "string" ? body.date : "";
      if (!job) return Response.json({ error: "bad request" }, { status: 400 });
      if (body.action === "eve-test") {
        // Only ever to the asker's own phone: shows the message as it would arrive, right now.
        const got = await sendPush(sub, await eveText(job), await vapidKeys(db));
        return Response.json({ ok: got === "ok" });
      }
      // The hour picked on /nastavenia (17-21, else 19) and whether weather alerts are wanted.
      const at = eveAtFor(date, eveHourOf(body.hour));
      if (at === null) return Response.json({ error: "bad request" }, { status: 400 });
      return Response.json({ planned: await planEve(db, sub, job, at, Date.now(), body.watch !== false) });
    }
    if (body.action === "eve-cancel") {
      await cancelEve(db, sub.endpoint, slug);
      return Response.json({ ok: true });
    }
    if (body.action === "plan") {
      const items: PlanItem[] = (Array.isArray(body.items) ? body.items : [])
        .map((i: { kind?: unknown; at?: unknown }) => ({ kind: i?.kind as ReminderKind, at: Number(i?.at) }))
        .filter((i: PlanItem) => Number.isFinite(i.at));
      const planned = await planReminders(db, sub, slug, cleanName(body.name), items, lang);
      return Response.json({ planned });
    }
  } catch (err) {
    console.warn("[push] failed:", err);
    return Response.json({ error: "Pripomienky sa teraz nepodarilo nastaviť." }, { status: 503 });
  }
  return Response.json({ error: "bad request" }, { status: 400 });
}
