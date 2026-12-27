import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { boot, goto, pose, st, waitArea, waitObserving, watchErrors } from './helpers';

const SHOTS = process.env.E2E_SHOTS ?? 'bohr/qa/e2e';
fs.mkdirSync(SHOTS, { recursive: true });

test.describe('mobile (touch) — ?touch=1 forces the touch UI', () => {
  test('touch controls appear, the layout fits the landscape viewport, no console errors', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page, '?touch=1');
    expect(await page.evaluate(() => document.body.classList.contains('touch'))).toBe(true);
    await expect(page.locator('#joy')).toBeVisible();
    await expect(page.locator('#lookpad')).toBeVisible();
    await expect(page.locator('#btn-interact')).toBeVisible();
    const fit = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      sh: document.documentElement.scrollHeight,
      ih: window.innerHeight,
    }));
    expect(fit.sw).toBeLessThanOrEqual(fit.iw + 1);
    expect(fit.sh).toBeLessThanOrEqual(fit.ih + 1);
    await page.screenshot({ path: `${SHOTS}/m_nexus.png` });
    expect(errors).toEqual([]);
  });

  test('virtual joystick walks forward and the look pad turns the view', async ({ page }) => {
    await boot(page, '?touch=1');
    const p0 = await pose(page);
    const joy = (await page.locator('#joy').boundingBox())!;
    const cx = joy.x + joy.width / 2;
    const cy = joy.y + joy.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 34, { steps: 4 });
    await page.waitForTimeout(1100);
    await page.mouse.up();
    await page.waitForTimeout(400);
    const p1 = await pose(page);
    expect(p0.z - p1.z).toBeGreaterThan(0.15); // default yaw = 0 faces -z in the Nexus

    const pad = (await page.locator('#lookpad').boundingBox())!;
    const lx = pad.x + pad.width / 2;
    const ly = pad.y + pad.height / 2;
    await page.mouse.move(lx, ly);
    await page.mouse.down();
    await page.mouse.move(lx + 70, ly, { steps: 8 });
    await page.waitForTimeout(250);
    await page.mouse.up();
    await page.waitForTimeout(400);
    const p2 = await pose(page);
    expect(Math.abs(p2.yaw - p1.yaw)).toBeGreaterThan(0.02);
  });

  test('campaign echo strip and resonance instrument fit on a touch screen without overflowing', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    await page.goto('/?touch=1', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30_000 });
    await page.click('#btn-mission');
    await waitArea(page, 'nexus');
    await page.evaluate(() =>
      (window.__beyondEuclid as unknown as { debugGrant: (ids: string[]) => void }).debugGrant([
        'foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report',
      ]),
    );
    await page.waitForTimeout(1700);
    await goto(page, 'expanding');
    expect((await st(page)).task).toBe('equidistant');
    await expect(page.locator('#echo-row')).toBeVisible();
    await expect(page.locator('#echo-row .echo-pip')).toHaveCount(5);
    await expect(page.locator('#resonance')).toHaveClass(/visible/);
    await expect(page.locator('#btn-interact')).toBeVisible();
    const layout = await page.evaluate(() => {
      const r = (id: string) => {
        const b = document.getElementById(id)!.getBoundingClientRect();
        return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
      };
      return { res: r('resonance'), joy: r('joy'), act: r('btn-interact'), obj: r('objective'), row: r('echo-row'), iw: window.innerWidth, ih: window.innerHeight };
    });
    for (const key of ['res', 'joy', 'act'] as const) {
      expect(layout[key].l).toBeGreaterThanOrEqual(-1);
      expect(layout[key].t).toBeGreaterThanOrEqual(-1);
      expect(layout[key].r).toBeLessThanOrEqual(layout.iw + 1);
      expect(layout[key].b).toBeLessThanOrEqual(layout.ih + 1);
      expect(layout[key].w).toBeGreaterThan(0);
    }
    const overlap = (a: typeof layout.res, b: typeof layout.res) =>
      a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    expect(overlap(layout.res, layout.joy)).toBe(false);
    expect(overlap(layout.res, layout.act)).toBe(false);
    await page.screenshot({ path: `${SHOTS}/m_resonance.png` });
    expect(errors).toEqual([]);
  });

  test('interact button enters/exits through the gate prompt; observation button opens the live panel', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page, '?touch=1');
    await goto(page, 'expanding');
    await expect.poll(async () => (await st(page)).prompt, { timeout: 10_000 }).toContain('返回枢纽');
    await page.tap('#btn-interact');
    await waitArea(page, 'nexus');
    expect((await st(page)).area).toBe('nexus');

    await page.tap('#btn-observe');
    await waitObserving(page, true);
    await expect(page.locator('#obs-panel')).toBeVisible();
    await expect(page.locator('#area-tag')).toContainText('THE NEXUS');
    await page.screenshot({ path: `${SHOTS}/m_nexus_observation.png` });
    await page.tap('#btn-observe');
    await waitObserving(page, false);

    for (const a of ['expanding', 'return', 'paradox', 'beyond', 'unbound', 'unknown'] as const) {
      await goto(page, a);
      const s = await st(page);
      expect(s.area).toBe(a);
      expect(s.triangles).toBeGreaterThan(100);
      await page.screenshot({ path: `${SHOTS}/m_${a}.png` });
    }
    expect(errors).toEqual([]);
  });
});
