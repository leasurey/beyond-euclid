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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: false });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(`[error] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

const state = () => page.evaluate(() => window.__beyondEuclid.state());
const pose = () => page.evaluate(() => window.__beyondEuclid.pose());
const log = async () => JSON.parse(await page.evaluate(() => window.__beyondEuclid.log()));
const waitArea = (a) =>
  page.waitForFunction((x) => { const s = window.__beyondEuclid.state(); return s.area === x && !s.transitioning; }, a, { timeout: 90000 });
const goto = async (a) => { await page.evaluate((x) => window.__beyondEuclid.gotoArea(x), a); await waitArea(a); await page.waitForTimeout(500); };
const hold = async (keys, ms) => {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
};
const look = (yaw, pitch = 0) => page.evaluate(([y, p]) => window.__beyondEuclid.setLook(y, p), [yaw, pitch]);
const tp = (x, z) => page.evaluate(([a, b]) => window.__beyondEuclid.teleport(a, b), [x, z]);
const press = (code) => page.evaluate((c) => window.__beyondEuclid.press(c), code);
const shot = (name) => page.screenshot({ path: `${outDir}/${name}.png` });

await page.goto(base, { waitUntil: 'load' });
await page.click('#btn-start');
await waitArea('nexus');
await page.waitForTimeout(800);

// ---- Nexus ----
console.log('N1 nexus pose', JSON.stringify(await pose()));
await hold(['KeyW'], 800);
await page.waitForTimeout(200);
console.log('N2 after W', JSON.stringify(await pose()));
// walk to gate 01 and enter with E
await tp(0, -25.5);
await look(0);
await page.waitForTimeout(400);
console.log('N3 near gate prompt:', JSON.stringify((await state()).prompt));
await shot('probe_nexus_gate');
await press('KeyE');
await waitArea('expanding');
await page.waitForTimeout(800);

// ---- Expanding ----
console.log('E1 expanding pose', JSON.stringify(await pose()));
console.log('E0 prompt at spawn:', JSON.stringify((await state()).prompt));
await press('KeyE');
await page.waitForTimeout(400);
await waitArea('nexus');
console.log('E0b returned to nexus by E');
await page.waitForTimeout(300);
await goto('expanding');
console.log('E1b re-entered', JSON.stringify(await pose()));
await hold(['KeyW', 'ShiftLeft'], 900);
await page.waitForTimeout(400);
console.log('E2 after run', JSON.stringify(await pose()));
await press('Tab');
await page.waitForTimeout(500);
console.log('E3 observing', (await state()).observing, 'panel:', (await page.locator('#obs-panel').innerText()).slice(0, 260).replace(/\n/g, ' | '));
await shot('probe_expanding_obs');
await press('Tab');
// look around for a screenshot
await page.evaluate(() => window.__beyondEuclid.setLook(-0.6, 0.1));
await page.waitForTimeout(300);
await shot('probe_expanding_2');
// test pause with Esc (should toggle)
await page.waitForTimeout(400);
await press('Escape');
await page.waitForTimeout(700);
console.log('E5 paused after Esc:', (await state()).paused);
await shot('probe_pause');
await press('Escape');
await page.waitForTimeout(900);
console.log('E6 paused after 2nd Esc:', (await state()).paused);

// ---- Return ----
await goto('return');
console.log('S1', JSON.stringify(await pose()));
await hold(['KeyW'], 800);
await page.waitForTimeout(200);
console.log('S2 after W', JSON.stringify(await pose()));
await page.evaluate(() => window.__beyondEuclid.setLook(0, 0));
await page.evaluate(() => window.__beyondEuclid.teleport(6.2832, 0));
await page.waitForTimeout(600);
console.log('S3 after 2pi', JSON.stringify(await pose()), 'disc loop:', !!(await log()).discoveries['return-loop']);
await shot('probe_return_after_loop');
await press('Tab');
await page.waitForTimeout(500);
console.log('S4 obs:', (await page.locator('#obs-panel').innerText()).slice(0, 200).replace(/\n/g, ' | '));
await shot('probe_return_obs');
await press('Tab');
await page.evaluate(() => window.__beyondEuclid.teleport(Math.PI - 6.2832, 0));
await page.waitForTimeout(600);
console.log('S5 at antipode', JSON.stringify(await pose()));
await shot('probe_return_antipode');

// ---- Paradox ----
await goto('paradox');
console.log('P1', JSON.stringify(await pose()));
await tp(6, 1.2);
await look(0);
await page.waitForTimeout(200);
await hold(['KeyW', 'ShiftLeft'], 700);
await page.waitForTimeout(300);
console.log('P2 after A->B', JSON.stringify(await pose()));
await shot('probe_paradox_roomB');
await tp(6, 11.0);
await look(Math.PI);
await page.waitForTimeout(200);
await hold(['KeyW', 'ShiftLeft'], 600);
await page.waitForTimeout(300);
console.log('P3 after B->A', JSON.stringify(await pose()), 'cycle2:', !!(await log()).discoveries['paradox-cycle2']);
// 3-cycle A->B->C->A
await tp(6, 1.2);
await look(0);
await page.waitForTimeout(150);
await hold(['KeyW', 'ShiftLeft'], 700);
await page.waitForTimeout(250);
console.log('P4 B', JSON.stringify(await pose()));
await tp(6, 1.2);
await look(0);
await page.waitForTimeout(150);
await hold(['KeyW', 'ShiftLeft'], 700);
await page.waitForTimeout(250);
console.log('P5 C', JSON.stringify(await pose()));
await shot('probe_paradox_roomC');
await tp(11.0, 6);
await look(-Math.PI / 2);
await page.waitForTimeout(150);
await hold(['KeyW', 'ShiftLeft'], 700);
await page.waitForTimeout(250);
console.log('P6 A', JSON.stringify(await pose()), 'cycle3:', !!(await log()).discoveries['paradox-cycle3']);

// ---- Unbound ----
await goto('unbound');
console.log('U1', JSON.stringify(await pose()));
for (let i = 1; i <= 4; i++) {
  await tp(2.5, 27.3);
  await look(Math.PI);
  await page.waitForTimeout(120);
  await hold(['KeyW', 'ShiftLeft'], 500);
  await page.waitForTimeout(350);
  console.log(`U lap${i}`, JSON.stringify(await pose()));
}
console.log('U disc', Object.keys((await log()).discoveries).filter((k) => k.startsWith('unbound')).join(','));
await shot('probe_unbound_after4');
await press('Tab');
await page.waitForTimeout(500);
console.log('U obs:', (await page.locator('#obs-panel').innerText()).slice(0, 240).replace(/\n/g, ' | '));
await shot('probe_unbound_obs');
await press('Tab');

// ---- Beyond ----
await goto('beyond');
console.log('B1', JSON.stringify(await pose()));
await press('KeyZ');
await press('KeyZ');
await page.waitForTimeout(300);
console.log('B2 after Z,Z', JSON.stringify(await pose()));
await press('KeyF');
await press('KeyR');
await page.waitForTimeout(400);
console.log('B3 after F,R', JSON.stringify(await pose()), 'readout:', (await page.locator('#fd-readout').innerText()).replace(/\n/g, ' | '));
// slider
await page.evaluate(() => {
  const el = document.getElementById('fd-c');
  el.value = '-1.0';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(400);
console.log('B4 after slider c=-1', JSON.stringify(await pose()));
await shot('probe_beyond_c');
await press('KeyC');
await page.waitForTimeout(300);
console.log('B5 cursorMode', (await state()).cursorMode);
await press('KeyC');
await page.waitForTimeout(200);

// ---- Unknown ----
await goto('unknown');
console.log('K1', JSON.stringify(await pose()));
await page.evaluate(() => {
  const el = document.getElementById('uk-L');
  el.value = '2.2';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(500);
console.log('K2 L=2.2', JSON.stringify(await pose()), 'readout:', (await page.locator('#uk-readout').innerText()).replace(/\n/g, ' | '));
await shot('probe_unknown_2');
await press('Tab');
await page.waitForTimeout(500);
console.log('K3 obs:', (await page.locator('#obs-panel').innerText()).slice(0, 240).replace(/\n/g, ' | '));
await shot('probe_unknown_obs');

// ---- log modal ----
await page.click('#btn-log');
await page.waitForTimeout(500);
console.log('L1 logOpen', (await state()).logOpen, 'text:', (await page.locator('#log').innerText()).slice(0, 220).replace(/\n/g, ' | '));
await shot('probe_log');
await page.click('#log-close');
await page.waitForTimeout(400);
console.log('L2 logOpen after close', (await state()).logOpen, 'obs still', (await state()).observing);

console.log('--- console errors ---');
console.log(logs.slice(0, 30).join('\n') || '(none)');
await browser.close();
