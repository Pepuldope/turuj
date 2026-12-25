"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";

/** On /statistiky, for an account that sees the numbers: lets another team member's account see them too. */
export function StatsGrant() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "ok" | "unknown" | "failed">("idle");
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("busy");
    try {
      const r = await fetch("/api/auth/stats-access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      setState(r.ok ? "ok" : r.status === 404 ? "unknown" : "failed");
      if (r.ok) setEmail("");
    } catch {
      setState("failed");
    }
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-2 text-sm">
      <h3 className="font-semibold">{t("Prístup k číslam")}</h3>
      <p className="text-xs opacity-70">{t("Čísla vidia len účty, ktorým to dovolil niekto z tímu. Ten človek sa musí na Túruji raz prihlásiť.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("email účtu")}
          aria-label={t("email účtu")}
          className="min-h-10 rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-4"
        />
        <button type="submit" disabled={state === "busy"} className="min-h-10 rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-4 font-semibold hover:border-[var(--accent)] disabled:opacity-60">
          {t("Dať prístup")}
        </button>
      </div>
      {state === "ok" && <p role="status">{t("Hotovo: tento účet už čísla vidí.")}</p>}
      {state === "unknown" && <p role="status">{t("Taký účet nemáme. Nech sa ten človek najprv raz prihlási.")}</p>}
      {state === "failed" && <p role="status">{t("Nepodarilo sa uložiť. Skúste to znova.")}</p>}
    </form>
  );
}
