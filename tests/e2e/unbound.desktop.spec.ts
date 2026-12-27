import { expect, test } from '@playwright/test';
import { goto, hold, look, pose, seenToasts, st, waitArea, watchErrors, watchToasts } from './helpers';

/**
 * 05 THE UNBOUND research side quest: cross the twisted doorway with real key movement.
 * The teleport only places the observer at the doorway mouth (as in the existing
 * four-laps desktop test); the crossing, the 90° frame rotation and the lap count are live.
 * The main line is a campaign fixture.
 *
 * The walker keeps crossing until each stage is recorded instead of asserting an exact lap
 * count per hold: under heavy machine load a key release can be processed late and a hold
 * may cover two crossings, which the task logic handles (order = laps mod 4).
 */
test('05 research: one twisted-door crossing gives a 90° carried turn, further laps close the frame', async ({ page }) => {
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
  await watchToasts(page);

  const cross = async () => {
    await page.evaluate(() => window.__beyondEuclid!.teleport(2.5, 27.35));
    await look(page, Math.PI, 0);
    await hold(page, ['KeyW', 'ShiftLeft'], 650);
  };
  const task = (id: string) => expect.poll(async () => (await st(page)).task).toBe(id);

  // first crossing: carried arrow turned 90° (odd order: 1 or 3 laps)
  await cross();
  await task('unbound-return');
  await expect.poll(() => seenToasts(page)).toContain('完成 · 扭转门 · 90°');

  // route back: walk through the twisted doorway from the other side (reverse crossing, −90°)
  await page.evaluate(() => window.__beyondEuclid!.teleport(2.5, 0.6));
  await look(page, 0, 0);
  await hold(page, ['KeyW', 'ShiftLeft'], 650);
  await task('unbound-closure');

  // keep crossing the twisted doorway until the loop closes in the frame bundle (laps ≡ 0 mod 4, angle 0°)
  for (let i = 0; i < 14 && (await st(page)).task !== 'complete'; i++) await cross();
  await task('complete');
  await expect.poll(() => seenToasts(page)).toContain('完成 · 和乐闭合');
  const end = await pose(page);
  // the closure was accepted at the crossing where laps ≡ 0 (mod 4) and angle 0°; a hold that
  // straddles two crossings can leave one more lap in the counter afterwards
  expect(Math.abs(end.laps)).toBeGreaterThanOrEqual(4);
  // the carried arrow is a unit horizontal vector at every stage (Rz twists never tilt it)
  expect(Math.hypot(end.arrowX, end.arrowY)).toBeCloseTo(1, 5);
  expect(end.arrowZ).toBeCloseTo(0, 5);
  expect(errors).toEqual([]);
});
