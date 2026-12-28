import { LANG_KEY } from "@/lib/langChoice";

// "Vymazať všetko z tohto telefónu" on /nastavenia (Peter's pick C, 27 Dec 2026): everything Túruj keeps in this
// browser or app (the keys /sukromie lists), except the language the person is reading in. The sign-in cookie is
// the server's and stays; trips saved in an account come back from it.

const OURS = (k: string) => k.startsWith("turuj-") || k === "umami.disabled";

/** Removes our keys from localStorage and sessionStorage; returns how many went. */
export function clearThisDevice(): number {
  let gone = 0;
  for (const store of [safe(() => localStorage), safe(() => sessionStorage)]) {
    if (!store) continue;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && OURS(k) && k !== LANG_KEY) keys.push(k);
    }
    for (const k of keys) {
      store.removeItem(k);
      gone++;
    }
  }
  return gone;
}

function safe(get: () => Storage): Storage | null {
  try {
    return get();
  } catch {
    return null;
  }
}
