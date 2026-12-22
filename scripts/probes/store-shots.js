const { chromium } = require('playwright');
const BASE = process.env.BASE || 'https://turuj.sk', OUT = process.env.OUT || 'probe-out/store';
const fs = require('fs'); fs.mkdirSync(OUT, { recursive: true });
const START = JSON.parse(process.env.START || '{"lat":48.5745,"lon":19.1234,"label":"Zvolen"}');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const c = await b.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'sk-SK', timezoneId: 'Europe/Bratislava',
    geolocation: { latitude: 48.406209, longitude: 18.865015 }, permissions: ['geolocation'],
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1' });
  await c.route(/umami/, r => r.abort());
  await c.addInitScript((start) => {
    window.TurujApp = { platform: 'ios', version: '1.0', features: ['reminders'], call: async (m) => m === 'info' ? { notifications: 'granted' } : m === 'reminders.set' ? { permission: 'granted', planned: 2 } : m === 'reminders.planned' ? [] : {} };
    if (start && !localStorage.getItem('turuj-start')) localStorage.setItem('turuj-start', JSON.stringify(start));
  }, START);
  const p = await c.newPage();
  const cdp = await c.newCDPSession(p);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34, left: 0, right: 0 } });
  const go = async (u, ms = 6000) => { await p.goto('about:blank'); await p.goto(BASE + u, { waitUntil: 'load', timeout: 90000 }); await p.waitForTimeout(ms); };
  const shot = async (n) => { await p.screenshot({ path: `${OUT}/${n}.png` }); console.log('shot', n, p.url()); };
  const step = async (n, f) => { try { await f(); } catch (e) { console.log('FAIL', n, e.message.slice(0, 200)); await p.screenshot({ path: `${OUT}/${n}-fail.png` }).catch(() => {}); } };
  const T = process.env.TRIP || 'sitno';
  await step('home', async () => { await go('/'); await shot('1-home'); await p.mouse.wheel(0, 620); await p.waitForTimeout(1500); await shot('1-home-list'); });
  await step('info', async () => { await go('/trasa/' + T); await shot('2-info'); });
  await step('route', async () => { await go(`/trasa/${T}#krok-1`); await shot('3-trasa'); });
  await step('stops', async () => { await go(`/trasa/${T}#krok-3`); const add = p.getByRole('button', { name: /Prestávka na obed/ }); if (await add.count()) await add.first().click(); await p.waitForTimeout(1200); await shot('4-zastavky'); });
  await step('when', async () => { await go(`/trasa/${T}#krok-4`); await shot('5-kedy'); });
  await step('day', async () => { await go(`/trasa/${T}#vas-den`); await shot('6-den'); await p.getByRole('button', { name: 'Uložiť', exact: false }).last().click(); await p.waitForTimeout(2500); await shot('7-ulozene'); });
  await step('saved', async () => { await go('/ulozene'); await shot('8-moje'); });
  await step('trail', async () => { await go('/ulozene?na-trase=' + T, 8000); await shot('9-trasa'); });
  await b.close();
})();
