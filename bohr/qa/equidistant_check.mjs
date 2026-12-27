import { chromium } from 'playwright';
import fs from 'node:fs';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const out = 'bohr/qa/equidistant';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-gl=angle', '--use-angle=d3d11'],
});
const errors = [];
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
  await page.click('#btn-mission');
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'nexus' && !s.transitioning; }, null, { timeout: 60000 });
  await page.evaluate(() => window.__beyondEuclid.debugGrant(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report', 'beam', 'window']));
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('expanding'));
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'expanding' && !s.transitioning; }, null, { timeout: 90000 });
  await page.waitForTimeout(1000);
  console.log('task', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().task)));
  console.log('start obs equidistant', (await page.evaluate(() => window.__beyondEuclid.observation())).fields.find((f) => f.label.includes('等距'))?.value);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/0-start-obs.png` });
  await page.keyboard.press('Tab');

  // Compute the true H^3 midpoint of obelisk 1 (1.95 along f) and obelisk 2 (2.95 along 0.36 f + 0.93 r).
  const cosh = Math.cosh, sinh = Math.sinh;
  const a = [cosh(1.95), sinh(1.95), 0, 0];
  const d2len = Math.hypot(0.36, 0.93);
  const b = [cosh(2.95), (sinh(2.95) * 0.36) / d2len, 0, (sinh(2.95) * 0.93) / d2len];
  const m = [a[0] + b[0], a[1] + b[1], 0, a[3] + b[3]];
  const norm = Math.sqrt(m[0] ** 2 - m[1] ** 2 - m[3] ** 2);
  const mid = m.map((v) => v / norm);
  const dist = Math.acosh(mid[0]);
  const yaw = Math.atan2(mid[3], mid[1]);
  console.log('computed midpoint', { mid, dist, yaw });
  // In HyperbolicWorld, debugSetLook(yaw) sets f -> cos yaw f + sin yaw r.
  await page.evaluate(([yaw]) => window.__beyondEuclid.setLook(yaw, 0), [yaw]);
  await page.waitForTimeout(300);
  await page.evaluate(([d]) => window.__beyondEuclid.teleport(d, 0), [dist]);
  await page.waitForTimeout(700);
  console.log('pose at midpoint', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.pose())));
  console.log('prompt at midpoint', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().prompt)));
  console.log('obs at midpoint', (await page.evaluate(() => window.__beyondEuclid.observation())).fields.find((f) => f.label.includes('等距'))?.value);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/1-midpoint-obs.png` });
  await page.keyboard.press('Tab');
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(900);
  console.log('after submit: task', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().task)));
  console.log('toasts', JSON.stringify(await page.locator('#toasts').innerText().catch(() => '')));
  await page.screenshot({ path: `${out}/2-after-submit.png` });

  // Off-midpoint feedback check
  await page.evaluate(([d]) => window.__beyondEuclid.teleport(-d * 0.3, 0), [dist]);
  await page.waitForTimeout(400);
  console.log('off-mid prompt', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().prompt)));
  console.log('errors', JSON.stringify(errors.slice(0, 10)));
} finally {
  await browser.close();
}
