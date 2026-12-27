import { refuseOnPreview } from "@/lib/previewGuard";
import { accountForApple, sessionCookie, startSession } from "@/lib/auth";
import { checkAppleToken } from "@/lib/appleSignIn";
import { OTHER_SITE, TOO_MANY, fromOtherSite, notJson, overCallLimit } from "@/lib/routeGuard";

// "Pokračovať s Apple" in the iPhone app (lib/appleSignIn.ts). The app shows Apple's sheet, the page posts what Apple
// gave it: the identity token, the raw nonce behind it and, on the very first sign-in only, the person's name.

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request) || notJson(request)) return OTHER_SITE();
  if (await overCallLimit(request, "auth")) return TOO_MANY();
  let body: { identityToken?: unknown; nonce?: unknown; name?: unknown } = {};
  try {
    body = JSON.parse((await request.text()).slice(0, 6000));
  } catch {}
  if (typeof body.identityToken !== "string" || typeof body.nonce !== "string" || body.nonce.length < 16 || body.nonce.length > 200) {
    return Response.json({ error: "apple" }, { status: 400 });
  }
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : null;
  try {
    const check = await checkAppleToken(body.identityToken, body.nonce);
    if (!check.ok) {
      console.warn("[auth] apple token refused:", check.why);
      return Response.json({ error: "apple", why: check.why }, { status: 400 });
    }
    const got = await accountForApple({ ...check.identity, name });
    if (!got.ok) return Response.json({ error: "apple", why: got.why }, { status: 400 });
    const token = await startSession(got.account.id, "apple");
    return Response.json(
      { account: { email: got.account.email, name: got.account.name }, isNew: got.isNew, privateEmail: check.identity.privateEmail },
      { headers: { "Set-Cookie": sessionCookie(token), "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.warn("[auth] apple failed:", err);
    return Response.json({ error: "off" }, { status: 503 });
  }
}
