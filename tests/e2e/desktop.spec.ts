import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import {
  boot,
  expectObsContains,
  goto,
  hold,
  logOf,
  look,
  pose,
  setSlider,
  st,
  tap,
  tp,
  waitArea,
  waitObserving,
  watchErrors,
} from './helpers';

const SHOTS = process.env.E2E_SHOTS ?? 'bohr/qa/e2e';
fs.mkdirSync(SHOTS, { recursive: true });

const AREAS = [
  { id: 'nexus', name: 'THE NEXUS', tagline: '欧几里得中央大厅' },
  { id: 'expanding', name: 'THE EXPANDING', tagline: '三维双曲空间 H³' },
  { id: 'return', name: 'THE RETURN', tagline: '三维球面空间 S³' },
  { id: 'paradox', name: 'THE PARADOX', tagline: '拓扑连接实验' },
  { id: 'beyond', name: 'THE BEYOND', tagline: '四维超立方体' },
  { id: 'unbound', name: 'THE UNBOUND', tagline: '扭转门' },
  { id: 'unknown', name: 'THE UNKNOWN', tagline: '三重曲率' },
];

test.describe('boot & area registry', () => {
  test('entry screen boots into the Nexus with WebGL and no console errors', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/', { waitUntil: 'load' });
    await expect(page.locator('#btn-start')).toBeVisible();
    await expect(page.locator('#entry')).toContainText('BEYOND EUCLID');
    await page.click('#btn-start');
    await waitArea(page, 'nexus');
    expect((await st(page)).area).toBe('nexus');
    await expect(page.locator('#entry')).toBeHidden();
    const webgl2 = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
    expect(webgl2).toBe(true);
    const info = await page.evaluate(() => window.__beyondEuclid!.rendererInfo());
    expect(info.drawCalls).toBeGreaterThan(5);
    expect((await st(page)).drawCalls).toBeGreaterThan(5);
    expect((await st(page)).triangles).toBeGreaterThan(1000);
    await page.screenshot({ path: `${SHOTS}/01_nexus.png` });
    expect(errors).toEqual([]);
  });

  test('all seven spaces load with their chapter labels and render geometry', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    for (const a of AREAS) {
      if (a.id !== 'nexus') await goto(page, a.id);
      const s = await st(page);
      expect(s.area).toBe(a.id);
      expect(s.transitioning).toBe(false);
      expect(s.drawCalls).toBeGreaterThan(0);
      expect(s.triangles).toBeGreaterThan(100);
      const tag = (await page.locator('#area-tag').innerText()).replace(/\u00a0/g, ' ');
      expect(tag).toContain(a.name);
      expect(tag).toContain(a.tagline);
      await page.screenshot({ path: `${SHOTS}/area_${a.id}.png` });
    }
    const log = await logOf(page);
    expect(Object.keys(log.areas).length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(log.discoveries).length).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });
});

test.describe('Nexus (Euclidean hub)', () => {
  test('W walks, gate prompt appears at gate 01 and E enters THE EXPANDING', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    const p0 = await pose(page);
    expect(p0.area).toBe('nexus');
    await hold(page, ['KeyW'], 900);
    const p1 = await pose(page);
    expect(p0.z - p1.z).toBeGreaterThan(0.15);

    // walk up to gate 01 (at x = 0, z = -30) — the debug teleport in the Nexus is absolute (x, z)
    await page.evaluate(() => window.__beyondEuclid!.teleport(0, -25.5));
    await look(page, 0);
    await expect
      .poll(async () => (await st(page)).prompt, { timeout: 10_000 })
      .toContain('01 · THE EXPANDING');
    await page.screenshot({ path: `${SHOTS}/02_nexus_gate.png` });
    await tap(page, 'KeyE');
    await waitArea(page, 'expanding');
    expect((await st(page)).area).toBe('expanding');
    expect(errors).toEqual([]);
  });
});

