import { expect, test } from '@playwright/test';
import { goto, pose, st, tap, tp, waitArea, watchErrors } from './helpers';

/**
 * 02 THE RETURN research side quest (campaign only, active after the hyperbolic report).
 * The main line is settled through the normal settlement path (debugGrant) so the test can
 * start from a "report filed" save; every side-quest step itself uses real key input.
 */
test('02 research: record the four stations in order, anchor the closed great circle, choose the great-circle gate at the antipode', async ({ page }) => {
  test.setTimeout(240000);
  const errors = watchErrors(page);
  await page.goto('/');
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  await page.evaluate(() =>
    (window.__beyondEuclid as unknown as { debugGrant: (ids: string[]) => void }).debugGrant([
      'foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report',
    ]),
  );
  await goto(page, 'return');
  expect((await st(page)).task).toBe('sphere-route');

  // --- stage 1: the four stations along one great circle (π/2 → π → 3π/2 → 2π) ---
  await tp(page, Math.PI / 2);
  await expect(page.locator('#prompt-text')).toContainText('记录路标 · s = π/2');
  await tap(page, 'KeyE');
  await expect.poll(async () => (await pose(page)).side).toBe(1);
  await tp(page, Math.PI / 2); // at s = π (the antipode)
  await expect(page.locator('#prompt-text')).toContainText('记录路标 · s = π（对跖点）');
  await tap(page, 'KeyE');
  await expect.poll(async () => (await pose(page)).side).toBe(2);
  await tp(page, Math.PI / 2); // s = 3π/2
  await expect(page.locator('#prompt-text')).toContainText('记录路标 · s = 3π/2');
  await tap(page, 'KeyE');
  await expect.poll(async () => (await pose(page)).side).toBe(3);
  await tp(page, Math.PI / 2); // back at the start: s = 2π
  await expect(page.locator('#prompt-text')).toContainText('记录路标 · s = 2π（出发点）');
  await tap(page, 'KeyE');
  await expect.poll(async () => (await st(page)).task).toBe('sphere-loop');

  // --- stage 2: walk one real great circle by hand (Shift+W), then anchor it at the start ring ---
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  const handle = await page.waitForFunction(
    () => {
      const p = window.__beyondEuclid!.pose();
      return p.loop === 1 ? p : null;
    },
    null,
    { timeout: 20000 },
  );
  const atLoop = (await handle.jsonValue()) as { travel: number; toSpawn: number };
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  expect(atLoop.travel).toBeGreaterThan(2 * Math.PI - 0.5);
  expect(atLoop.toSpawn).toBeLessThan(0.25);
  await page.waitForTimeout(500);
  // The visitor coasts a little after releasing the run key: walk back onto the start ring if needed.
  for (let i = 0; i < 24; i++) {
    const p = await pose(page);
    if (Number(p.toSpawn) <= 0.5) break;
    await page.keyboard.down('s');
    await page.waitForTimeout(140);
    await page.keyboard.up('s');
    await page.waitForTimeout(260);
  }
  expect(Number((await pose(page)).toSpawn)).toBeLessThanOrEqual(1.0);
  await expect(page.locator('#prompt-text')).toContainText('放置回路锚');
  await tap(page, 'KeyE');
  await expect.poll(async () => (await st(page)).task).toBe('sphere-choice');
  expect((await pose(page)).anchor).toBe(1);

  // --- stage 3: at the antipode choose the gate that continues the original great circle ---
  // gate 1 pressed far from the antipode is refused with a location hint, not accepted
  await page.keyboard.press('1');
  await expect(page.locator('#toasts')).toContainText('对跖点');
  expect((await st(page)).task).toBe('sphere-choice');
  await tp(page, Math.PI);
  expect(Math.abs(Number((await pose(page)).toAntipode))).toBeLessThan(0.6);
  await page.keyboard.press('2'); // a gate rolled 72° off the great circle
  await expect(page.locator('#toasts')).toContainText('偏离了原大圆');
  expect((await st(page)).task).toBe('sphere-choice');
  await page.keyboard.press('1'); // the great-circle tangent gate
  await expect.poll(async () => (await st(page)).task).toBe('complete');
  await expect(page.locator('#toasts')).toContainText('完成 · 对跖点选路');
  expect(errors).toEqual([]);
});
