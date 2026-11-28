// Puts the site icon in place before `next build` (npm runs it as "prebuild").
// Since 28 Nov 2026 it is one year-round icon, public/icons/season/rok/ (made by
// scripts/build_icons.py): iPhones never refresh a home-screen icon, so a seasonal
// one stayed autumn all winter (Peter). The seasonal drawings stay for the socials.
import { copyFileSync } from "node:fs";

const season = "rok";
const from = `public/icons/season/${season}`;

const copies = {
  "icon.svg": ["app/icon.svg", "public/icons/icon.svg"],
  "apple-icon.png": ["app/apple-icon.png"],
  "icon-192.png": ["public/icons/icon-192.png"],
  "icon-512.png": ["public/icons/icon-512.png"],
};
for (const [file, targets] of Object.entries(copies)) for (const to of targets) copyFileSync(`${from}/${file}`, to);
console.log(`Site icon: ${season}`);
