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
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  await page.waitForTimeout(1700);
  await page.evaluate(() => window.__beyondEuclid.debugGrant([
    'foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report',
    'equidistant', 'sphere-route', 'sphere-loop', 'sphere-choice',
  ]));
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('nexus'));
  // nexus already current; reset via console impossible — go to expanding and back
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('expanding'));
  await waitArea(page, 'expanding');
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('nexus'));
  await waitArea(page, 'nexus');
  await page.waitForTimeout(3600);
  console.log('nexus state', JSON.stringify(await page.evaluate(() => ({ echoes: window.__beyondEuclid.state().echoes, prompt: window.__beyondEuclid.state().prompt }))));
  await page.screenshot({ path: `${out}/30-nexus-echoes-2.png` });

  // 01 beacon viewed from 1.0 m behind the midpoint (state-balanced placement from echo.desktop.spec.ts)
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('expanding'));
  await waitArea(page, 'expanding');
  await page.evaluate(() => {
    window.__beyondEuclid.setLook(1.6964389046818849, 0);
    window.__beyondEuclid.teleport(0.8290191756829643, 0);
    window.__beyondEuclid.setLook(-1.7407589167770627, 0);
  });
  await page.waitForTimeout(700);
  console.log('beacon prompt', JSON.stringify(await page.evaluate(() => window.__beyondEuclid.state().prompt)));
  await page.screenshot({ path: `${out}/31-expanding-beacon.png` });

  // 06: closed panel at spawn, open panel near the console, ending screen
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('nexus'));
  await waitArea(page, 'nexus');
  await page.evaluate(() => window.__beyondEuclid.debugGrant([
    'paradox-pair', 'paradox-triple', 'paradox-tour', 'paradox-sight',
    'beyond-tetra', 'beyond-trunc', 'beyond-hex',
    'unbound-turn', 'unbound-return', 'unbound-closure',
  ]));
  await page.evaluate(() => void window.__beyondEuclid.gotoArea('unknown'));
  await waitArea(page, 'unknown');
  await page.waitForTimeout(600);
  console.log('06 spawn: panel open?', await page.locator('#area-panel').evaluate((el) => el.classList.contains('open')), 'echoes', await page.evaluate(() => window.__beyondEuclid.state().echoes));
  await page.screenshot({ path: `${out}/32-unknown-spawn.png` });
  await page.evaluate(() => window.__beyondEuclid.teleport(0, 3.0));
  await page.waitForTimeout(700);
  console.log('06 near: panel open?', await page.locator('#area-panel').evaluate((el) => el.classList.contains('open')));
  // L = 1.6, record, then ignite
  await page.evaluate(() => {
    const el = document.getElementById('uk-L');
    el.value = '1.6';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(500);
  await page.keyboard.press('e');
  await page.waitForTimeout(500);
  console.log('06 task after record', await page.evaluate(() => window.__beyondEuclid.state().task));
  await page.keyboard.press('e');
  await page.waitForTimeout(900);
  console.log('ending open?', await page.locator('#ending').evaluate((el) => el.classList.contains('open')), 'state', JSON.stringify(await page.evaluate(() => ({ task: window.__beyondEuclid.state().task, echoes: window.__beyondEuclid.state().echoes }))));
  await page.screenshot({ path: `${out}/33-ending.png` });
  console.log('errors', JSON.stringify(errors.slice(0, 8)));
} finally {
  await browser.close();
}
