import { refuseOnPreview } from "@/lib/previewGuard";
import { CODE_MIN, accountDb, cleanEmail, codeTooSoon, dropLoginCode, newLoginCode, randomCode } from "@/lib/auth";
import { spendMail } from "@/lib/dayBudget";
import { sendCodeMail } from "@/lib/authMail";
import { OTHER_SITE, TOO_MANY, clientKey, fromOtherSite, notJson, overCallLimit } from "@/lib/routeGuard";

// Step 1 of the email sign-in: a 6-digit code to the given address (lib/auth.ts).

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request) || notJson(request)) return OTHER_SITE();
  if (await overCallLimit(request, "auth")) return TOO_MANY();
  let body: { email?: unknown; lang?: unknown } = {};
  try {
    body = JSON.parse((await request.text()).slice(0, 500));
  } catch {}
  const email = cleanEmail(body.email);
  if (!email) return Response.json({ error: "email" }, { status: 400 });
  const code = randomCode();
  try {
    // Order matters (outside review, Dec 2026): the cap is checked before a code is stored, so a refused
    // request never replaces the code already in the inbox, and a code whose mail failed is dropped again.
    const soon = await codeTooSoon(email);
    if (soon === "wait") return Response.json({ error: "wait" }, { status: 429 });
    if (soon === "no-db") return Response.json({ error: "off" }, { status: 503 });
    // The free plan sends 100 emails a day for the whole site (outside review A3): per address, per
    // sender and site-wide caps, so one script can't switch email sign-in off for everyone.
    if (!(await spendMail(await accountDb(), email, clientKey(request.headers.get("CF-Connecting-IP"))))) {
      return Response.json({ error: "today" }, { status: 429 });
    }
    const ask = await newLoginCode(email, code);
    if (ask === "wait") return Response.json({ error: "wait" }, { status: 429 });
    if (ask === "no-db") return Response.json({ error: "off" }, { status: 503 });
    const sent = await sendCodeMail(email, code, CODE_MIN, body.lang === "en" ? "en" : "sk");
    if (!sent) {
      await dropLoginCode(email, code);
      return Response.json({ error: "mail" }, { status: 503 });
    }
    return Response.json({ sent: true });
  } catch (err) {
    console.warn("[auth] code not made:", err);
    return Response.json({ error: "off" }, { status: 503 });
  }
}
