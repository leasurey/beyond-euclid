import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
mkdirSync('bohr/qa/reborn', { recursive: true });
const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-gl=angle', '--use-angle=d3d11', '--disable-frame-rate-limit'],
});
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
  await page.click('#btn-start');
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'nexus' && !s.transitioning; }, null, { timeout: 60000 });
  await page.waitForTimeout(600);

  // 01 THE EXPANDING: live geodesic guide during observation while moving
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('expanding'));
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'expanding' && !s.transitioning; }, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => window.__beyondEuclid.state().observing === true, null, { timeout: 15000 });
  const g0 = (await page.evaluate(() => window.__beyondEuclid.pose())).geoUpdates;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(900);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(400);
  const p1 = await page.evaluate(() => window.__beyondEuclid.pose());
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(900);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(400);
  const p2 = await page.evaluate(() => window.__beyondEuclid.pose());
  console.log('expanding geodesic updates', { before: g0, afterMove1: p1.geoUpdates, afterMove2: p2.geoUpdates, recenters: p2.recenters, target: p2.target });
  const obsText = await page.locator('#obs-panel').innerText();
  console.log('expanding observation rows', { beam: obsText.includes('测地线束'), rod: obsText.includes('参照尺'), beamHasSep3: /r = 3：2\.64\d/.test(obsText.replace(/\s+/g, ' ')) });
  await page.screenshot({ path: 'bohr/qa/reborn/expanding-obs.png' });

  // 03 THE PARADOX: doorways render with the new frame ownership / deduped copies
  await page.keyboard.press('Tab');
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('paradox'));
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'paradox' && !s.transitioning; }, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'bohr/qa/reborn/paradox.png' });
  console.log('paradox pose', await page.evaluate(() => { const p = window.__beyondEuclid.pose(); return { clipped: p.clipped, clipsValid: p.clipsValid, nearDoor: p.nearDoor }; }));
  // look west through A's west doorway (pAC → C) towards C's north doorway (镜门 → D)
  await page.evaluate(() => { window.__beyondEuclid.teleport(3.4, 6); window.__beyondEuclid.setLook(Math.PI / 2, 0); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'bohr/qa/reborn/paradox-west.png' });
  console.log('paradox info', await page.evaluate(() => window.__beyondEuclid.rendererInfo()));

  // 05 THE UNBOUND: twisted corridor
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('unbound'));
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'unbound' && !s.transitioning; }, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'bohr/qa/reborn/unbound.png' });
  console.log('errors', JSON.stringify(errors));
} finally {
  await browser.close();
}