test.describe('01 THE EXPANDING — H³', () => {
  test('spawn ring returns to the Nexus with E', async ({ page }) => {
    await boot(page);
    await goto(page, 'expanding');
    await expect.poll(async () => (await st(page)).prompt, { timeout: 10_000 }).toContain('返回枢纽');
    await tap(page, 'KeyE');
    await waitArea(page, 'nexus');
    expect((await st(page)).area).toBe('nexus');
  });

  test('geodesic walking: hyperboloid coordinates, ball chart, periodic re-tessellation (endless lattice)', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    await goto(page, 'expanding');
    const p0 = await pose(page);
    expect(p0.travel).toBe(0);
    expect(Math.abs(p0.pNorm + 1)).toBeLessThan(1e-9); // <x,x> = -1
    expect(p0.vertices).toBeGreaterThan(1500);
    expect(p0.edges).toBeGreaterThan(3000);

    await hold(page, ['KeyW', 'ShiftLeft'], 1400);
    const p1 = await pose(page);
    expect(p1.travel).toBeGreaterThan(0.8);
    // forward motion along f0: x0 = cosh s, x1 = sinh s (world frame), |u| = tanh(s/2)
    expect(Math.abs(p1.x0 - Math.cosh(p1.travel))).toBeLessThan(0.02);
    expect(Math.abs(p1.x1 - Math.sinh(p1.travel))).toBeLessThan(0.02);
    expect(p1.x3).toBeCloseTo(0, 6);
    expect(p1.ux).toBeCloseTo(Math.tanh(p1.travel / 2), 3);
    expect(Math.abs(p1.pNorm + 1)).toBeLessThan(1e-9);
    expect(Math.abs(p1.fNorm - 1)).toBeLessThan(1e-9);
    expect(Math.abs(p1.fOrth)).toBeLessThan(1e-9);
    await page.screenshot({ path: `${SHOTS}/03_expanding_walk.png` });

    // keep running for several more seconds: the honeycomb must stay around the visitor
    await hold(page, ['KeyW', 'ShiftLeft'], 3500);
    const p2 = await pose(page);
    expect(p2.travel).toBeGreaterThan(6);
    expect(p2.recenters).toBeGreaterThan(3);
    expect(p2.snaps).toBeGreaterThan(2);
    expect(Math.hypot(p2.lx, p2.ly, p2.lz)).toBeLessThan(0.45); // live chart radius stays small
    expect(Math.abs(p2.pNorm + 1)).toBeLessThan(1e-8);
    const s = await st(page);
    expect(s.triangles).toBeGreaterThan(200000); // lattice still in view (not culled / collapsed)
    await page.screenshot({ path: `${SHOTS}/03_expanding_deep.png` });
    expect(errors).toEqual([]);
  });

  test('Tab opens the live observation panel with engine-computed H³ values', async ({ page }) => {
    await boot(page);
    await goto(page, 'expanding');
    await tap(page, 'Tab');
    await waitObserving(page, true);
    await expectObsContains(page, /K = −1 \/ R² = −1/);
    await expectObsContains(page, /范数校验/);
    await expectObsContains(page, /−x₀² \+ x₁² \+ x₂² \+ x₃² = −1\.000000（应为 −1）/);
    await expectObsContains(page, /λ\(u\) = 2\/\(1 − \|u\|²\) = 2\.\d+/);
    await expectObsContains(page, /\{4,3,5\} 蜂窝 · 顶点 \d+ · 棱 \d+ · 棱长 1\.6169 · 每顶点 12 棱/);
    // live value: moving changes the displayed coordinates
    const before = await page.locator('#obs-body').innerText();
    await hold(page, ['KeyW'], 700);
    await expect.poll(async () => (await page.locator('#obs-body').innerText()) === before, { timeout: 10_000 }).toBe(false);
    await page.screenshot({ path: `${SHOTS}/03_expanding_observation.png` });
    await tap(page, 'Tab');
    await waitObserving(page, false);
  });
});

