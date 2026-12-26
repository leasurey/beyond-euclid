import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.env.LIVE_URL || 'https://leasurey.github.io/beyond-euclid/';
const outDir = 'bohr/qa/live';
fs.mkdirSync(outDir, { recursive: true });
const edgePath = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({
  executablePath: edgePath,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-gl=angle', '--use-angle=d3d11', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errors = [];
const failed = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => failed.push(`${r.url()} :: ${r.failure()?.errorText}`));
page.on('response', (r) => {
  if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
});

const waitArea = (a) =>
  page.waitForFunction(
    (x) => {
      const s = window.__beyondEuclid?.state();
      return !!s && s.area === x && !s.transitioning;
    },
    a,
    { timeout: 120000 },
  );
const report = { url, time: new Date().toISOString(), steps: [] };

const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 });
report.httpStatus = resp.status();
await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
report.title = await page.title();
await page.click('#btn-start');
await waitArea('nexus');
await page.waitForTimeout(1200);
report.steps.push({ step: 'nexus', state: await page.evaluate(() => window.__beyondEuclid.state()) });
await page.screenshot({ path: `${outDir}/live_nexus.png` });

for (const a of ['expanding', 'return', 'paradox', 'beyond', 'unbound', 'unknown']) {
  await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), a);
  await waitArea(a);
  await page.waitForTimeout(900);
  const s = await page.evaluate(() => window.__beyondEuclid.state());
  const pose = await page.evaluate(() => window.__beyondEuclid.pose());
  report.steps.push({ step: a, area: s.area, drawCalls: s.drawCalls, triangles: s.triangles, fps: Math.round(s.fps), pose });
  await page.screenshot({ path: `${outDir}/live_${a}.png` });
}
// live observation panel on the returned page
await page.evaluate(() => window.__beyondEuclid.gotoArea('return'));
await waitArea('return');
await page.evaluate(() => window.__beyondEuclid.press('Tab'));
await page.waitForFunction(() => window.__beyondEuclid.state().observing === true, null, { timeout: 15000 });
await page.waitForTimeout(600);
const obs = (await page.locator('#obs-panel').innerText()).replace(/\u00a0/g, ' ');
report.obsHas = {
  curvature: /K = \+1 \/ R² = \+1/.test(obs),
  norm: /\|x\| = 1\.000000（应为 1）/.test(obs),
  triangle: /内角和 270\.00°/.test(obs),
  cell600: /120 顶点 · 720 棱/.test(obs),
};
await page.screenshot({ path: `${outDir}/live_return_observation.png` });
report.errors = errors;
report.failedRequests = failed;
fs.writeFileSync('bohr/qa/live-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ httpStatus: report.httpStatus, title: report.title, steps: report.steps.map((s) => `${s.step}:${s.area ?? ''}:${s.triangles ?? ''}:${s.fps ?? ''}`), obsHas: report.obsHas, errors: report.errors, failedRequests: report.failedRequests }, null, 2));
await browser.close();
