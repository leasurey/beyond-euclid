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
