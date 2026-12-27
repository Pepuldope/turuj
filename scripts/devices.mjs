// Screens the site is checked on (Peter, 26 Dec 2026: "3 of the most popular resolutions for each device type …
// iPads need both orientations"). Sizes are CSS pixels of the part of the screen the page really gets: the window
// minus the browser's own bars, which is what decides whether a button ends up below the fold.
//
// Sources (checked 26 Dec 2026):
// - Slovakia, StatCounter: computers 1920x1080 ~23 %, 1536x864 ~12 %, 1366x768 ~7 % (June 2026); phones 384x832 and
//   360x780 lead (Aug 2026). https://gs.statcounter.com/screen-resolution-stats/desktop/slovakia-(slovak-republic)
// - iPhone and iPad point sizes: Apple's Human Interface Guidelines, "Layout" → device sizes.
// - iPhone Duo (Apple's foldable, Sept 2026): sources disagree on the inside screen (890x626 or 951x669 points),
//   so both are here; outside screen 466x678. https://viewport.al/guides/iphone-duo-viewport-size
// - Window heights on computers measured, not guessed (visitor-walkthrough note, 24 Dec 2026): 1366x768 → ~643,
//   1536x864 → ~740, 1440x900 Mac → ~790, 1920x1080 → ~950.
//
// `insets` = the iPhone app (edge-to-edge web view): the page gets the whole screen and has to keep clear of the
// clock (top) and the home bar (bottom) itself, through env(safe-area-inset-*).

/** @typedef {{ group: string, name: string, width: number, height: number, mobile: boolean, insets?: { top: number, bottom: number, left?: number, right?: number }, core?: boolean, soft?: boolean }} Device */

/** @type {Device[]} */
export const DEVICES = [
  // Phones in a browser (Safari / Chrome with their bars shown, the smallest the page gets).
  { group: "phone", name: "iPhone SE (Safari)", width: 375, height: 553, mobile: true },
  { group: "phone", name: "Android 360x780 (Chrome)", width: 360, height: 668, mobile: true, core: true },
  { group: "phone", name: "Galaxy S 384x832 (Chrome)", width: 384, height: 720, mobile: true },
  { group: "phone", name: "iPhone 14 (Safari)", width: 390, height: 664, mobile: true },
  { group: "phone", name: "iPhone 16 (Safari)", width: 393, height: 659, mobile: true, core: true },
  { group: "phone", name: "Pixel 412x915 (Chrome)", width: 412, height: 795, mobile: true },
  { group: "phone", name: "iPhone Pro Max (Safari)", width: 430, height: 739, mobile: true },
  // soft: listed under "to look at", not counted as a failure. Sideways at 340 px the step header + the smallest map +
  // the bottom bar fill the screen; a smaller header there is Peter's call (asked 26 Dec 2026).
  { group: "phone", name: "Phone sideways (Safari)", width: 844, height: 340, mobile: true, soft: true },

  // The iPhone app: the whole screen, page draws under the clock and the home bar.
  { group: "iphone-app", name: "App on iPhone SE", width: 375, height: 667, mobile: true, insets: { top: 20, bottom: 0 } },
  { group: "iphone-app", name: "App on iPhone 16", width: 393, height: 852, mobile: true, insets: { top: 59, bottom: 34 }, core: true },
  { group: "iphone-app", name: "App on iPhone Pro Max", width: 440, height: 956, mobile: true, insets: { top: 62, bottom: 34 } },

  // Foldables: shut, open upright, open sideways.
  { group: "foldable", name: "iPhone Duo shut (Safari)", width: 466, height: 560, mobile: true },
  { group: "foldable", name: "App on iPhone Duo shut", width: 466, height: 678, mobile: true, insets: { top: 50, bottom: 30 } },
  { group: "foldable", name: "iPhone Duo open (Safari)", width: 626, height: 800, mobile: true, core: true },
  { group: "foldable", name: "iPhone Duo open sideways (Safari)", width: 890, height: 540, mobile: true },
  { group: "foldable", name: "iPhone Duo open, larger reading (Safari)", width: 951, height: 590, mobile: true },
  { group: "foldable", name: "Galaxy Z Fold shut (Chrome)", width: 344, height: 760, mobile: true },
  { group: "foldable", name: "Galaxy Z Fold open (Chrome)", width: 673, height: 730, mobile: true },
  { group: "foldable", name: "Galaxy Z Fold open sideways (Chrome)", width: 841, height: 560, mobile: true },

  // Tablets, both ways round.
  { group: "tablet", name: "iPad 11 upright", width: 820, height: 1106, mobile: true, core: true },
  { group: "tablet", name: "iPad 11 sideways", width: 1180, height: 746, mobile: true, core: true },
  { group: "tablet", name: "iPad mini upright", width: 744, height: 1059, mobile: true },
  { group: "tablet", name: "iPad mini sideways", width: 1133, height: 670, mobile: true },
  { group: "tablet", name: "iPad Pro 13 upright", width: 1032, height: 1302, mobile: true },
  { group: "tablet", name: "iPad Pro 13 sideways", width: 1376, height: 958, mobile: true },
  { group: "tablet", name: "Older iPad upright", width: 768, height: 950, mobile: true },
  { group: "tablet", name: "Older iPad sideways", width: 1024, height: 694, mobile: true },
  { group: "tablet", name: "Galaxy Tab upright", width: 800, height: 1180, mobile: true },
  { group: "tablet", name: "Galaxy Tab sideways", width: 1280, height: 700, mobile: true },

  // Laptops (window, not screen).
  { group: "laptop", name: "Laptop 1366x768", width: 1366, height: 643, mobile: false, core: true },
  { group: "laptop", name: "Laptop 1536x864 (125 %)", width: 1536, height: 740, mobile: false },
  { group: "laptop", name: "MacBook Air 1440x900", width: 1440, height: 790, mobile: false },
  { group: "laptop", name: "Small laptop 1280x720", width: 1280, height: 595, mobile: false },

  // Computers with a monitor.
  { group: "desktop", name: "Monitor 1920x1080", width: 1920, height: 950, mobile: false, core: true },
  { group: "desktop", name: "Monitor 2560x1440", width: 2560, height: 1310, mobile: false },
  { group: "desktop", name: "Monitor 1680x1050", width: 1680, height: 920, mobile: false },
  { group: "desktop", name: "Wide monitor 3440x1440", width: 3440, height: 1310, mobile: false },
];
