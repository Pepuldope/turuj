/**
 * The site-wide headers public/_headers gives static files, also on answers the Worker builds itself
 * (trip JSON, the fast pages, /api/auth/me, the offline page): outside review A56, 6 Dec 2026. A header
 * an answer already has is kept.
 */
export const BASE_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export function withBaseHeaders(res: Response): Response {
  const missing = Object.keys(BASE_HEADERS).filter((k) => !res.headers.has(k));
  if (missing.length === 0 || res.status === 101) return res;
  const out = new Response(res.body, res);
  for (const k of missing) out.headers.set(k, BASE_HEADERS[k]);
  return out;
}
