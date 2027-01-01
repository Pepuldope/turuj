// The home page is built once per deploy for a first-time visitor ("Odkiaľ vyrážate?", "Použiť moju polohu", the
// month it was built in). On a phone that has been here before, the page then swaps in what the phone keeps: Moje
// výlety, "Vyrážate z ...", this month's trips. On a slow phone that swap came a second or more after the page showed,
// and everything below the header jumped by up to 280 px. A tap made just before it landed on whatever slid under the
// finger (a saved trip, the location button): Peter's "ghost input" and "weird page" when opening the iPhone app
// (31 Dec 2026). So on such a phone the part of the home that changes stays invisible (and can't be tapped) until it
// has settled, and then shows in its final place. A first-time visitor sees the built page at once, as before.

/** On <html> while the home's lower part waits (app/globals.css hides [data-home-settle] then). */
export const HOME_WAIT_CLASS = "home-wait";

/** Longest wait, ms from the page starting to draw: after this the home shows whatever it has (a very slow phone, a script error). */
export const HOME_WAIT_MAX_MS = 4500;

/**
 * Runs in the home page's markup, before the part it hides is drawn. Waits only in the iPhone app (window.TurujApp,
 * put on the page at document start) or when the phone keeps something of ours (a "turuj-..." key in localStorage).
 */
export const HOME_WAIT_SCRIPT = `(function(){try{
var w=window,d=document.documentElement,s=w.localStorage,mine=!!w.TurujApp;
for(var i=0;!mine&&s&&i<s.length;i++){if((s.key(i)||"").indexOf("turuj-")===0)mine=true;}
if(!mine)return;
d.classList.add("${HOME_WAIT_CLASS}");
w.setTimeout(function(){d.classList.remove("${HOME_WAIT_CLASS}");},${HOME_WAIT_MAX_MS});
}catch(e){}})();`;

/**
 * Shows the home's lower part once React has drawn its settled state: two frames, so the new layout is on screen
 * before anything becomes tappable. Returns a cancel for an effect's cleanup.
 */
export function showSettledHome(root: { classList: { remove(c: string): void } } = document.documentElement): () => void {
  let second = 0;
  const first = requestAnimationFrame(() => {
    second = requestAnimationFrame(() => root.classList.remove(HOME_WAIT_CLASS));
  });
  return () => {
    cancelAnimationFrame(first);
    cancelAnimationFrame(second);
  };
}
