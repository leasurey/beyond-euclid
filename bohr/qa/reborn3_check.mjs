import { chromium } from 'playwright';
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: edge, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--use-gl=angle', '--use-angle=d3d11'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30000 });
  await page.click('#btn-mission');
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'nexus' && !s.transitioning; }, null, { timeout: 60000 });
  await page.evaluate(() => window.__beyondEuclid.debugGrant(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report']));
  await page.waitForTimeout(600);
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('expanding'));
  await page.waitForFunction(() => { const s = window.__beyondEuclid.state(); return s.area === 'expanding' && !s.transitioning; }, null, { timeout: 90000 });
  await page.waitForTimeout(1800);
  await page.keyboard.press('e'); // beam
  await page.waitForTimeout(600);
  console.log('task1', (await page.evaluate(() => window.__beyondEuclid.state())).task);
  await page.evaluate(() => window.__beyondEuclid.setLook(-0.44, 0));
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'bohr/qa/reborn/window-front.png' });
  console.log('prompt1', JSON.stringify(await page.locator('#prompt-text').innerText().catch(() => '(none)')));
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(800);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(300);
  console.log('prompt2', JSON.stringify(await page.locator('#prompt-text').innerText().catch(() => '(none)')));
  await page.screenshot({ path: 'bohr/qa/reborn/window-near.png' });
  await page.keyboard.press('e');
  await page.waitForTimeout(700);
  console.log('task2', (await page.evaluate(() => window.__beyondEuclid.state())).task);
  const p = await page.evaluate(() => window.__beyondEuclid.pose());
  console.log('pose', JSON.stringify(p));
  console.log('toasts', JSON.stringify(await page.locator('#toasts').innerText().catch(() => '')));
  console.log('errors', JSON.stringify(errors.slice(0, 5)));
} finally { await browser.close(); }