test.describe('02 THE RETURN — S³', () => {
  test('walking the great circle by hand: one full turn (2π) returns to the start and records the closed-geodesic discovery', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    await goto(page, 'return');
    const p0 = await pose(page);
    expect(p0.travel).toBe(0);
    expect(p0.toSpawn).toBeCloseTo(0, 9);
    // A teleport is NOT a closed geodesic walk: the validator needs the integrated path,
    // so the loop is walked here with real key input (forward + run).
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    const handle = await page.waitForFunction(
      () => {
        const p = window.__beyondEuclid!.pose();
        return p.loop === 1 ? p : null;
      },
      null,
      { timeout: 15000 },
    );
    const atDetection = (await handle.jsonValue()) as { travel: number; toSpawn: number; loop: number };
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    await page.waitForTimeout(300);
    const p1 = await pose(page);
    // at the moment of detection the walker is back at the start (≤ 0.15 rad tolerance) after one full turn
    expect(atDetection.travel).toBeGreaterThan(2 * Math.PI - 0.5);
    expect(atDetection.travel).toBeLessThan(2 * Math.PI + 0.5);
    expect(atDetection.toSpawn).toBeLessThan(0.2);
    // afterwards (key release + inertia) the walker keeps moving past the start; the record stays
    expect(p1.loop).toBeGreaterThanOrEqual(1);
    expect(p1.travel).toBeGreaterThan(atDetection.travel);
    const log = await logOf(page);
    expect(log.discoveries['return-loop']).toBeTruthy();
    expect(errors).toEqual([]);
  });

  test('the two landmark rings (π/2, 3π/2) and the antipode π are at genuine spherical distances', async ({ page }) => {
    await boot(page);
    await goto(page, 'return');
    await tp(page, Math.PI / 2, 0);
    expect((await pose(page)).toSpawn).toBeCloseTo(Math.PI / 2, 2);
    await tp(page, Math.PI / 2, 0); // now at π — the antipode, the farthest point
    const pA = await pose(page);
    expect(pA.toSpawn).toBeCloseTo(Math.PI, 2);
    // the antipode landmark is discovered, but walking there is NOT a closed loop
    await expect.poll(async () => Object.keys((await logOf(page)).discoveries).join(','), { timeout: 10_000 }).toContain('return-route2');
    expect((await logOf(page)).discoveries['return-loop']).toBeFalsy();
    // the antipode is equidistant from the spawn along every direction; walking one more π/2 returns near
    await tp(page, -Math.PI / 2, 0);
    expect((await pose(page)).toSpawn).toBeCloseTo(Math.PI / 2, 2);
  });

  test('observation panel: live sphere coordinates, triangle angle sum 270° and area', async ({ page }) => {
    await boot(page);
    await goto(page, 'return');
    await tap(page, 'Tab');
    await waitObserving(page, true);
    await expectObsContains(page, /K = \+1 \/ R² = \+1/);
    await expectObsContains(page, /范数校验/);
    await expectObsContains(page, /\|x\| = 1\.000000（应为 1）/);
    await expectObsContains(page, /球面三角/);
    await expectObsContains(page, /内角和 270\.00°（欧氏 180°）/);
    await expectObsContains(page, /120 顶点 · 720 棱 · 棱长角 π\/5 = 36°/);
    await page.screenshot({ path: `${SHOTS}/04_return_observation.png` });
    await tap(page, 'Tab');
  });
});

