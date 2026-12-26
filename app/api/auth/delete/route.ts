import { refuseOnPreview } from "@/lib/previewGuard";
import { currentAccount, deleteAccount, hasAppleLogin, sessionCookie } from "@/lib/auth";
import { appleSecrets, revokeApple } from "@/lib/appleSignIn";
import { OTHER_SITE, fromOtherSite } from "@/lib/routeGuard";

// "Zmazať účet" in the account menu: removes the signed-in account at once (/sukromie, bod 7).
// An account that signs in with Apple also tells Apple (App Review 5.1.1(v)): the iPhone app asks Apple once more for a
// fresh code and sends it as `appleCode`. Without one (deleted on the web, or the person closed Apple's sheet) the
// account is still deleted and the answer says `apple: "manual"`: the page then says where to remove Túruj from the
// Apple ID by hand (TN3194).

export async function POST(request: Request): Promise<Response> {
  const preview = refuseOnPreview(request);
  if (preview) return preview;
  if (fromOtherSite(request)) return OTHER_SITE();
  const headers = { "Set-Cookie": sessionCookie("", 0), "Cache-Control": "no-store" };
  let body: { appleCode?: unknown; askApple?: unknown } = {};
  try {
    body = JSON.parse((await request.text()).slice(0, 2000) || "{}");
  } catch {}
  try {
    const account = await currentAccount(request);
    if (!account) return Response.json({ ok: false, error: "signedout" }, { status: 401, headers });
    const apple = await hasAppleLogin(account.id);
    // The app asks first whether Apple's sheet is needed, so people without Apple never see it.
    if (apple && body.askApple === true && typeof body.appleCode !== "string") return Response.json({ ok: false, error: "apple-code" }, { headers: { "Cache-Control": "no-store" } });
    const revoked = apple && typeof body.appleCode === "string" ? await revokeApple(body.appleCode.slice(0, 500), appleSecrets()) : false;
    await deleteAccount(account);
    return Response.json({ ok: true, ...(apple ? { apple: revoked ? "revoked" : "manual" } : {}) }, { headers });
  } catch (err) {
    console.warn("[auth] delete failed:", err);
    return Response.json({ ok: false, error: "off" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
