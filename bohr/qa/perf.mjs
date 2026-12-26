import { chromium } from 'playwright';
import fs from 'node:fs';

const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const edgePath = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const mode = process.env.PERF_MODE || 'gpu'; // 'gpu' | 'swiftshader' | 'headed'
const outFile = process.env.PERF_OUT || 'bohr/qa/perf.json';
const args =
  mode === 'swiftshader'
    ? ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--enable-webgl']
    : ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-angle=d3d11', '--disable-frame-rate-limit'];
const browser = await chromium.launch({ executablePath: edgePath, headless: mode !== 'headed', args });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const result = { mode, time: new Date().toISOString(), userAgent: '', renderer: '', areas: {}, qualityLow: {} };

async function measure(area, secs = 5) {
  await page.waitForTimeout(secs * 1000);
  const samples = [];
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(300);
    const s = await page.evaluate(() => window.__beyondEuclid.state());
    samples.push(s.fps);
  }
  const st = await page.evaluate(() => ({ ...window.__beyondEuclid.state(), info: window.__beyondEuclid.rendererInfo() }));
  samples.sort((a, b) => a - b);
  return { fpsMedian: samples[Math.floor(samples.length / 2)], fpsSamples: samples, renderScale: st.renderScale, drawCalls: st.drawCalls, triangles: st.triangles };
}

await page.goto(base, { waitUntil: 'load' });
result.userAgent = await page.evaluate(() => navigator.userAgent);
result.renderer = await page.evaluate(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return 'no-webgl';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
});
await page.click('#btn-start');
await page.waitForFunction(() => window.__beyondEuclid?.state().area === 'nexus' && !window.__beyondEuclid.state().transitioning, null, { timeout: 60000 });
result.areas.nexus = await measure('nexus');
const areas = ['expanding', 'return', 'paradox', 'beyond', 'unbound', 'unknown'];
for (const a of areas) {
  await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), a);
  await page.waitForFunction((x) => { const s = window.__beyondEuclid.state(); return s.area === x && !s.transitioning; }, a, { timeout: 120000 });
  result.areas[a] = await measure(a);
}
// low quality pass (re-enter H3 and S3 to apply reduced detail)
await page.evaluate(() => window.__beyondEuclid.setQuality('low'));
for (const a of ['expanding', 'return']) {
  await page.evaluate((x) => window.__beyondEuclid.gotoArea('nexus'), a);
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'nexus' && !s.transitioning; }, null, { timeout: 60000 });
  await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), a);
  await page.waitForFunction((x) => { const s = window.__beyondEuclid.state(); return s.area === x && !s.transitioning; }, a, { timeout: 120000 });
  result.qualityLow[a] = await measure(a);
}
result.errors = errors;
fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