test.describe('03 THE PARADOX — topology', () => {

  test('walking through doorways (A→B→A) is detected as a 2-cycle; A→B→C→A as a 3-cycle', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    await goto(page, 'paradox');
    const p0 = await pose(page);
    expect(p0.room).toBe('A');

    // the Paradox teleport is absolute (x, z); walls/portals translate the observer on crossing
    const place = async (x: number, z: number, yaw: number) => {
      await page.evaluate(([a, b]) => window.__beyondEuclid!.teleport(a, b), [x, z] as const);
      await look(page, yaw);
      await page.waitForTimeout(200);
    };
    // A → B through pAB1 (A.N ↔ B.W): door at z = 0 of room A
    await place(6, 1.2, 0);
    await hold(page, ['KeyW', 'ShiftLeft'], 900);
    expect((await pose(page)).room).toBe('B');
    // B → A through pAB2 (B.S ↔ A.E): south door of room B
    await place(6, 11.0, Math.PI);
    await hold(page, ['KeyW', 'ShiftLeft'], 800);
    const pBA = await pose(page);
    expect(pBA.room).toBe('A');
    await expect.poll(async () => Object.keys((await logOf(page)).discoveries).join(','), { timeout: 10_000 }).toContain('paradox-cycle2');
    await page.screenshot({ path: `${SHOTS}/05_paradox_roomA.png` });

    // 3-cycle: A → B → C → A
    await place(6, 1.2, 0);
    await hold(page, ['KeyW', 'ShiftLeft'], 900);
    expect((await pose(page)).room).toBe('B');
    await place(6, 1.2, 0); // B.N → C.W
    await hold(page, ['KeyW', 'ShiftLeft'], 900);
    expect((await pose(page)).room).toBe('C');
    await page.screenshot({ path: `${SHOTS}/05_paradox_roomC.png` });
    await place(11.0, 6, -Math.PI / 2); // C.E → A.W (pAC)
    await hold(page, ['KeyW', 'ShiftLeft'], 900);
    expect((await pose(page)).room).toBe('A');
    await expect.poll(async () => Object.keys((await logOf(page)).discoveries).join(','), { timeout: 10_000 }).toContain('paradox-cycle3');
    expect(errors).toEqual([]);
  });

  test('observation panel states honestly: topology experiment over flat Euclidean rooms', async ({ page }) => {
    await boot(page);
    await goto(page, 'paradox');
    await tap(page, 'Tab');
    await waitObserving(page, true);
    await expectObsContains(page, /拓扑连接实验/);
    await expectObsContains(page, /非曲率几何/);
    await expectObsContains(page, /局部几何/);
    await expectObsContains(page, /欧氏 E³（K = 0）· 房间内测地线为直线/);
    await expectObsContains(page, /4 房间 · 6 门 · 环路秩 E − V \+ 1 = 3/);
    await page.screenshot({ path: `${SHOTS}/05_paradox_observation.png` });
    await tap(page, 'Tab');
  });
});

test.describe('04 THE BEYOND — tesseract projection & section', () => {
  test('Z/X move the slice, F toggles the projection, R stops auto-rotation, slider sets c', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    await goto(page, 'beyond');
    const p0 = await pose(page);
    expect(p0.mode).toBe('perspective');
    expect(p0.c).toBe(0);
    // auto-rotation is running (the angle advances, wrapping modulo 2π)
    await page.waitForTimeout(500);
    const p1 = await pose(page);
    expect(Math.abs(p1.ax - p0.ax)).toBeGreaterThan(1e-3);

    await tap(page, 'KeyR'); // stop auto-rotation
    const a1 = (await pose(page)).ax;
    await page.waitForTimeout(600);
    expect((await pose(page)).ax).toBeCloseTo(a1, 9);

    await tap(page, 'KeyZ');
    expect((await pose(page)).c).toBeCloseTo(-0.05, 9);
    await tap(page, 'KeyZ');
    expect((await pose(page)).c).toBeCloseTo(-0.1, 9);
    await tap(page, 'KeyX');
    expect((await pose(page)).c).toBeCloseTo(-0.05, 9);

    await tap(page, 'KeyF');
    expect((await pose(page)).mode).toBe('orthographic');

    await setSlider(page, '#fd-c', -1);
    const p2 = await pose(page);
    expect(p2.c).toBe(-1);
    expect(p2.slicePoints).toBeGreaterThanOrEqual(4);
    const readout = (await page.locator('#fd-readout').innerText()).replace(/\u00a0/g, ' ');
    expect(readout).toContain('16 顶点 · 32 棱 · 24 面');
    expect(readout).toContain('正交');
    expect(readout).toMatch(/c = -1\.00/);
    expect(readout).toContain('det R = 1.000');

    // cursor mode for sliders: toggle with C, clicking the canvas leaves it
    await tap(page, 'KeyC');
    expect((await st(page)).cursorMode).toBe(true);
    await page.mouse.click(640, 420);
    await page.waitForTimeout(300);
    expect((await st(page)).cursorMode).toBe(false);
    await page.screenshot({ path: `${SHOTS}/06_beyond_section.png` });
    expect(errors).toEqual([]);
  });

  test('observation panel separates the 4D object, its 3D projection and its 3D cross-section', async ({ page }) => {
    await boot(page);
    await goto(page, 'beyond');
    await tap(page, 'Tab');
    await waitObserving(page, true);
    await expectObsContains(page, /四维对象/);
    await expectObsContains(page, /16 顶点 · 32 棱 · 24 面（ℝ⁴ 中的超立方体，不是三维物体）/);
    await expectObsContains(page, /det R = 1\.000000/);
    await expectObsContains(page, /三维投影/);
    await expectObsContains(page, /16 点 \/ 32 棱/);
    await expectObsContains(page, /三维截面/);
    await expectObsContains(page, /超平面 w′ = 0\.00/);
    await expectObsContains(page, /未模拟四维空间中的物理行走/);
    await page.screenshot({ path: `${SHOTS}/06_beyond_observation.png` });
    await tap(page, 'Tab');
  });
});

