// Puts the site icons in place before `next build` (npm runs it as "prebuild").
// Two kinds since 28 Nov 2026 (Peter):
// - the browser-tab icon (app/icon.svg) follows the season like the headers do;
//   seasons match seasonOf() in lib/season.ts, and the site rebuilds at least weekly;
// - the installed-app icon (apple-icon, manifest icons) is one year-round drawing,
//   public/icons/season/rok/, because iPhones never refresh a home-screen icon.
// The drawings are made by scripts/build_icons.py.
import { copyFileSync } from "node:fs";

const m = new Date().getMonth() + 1;
const season = m === 12 || m <= 2 ? "zima" : m <= 5 ? "jar" : m <= 8 ? "leto" : "jesen";

const copies = {
  [season]: { "icon.svg": ["app/icon.svg"] },
  rok: {
    "icon.svg": ["public/icons/icon.svg"],
    "apple-icon.png": ["app/apple-icon.png"],
    "icon-192.png": ["public/icons/icon-192.png"],
    "icon-512.png": ["public/icons/icon-512.png"],
  },
};
for (const [from, files] of Object.entries(copies))
  for (const [file, targets] of Object.entries(files)) for (const to of targets) copyFileSync(`public/icons/season/${from}/${file}`, to);
console.log(`Tab icon: ${season}; app icon: rok`);
