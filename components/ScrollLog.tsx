"use client";

import { useEffect, useState } from "react";

/**
 * Debug only, preview builds: open any page with ?scrolllog=1 and a small box at the bottom lists what moved
 * the page (big scroll jumps, scroll and focus calls with where they came from, scroll locks, page height
 * changes). Hunting the home map "jumps to the top" bug on Peter's iPhone (22 Dec 2026), which a desktop
 * browser does not show. ?scrolllog=0 turns it off. Nothing is sent anywhere.
 */
const KEY = "turuj-scrolllog";

export function ScrollLog() {
  const [lines, setLines] = useState<string[] | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(location.search).get("scrolllog");
    if (q === "1") sessionStorage.setItem(KEY, "1");
    if (q === "0") sessionStorage.removeItem(KEY);
    if (sessionStorage.getItem(KEY) !== "1") return;

    const t0 = performance.now();
    const log: string[] = [];
    const add = (s: string) => {
      log.push(`${((performance.now() - t0) / 1000).toFixed(1)}s ${s}`);
      if (log.length > 40) log.shift();
      setLines([...log]);
    };
    const where = () =>
      (new Error().stack ?? "")
        .split("\n")
        .slice(3, 6)
        .map((l) => l.replace(/^\s*at\s*/, "").replace(/https?:\/\/[^/]+/, "").slice(0, 70))
        .join(" < ");

    const restore: (() => void)[] = [];
    const wrap = <T extends object>(obj: T, name: keyof T, label: string) => {
      const orig = obj[name] as unknown as (...a: unknown[]) => unknown;
      if (typeof orig !== "function") return;
      (obj as Record<keyof T, unknown>)[name] = function (this: unknown, ...a: unknown[]) {
        const el = this instanceof Element ? `${this.tagName.toLowerCase()}.${String(this.className).split(" ")[0]}` : "";
        add(`${label} ${el} ${JSON.stringify(a).slice(0, 60)} @ ${where()}`);
        return orig.apply(this, a);
      };
      restore.push(() => ((obj as Record<keyof T, unknown>)[name] = orig));
    };
    wrap(window, "scrollTo", "window.scrollTo");
    wrap(window, "scroll", "window.scroll");
    wrap(window, "scrollBy", "window.scrollBy");
    wrap(Element.prototype, "scrollIntoView", "scrollIntoView");
    wrap(Element.prototype, "scrollTo", "el.scrollTo");
    wrap(Element.prototype, "scrollBy", "el.scrollBy");
    wrap(HTMLElement.prototype, "focus", "focus");

    let lastY = scrollY;
    let lastH = document.documentElement.scrollHeight;
    let lastLock = "";
    let raf = 0;
    const tick = () => {
      const y = scrollY;
      const h = document.documentElement.scrollHeight;
      if (Math.abs(y - lastY) > 250) add(`JUMP ${Math.round(lastY)} -> ${Math.round(y)}`);
      if (Math.abs(h - lastH) > 200) add(`page height ${lastH} -> ${h} (at ${Math.round(y)})`);
      const lock = `${document.documentElement.style.overflow}|${document.body.style.overflow}|${getComputedStyle(document.documentElement).overflowY}`;
      if (lock !== lastLock) add(`overflow html/body/css ${lock}`);
      lastY = y;
      lastH = h;
      lastLock = lock;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const attrs = new MutationObserver((m) => m.forEach((r) => add(`html[${r.attributeName}] = ${document.documentElement.getAttribute(r.attributeName ?? "") ?? "(gone)"}`)));
    attrs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-map-open", "data-plan-page", "data-dock", "class"] });
    const onHide = () => add(`page ${document.visibilityState}`);
    document.addEventListener("visibilitychange", onHide);
    const onBlur = () => add(`focus now on ${document.activeElement?.tagName.toLowerCase()}`);
    window.addEventListener("focusin", onBlur);
    const onLoad = () => add("page load event");
    if (document.readyState === "complete") add("page already loaded");
    else window.addEventListener("load", onLoad, { once: true });
    add(`on ${location.pathname}, y ${Math.round(scrollY)}, restore ${history.scrollRestoration}`);
    return () => {
      cancelAnimationFrame(raf);
      attrs.disconnect();
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("focusin", onBlur);
      restore.forEach((r) => r());
    };
  }, []);

  if (!lines) return null;
  return (
    <div
      style={{ position: "fixed", left: 4, right: 4, bottom: 4, zIndex: 2147483647, maxHeight: "38vh", overflow: "auto", background: "rgba(0,0,0,.82)", color: "#fff", font: "10px/1.3 ui-monospace, monospace", padding: 6, borderRadius: 6, pointerEvents: "auto", whiteSpace: "pre-wrap", wordBreak: "break-all" }}
    >
      {lines.slice().reverse().join("\n")}
    </div>
  );
}
