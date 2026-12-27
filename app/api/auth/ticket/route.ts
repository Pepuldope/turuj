import { refuseOnPreview } from "@/lib/previewGuard";
import { redeemAppTicket, sessionCookie, startSession } from "@/lib/auth";
import { OTHER_SITE, TOO_MANY, fromOtherSite, notJson, overCallLimit } from "@/lib/routeGuard";

// The last step of "Pokračovať cez Google" in the iPhone app. Google refuses to sign in inside the app's web view, so the
// app runs our normal Google flow (app/api/auth/google, ?app=1) in Apple's sign-in sheet. That ends with a one-time
// ticket in a turuj:// link; the page posts it here with the verifier the app kept, and gets the normal session cookie.

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request) || notJson(request)) return OTHER_SITE();
  if (await overCallLimit(request, "auth")) return TOO_MANY();
  let body: { ticket?: unknown; verifier?: unknown } = {};
  try {
    body = JSON.parse((await request.text()).slice(0, 1000));
  } catch {}
  try {
    const got = await redeemAppTicket(String(body.ticket ?? ""), String(body.verifier ?? ""));
    if (!got) return Response.json({ error: "ticket" }, { status: 400 });
    const token = await startSession(got.account.id, got.method);
    return Response.json({ account: { email: got.account.email, name: got.account.name } }, { headers: { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" } });
  } catch (err) {
    console.warn("[auth] ticket failed:", err);
    return Response.json({ error: "off" }, { status: 503 });
  }
}
