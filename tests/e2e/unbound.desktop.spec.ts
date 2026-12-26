import { expect, test } from '@playwright/test';
import { goto, hold, look, pose, st, waitArea, watchErrors } from './helpers';

/**
 * 05 THE UNBOUND research side quest: cross the twisted doorway with real key movement.
 * The teleport only places the observer at the doorway mouth (as in the existing
 * four-laps desktop test); the crossing, the 90° frame rotation and the lap count are live.
 * The main line is a campaign fixture.
 */
test('05 research: one twisted-door crossing gives a 90° carried turn, three more laps close the frame', async ({ page }) => {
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
  await goto(page, 'unbound');
  expect((await st(page)).task).toBe('unbound-turn');

  const cross = async () => {
    await page.evaluate(() => window.__beyondEuclid!.teleport(2.5, 27.35));
    await look(page, Math.PI, 0);
    await hold(page, ['KeyW', 'ShiftLeft'], 650);
  };

  // lap 1 → carried arrow turned 90°
  await cross();
  expect((await pose(page)).laps).toBe(1);
  await expect.poll(async () => (await st(page)).task).toBe('unbound-closure');
  await expect(page.locator('#toasts')).toContainText('完成 · 扭转门 · 90°');

  // lap 2 (180°) and lap 3 (270°) are still short of closure
  await cross();
  expect((await pose(page)).laps).toBe(2);
  expect((await st(page)).task).toBe('unbound-closure');
  await cross();
  expect((await pose(page)).laps).toBe(3);
  expect((await st(page)).task).toBe('unbound-closure');

  // lap 4 → the carried frame is back to its initial direction
  await cross();
  const end = await pose(page);
  expect(end.laps).toBe(4);
  expect(end.arrowX).toBeCloseTo(1, 5);
  expect(end.arrowY).toBeCloseTo(0, 5);
  expect(end.arrowZ).toBeCloseTo(0, 5);
  await expect.poll(async () => (await st(page)).task).toBe('complete');
  await expect(page.locator('#toasts')).toContainText('完成 · 和乐闭合');
  expect(errors).toEqual([]);
});
