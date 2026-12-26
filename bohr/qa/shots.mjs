import { chromium } from 'playwright';
import fs from 'node:fs';
const base = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const outDir = 'bohr/qa';
fs.mkdirSync(outDir, { recursive: true });
const edgePath = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: edgePath, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-gl=angle', '--use-angle=d3d11'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const waitArea = (a) => page.waitForFunction((x) => { const s = window.__beyondEuclid.state(); return s.area === x && !s.transitioning; }, a, { timeout: 90000 });
const goto = async (a) => { await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), a); await waitArea(a); await page.waitForTimeout(700); };
const look = (yaw, pitch = 0) => page.evaluate(([y, p]) => window.__beyondEuclid.setLook(y, p), [yaw, pitch]);
const tp = (x, z) => page.evaluate(([a, b]) => window.__beyondEuclid.teleport(a, b), [x, z]);
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); await page.waitForTimeout(250); };
const shot = (n) => page.screenshot({ path: `${outDir}/${n}.png` });

await page.goto(base, { waitUntil: 'load' });
await page.click('#btn-start');
await waitArea('nexus');
await page.waitForTimeout(1000);
await shot('sign_nexus');

await goto('paradox');
await tp(6, 7); await look(0, 0.12); await page.waitForTimeout(700);
await shot('sign_paradox_A_north');
await tp(6, 1.4); await look(0, 0.05);
await hold(['KeyW', 'ShiftLeft'], 500);
await look(-Math.PI / 2, 0.12); await page.waitForTimeout(700);
await shot('sign_paradox_B_east');
await look(0.0, 0.1); await page.waitForTimeout(700);
await shot('sign_paradox_B_north');
await look(Math.PI, 0.1); await page.waitForTimeout(700);
await shot('sign_paradox_B_south');

await goto('expanding');
await page.waitForTimeout(600);
await shot('h3_spawn');
await page.evaluate(() => window.__beyondEuclid.setLook(0.55, 0.08));
await page.waitForTimeout(500);
await shot('h3_look_right');
await page.evaluate(() => window.__beyondEuclid.setLook(0, 0));
await hold(['KeyW', 'ShiftLeft'], 1400);
await page.waitForTimeout(500);
await shot('h3_moved');
await page.evaluate(() => window.__beyondEuclid.press('Tab'));
await page.waitForTimeout(900);
await shot('h3_moved_obs');

await goto('return');
await page.waitForTimeout(600);
await shot('s3_spawn');
await page.evaluate(() => window.__beyondEuclid.setLook(0.7, 0.1));
await page.waitForTimeout(500);
await shot('s3_look');
await page.evaluate(() => window.__beyondEuclid.setLook(0, 0));
// walk half-way to route1 (pi/2)
await hold(['KeyW', 'ShiftLeft'], 1300);
await page.waitForTimeout(500);
await shot('s3_walked');
await page.evaluate(() => window.__beyondEuclid.press('Tab'));
await page.waitForTimeout(900);
await shot('s3_walked_obs');

await goto('unbound');
await tp(2.5, 26.0); await look(Math.PI, 0.05); await page.waitForTimeout(600);
await shot('unbound_near_door');
await hold(['KeyW', 'ShiftLeft'], 500);
await page.waitForTimeout(500);
await shot('unbound_after_lap1');

console.log('errors', errors.join(' | ') || '(none)');
await browser.close();
