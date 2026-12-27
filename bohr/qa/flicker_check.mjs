import { chromium } from 'playwright';
import crypto from 'node:crypto';
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-gl=angle', '--use-angle=d3d11'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await page.goto('http://127.0.0.1:4173/?area=paradox', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
  console.log('loaded');
  await page.click('#btn-start');
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'paradox' && !s.transitioning; }, null, { timeout: 60000 });
  console.log('entered');
  await page.addStyleTag({ content: '#ui{display:none!important}' });
  // stand facing the north door with a neighboring copy directly through the opening
  await page.evaluate(() => { window.__beyondEuclid.teleport(6, 6.8); window.__beyondEuclid.setLook(Math.PI, 0); });
  await page.waitForTimeout(1200);
  const hashes = [];
  for (let i = 0; i < 8; i++) {
    const buf = await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } });
    hashes.push(crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12));
    await page.waitForTimeout(120);
  }
  console.log('hashes', JSON.stringify(hashes), 'unique', new Set(hashes).size);
  console.log('pose', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.pose())));
} finally { await browser.close(); }
