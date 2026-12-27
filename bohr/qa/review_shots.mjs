import { chromium } from 'playwright';
import fs from 'node:fs';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const out = 'bohr/qa/review';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-gl=angle', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
const waitArea = async (page, area) => page.waitForFunction((a) => { const s = window.__beyondEuclid.state(); return s.area === a && !s.transitioning; }, area, { timeout: 90000 });
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/00-entry.png` });
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/01-nexus-chapter.png` });
  await page.waitForTimeout(3400);
  await page.screenshot({ path: `${out}/02-nexus.png` });
  await page.evaluate(() => window.__beyondEuclid.debugGrant(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report']));
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('expanding'));
  await waitArea(page, 'expanding');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/03-expanding-start.png` });
  console.log('expanding task', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().task)));
  console.log('resonance visible', await page.locator('#resonance').evaluate((el) => el.classList.contains('visible') && el.innerText));
  // true midpoint
  const cosh = Math.cosh, sinh = Math.sinh;
  const a = [cosh(1.95), sinh(1.95), 0, 0];
  const d2len = Math.hypot(0.36, 0.93);
  const b = [cosh(2.95), (sinh(2.95) * 0.36) / d2len, 0, (sinh(2.95) * 0.93) / d2len];
  const m = [a[0] + b[0], a[1] + b[1], 0, a[3] + b[3]];
  const norm = Math.sqrt(m[0] ** 2 - m[1] ** 2 - m[3] ** 2);
  const mid = m.map((v) => v / norm);
  const dist = Math.acosh(mid[0]);
  const yaw = Math.atan2(mid[3], mid[1]);
  await page.evaluate(([y]) => window.__beyondEuclid.setLook(y, 0), [yaw]);
  await page.evaluate(([d]) => window.__beyondEuclid.teleport(d, 0), [dist]);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/04-expanding-midpoint.png` });
  console.log('mid prompt', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().prompt)));
  console.log('mid resonance', await page.locator('#resonance').innerText());
  await page.keyboard.press('Tab');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/05-expanding-obs.png` });
  await page.keyboard.press('Tab');

  for (const area of ['return', 'paradox', 'beyond', 'unbound']) {
    await page.evaluate((ar) => window.__beyondEuclid.gotoArea(ar), area);
    await waitArea(page, area);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/10-${area}-chapter.png` });
    await page.waitForTimeout(3200);
    await page.screenshot({ path: `${out}/11-${area}.png` });
    console.log(area, 'pose', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.pose())));
    if (area === 'beyond') {
      console.log('beyond panel open at spawn', await page.locator('#area-panel').evaluate((el) => el.classList.contains('open')));
      await page.evaluate(() => window.__beyondEuclid.teleport(3.7, 1.6));
      await page.waitForTimeout(700);
      console.log('beyond panel open at exhibit', await page.locator('#area-panel').evaluate((el) => el.classList.contains('open')));
      await page.screenshot({ path: `${out}/12-beyond-panel.png` });
    }
  }
  // mobile entry + chapter + nexus
  const mobile = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage();
  await mobile.goto('http://127.0.0.1:4173/?touch=1', { waitUntil: 'load' });
  await mobile.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
  await mobile.waitForTimeout(600);
  await mobile.screenshot({ path: `${out}/20-mobile-entry.png` });
  await mobile.click('#btn-mission');
  await mobile.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'nexus' && !s.transitioning; }, null, { timeout: 60000 });
  await mobile.waitForTimeout(800);
  await mobile.screenshot({ path: `${out}/21-mobile-nexus.png` });
  console.log('errors', JSON.stringify(errors.slice(0, 10)));
} finally {
  await browser.close();
}
