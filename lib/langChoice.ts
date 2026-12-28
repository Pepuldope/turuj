import type { Lang } from "@/lib/lang";

// The language a person picked, kept on the phone (Peter 27 Dec 2026: "the english preference does not save after
// turning the app off"). Pages take their language from the address (/en/...), but the iPhone app and the home
// screen icon always open the Slovak home page (ios/Turuj/TurujApp.swift Site.home, public/manifest.json
// start_url), and reminders and the widget open Slovak addresses. So a tap on "English" / "Slovensky" is kept here,
// and LANG_SCRIPT, the first thing in every page's <head>, moves an installed app that opened a Slovak page to the
// same page in English before anything is drawn. Browser tabs keep the address they were given: a Slovak link
// someone shared stays Slovak there.

export const LANG_KEY = "turuj-lang";

/** Keeps the picked language for the next time the app opens. */
export function rememberLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Storage blocked (private mode): the switch still works for this visit.
  }
}

/** The language kept on this phone, or null when none was ever picked. */
export function rememberedLang(): Lang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === "en" || v === "sk" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Runs in <head> before the page draws. Only in the iPhone app (window.TurujApp, put on the page at document
 * start) or opened from the home screen icon; only when English was picked; only on a Slovak page of ours (not
 * /api, /data or files). location.replace, so Back doesn't lead to the Slovak copy.
 */
export const LANG_SCRIPT = `(function(){try{
var w=window,n=w.navigator;
var app=!!w.TurujApp||n.standalone===true||(w.matchMedia&&w.matchMedia("(display-mode: standalone)").matches);
if(!app||w.localStorage.getItem("${LANG_KEY}")!=="en")return;
var p=w.location.pathname;
if(p==="/en"||p.indexOf("/en/")===0||p.indexOf("/api/")===0||p.indexOf("/data/")===0||p.indexOf("/_next/")===0||/\\.[a-z0-9]+$/i.test(p))return;
w.location.replace((p==="/"?"/en":"/en"+p)+w.location.search+w.location.hash);
}catch(e){}})();`;
