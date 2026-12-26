import { chromium } from 'playwright';
import fs from 'node:fs';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const outDir = 'bohr/qa';
fs.mkdirSync(outDir, { recursive: true });

const edgePath = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({
  executablePath: edgePath,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(base, { waitUntil: 'load' });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${outDir}/entry.png` });
await page.click('#btn-start');
await page.waitForFunction(() => window.__beyondEuclid?.state().area === 'nexus' && !window.__beyondEuclid.state().transitioning, null, { timeout: 40000 });
await page.waitForTimeout(1500);
console.log('nexus', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state())));
await page.screenshot({ path: `${outDir}/nexus.png` });

const areas = (process.env.AREAS || 'expanding,return,paradox,beyond,unbound,unknown').split(',');
for (const area of areas) {
  await page.evaluate((a) => window.__beyondEuclid.gotoArea(a), area);
  await page.waitForFunction(
    (a) => {
      const s = window.__beyondEuclid.state();
      return s.area === a && !s.transitioning;
    },
    area,
    { timeout: 90000 },
  );
  await page.waitForTimeout(1800);
  const st = await page.evaluate(() => window.__beyondEuclid.state());
  const pose = await page.evaluate(() => window.__beyondEuclid.pose());
  console.log(area, JSON.stringify(st), JSON.stringify(pose));
  await page.screenshot({ path: `${outDir}/${area}.png` });
}
console.log('--- console logs ---');
console.log(logs.slice(0, 60).join('\n') || '(none)');
await browser.close();
