import { chromium } from 'playwright';
const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const edgePath = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: edgePath, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-gl=angle', '--use-angle=d3d11'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await page.goto(base + '?area=nexus', { waitUntil: 'load' });
await page.waitForFunction(() => window.__beyondEuclid, null, { timeout: 30000 });
await page.click('#btn-start');
await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'nexus' && !s.transitioning; }, null, { timeout: 60000 });
const times = {};
for (const a of ['expanding', 'return', 'paradox', 'beyond', 'unbound', 'unknown', 'nexus']) {
  // measure from call to end of loading overlay (transitioning false) in two passes: cold (from another area) and warm
  const prev = a === 'nexus' ? 'unknown' : 'nexus';
  await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), prev);
  await page.waitForFunction((x) => { const s = window.__beyondEuclid.state(); return s.area === x && !s.transitioning; }, prev, { timeout: 60000 });
  await page.waitForTimeout(300);
  const t0 = Date.now();
  await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), a);
  await page.waitForFunction((x) => { const s = window.__beyondEuclid.state(); return s.area === x && !s.transitioning; }, a, { timeout: 90000 });
  times[a] = Date.now() - t0;
  await page.waitForTimeout(200);
}
console.log(JSON.stringify(times, null, 2));
await browser.close();