test.describe('05 THE UNBOUND — twisted corridor, parallel transport by holonomy', () => {
  test('four laps: the carried arrow rotates 90° per lap and returns to (1,0,0) after 4 laps; camera is never rolled', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    await goto(page, 'unbound');
    const p0 = await pose(page);
    expect(p0.laps).toBe(0);
    expect(p0.arrowX).toBeCloseTo(1, 6);

    const expected: Array<[number, number, number]> = [
      [0, -1, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
    ];
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.__beyondEuclid!.teleport(2.5, 27.35));
      await look(page, Math.PI, 0);
      await hold(page, ['KeyW', 'ShiftLeft'], 650);
      const p = await pose(page);
      expect(p.laps).toBe(i + 1);
      expect(p.arrowX).toBeCloseTo(expected[i][0], 5);
      expect(p.arrowY).toBeCloseTo(expected[i][1], 5);
      expect(p.arrowZ).toBeCloseTo(expected[i][2], 5);
      expect(p.yaw).toBeCloseTo(Math.PI, 6); // view direction unchanged: no camera roll
      expect(p.pitch).toBeCloseTo(0, 6);
      const log = await logOf(page);
      expect(log.discoveries[`unbound-lap${i + 1}`]).toBeTruthy();
    }
    await page.screenshot({ path: `${SHOTS}/07_unbound_lap4.png` });
    await tap(page, 'Tab');
    await waitObserving(page, true);
    await expectObsContains(page, /携带向量/);
    await expectObsContains(page, /a = \(1\.000, 0\.000, 0\.000\) 初始 \(1, 0, 0\)/);
    await expectObsContains(page, /θ = 0\.0°/);
    await expectObsContains(page, /4 \/ 4 个环绕节点/);
    await page.screenshot({ path: `${SHOTS}/07_unbound_observation.png` });
    await tap(page, 'Tab');
    expect(errors).toEqual([]);
  });
});

test.describe('06 THE UNKNOWN — experimental comparison console', () => {
  test('slider L recomputes the three triangle angle sums in real time (E³ 180°, S³ > 180°, H³ < 180°)', async ({ page }) => {
    await boot(page);
    await goto(page, 'unknown');
    const p0 = await pose(page);
    expect(p0.sumE).toBeCloseTo(180, 9);
    expect(p0.sumS).toBeGreaterThan(180);
    expect(p0.sumH).toBeLessThan(180);
    expect(p0.sumS).toBeCloseTo(230.1632, 3); // L = 1.2, computed earlier (L=1, right angle)
    expect(p0.sumH).toBeCloseTo(147.8225, 3);
    const t0 = (await page.locator('#uk-readout').innerText()).replace(/\u00a0/g, ' ');
    expect(t0).toContain('内角和 180.00°');

    await setSlider(page, '#uk-L', 2.2);
    const p1 = await pose(page);
    expect(p1.L).toBe(2.2);
    expect(p1.sumE).toBeCloseTo(180, 9);
    expect(p1.sumS).toBeGreaterThan(p0.sumS);
    expect(p1.sumH).toBeLessThan(p0.sumH);
    const t1 = (await page.locator('#uk-readout').innerText()).replace(/\u00a0/g, ' ');
    expect(t1).not.toEqual(t0);
    expect(t1).toContain('330.95°');
    expect(t1).toContain('114.70°');
    await page.screenshot({ path: `${SHOTS}/08_unknown_L22.png` });
  });
});

test.describe('UX — pause, log, observation toggles', () => {
  test('pause → log → close returns to pause; Esc toggles pause; log lists visits, discoveries and time', async ({ page }) => {
    await boot(page);
    await goto(page, 'return');
    // HUD button flow first (before any pointer lock is engaged by resuming)
    await page.click('#btn-pause');
    expect((await st(page)).paused).toBe(true);
    await expect(page.locator('#pause')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/09_pause.png` });
    await page.click('#pause-log');
    await page.waitForTimeout(400);
    let s = await st(page);
    expect(s.logOpen).toBe(true);
    expect(s.paused).toBe(false);
    const logText = (await page.locator('#log').innerText()).replace(/\u00a0/g, ' ');
    expect(logText).toContain('FIELD NOTES');
    expect(logText).toContain('已到访空间');
    expect(logText).toContain('归返之境');
    await page.screenshot({ path: `${SHOTS}/09_log.png` });
    await page.click('#log-close');
    await page.waitForTimeout(500);
    s = await st(page);
    expect(s.logOpen).toBe(false);
    expect(s.paused).toBe(true); // returns to the pause menu it came from
    await page.click('#pause-resume');
    await page.waitForTimeout(500);
    expect((await st(page)).paused).toBe(false);
    await expect(page.locator('#pause')).toBeHidden();

    // keyboard toggle: Esc pauses, Esc again resumes
    await tap(page, 'Escape');
    expect((await st(page)).paused).toBe(true);
    await expect(page.locator('#pause')).toBeVisible();
    await tap(page, 'Escape');
    expect((await st(page)).paused).toBe(false);
    await expect(page.locator('#pause')).toBeHidden();
  });

  test('observation button and Tab stay in sync; opening the log from observation keeps observation on', async ({ page }) => {
    await boot(page);
    await goto(page, 'unknown');
    await tap(page, 'Tab');
    await waitObserving(page, true);
    await expect(page.locator('#obs-panel')).toBeVisible();
    await page.click('#btn-log');
    await page.waitForTimeout(400);
    expect((await st(page)).logOpen).toBe(true);
    await page.click('#log-close');
    await page.waitForTimeout(400);
    const s = await st(page);
    expect(s.logOpen).toBe(false);
    expect(s.observing).toBe(true);
    await tap(page, 'Tab');
    await waitObserving(page, false);
    await expect(page.locator('#obs-panel')).toBeHidden();
  });

  test('low quality mode: reduces the H³ lattice density and render scale', async ({ page }) => {
    await boot(page);
    await goto(page, 'expanding');
    const hi = await pose(page);
    const sHi = await st(page);
    await page.evaluate(() => window.__beyondEuclid!.setQuality('low'));
    await goto(page, 'nexus');
    await goto(page, 'expanding');
    const lo = await pose(page);
    const sLo = await st(page);
    expect(lo.vertices).toBeLessThan(hi.vertices);
    expect(lo.edges).toBeLessThan(hi.edges);
    expect(sLo.renderScale).toBeCloseTo(0.8, 6);
    expect(sHi.renderScale).toBeCloseTo(1, 6);
    await page.screenshot({ path: `${SHOTS}/10_expanding_low_quality.png` });
  });
});
