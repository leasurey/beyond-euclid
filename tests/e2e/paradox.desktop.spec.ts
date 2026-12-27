import { expect, test } from '@playwright/test';
import { goto, hold, look, pose, seenToasts, st, waitArea, watchErrors, watchToasts } from './helpers';

/**
 * 03 THE PARADOX research side quest. Loops are closed by real key movement through the
 * doorways (Shift+W); the teleport helper only places the observer at a doorway mouth, as
 * in the existing doorway-cycle desktop test. The main line is a campaign fixture.
 */
test('03 research: a two-door loop, a three-room loop and a four-room tour close at the doorway crossings', async ({ page }) => {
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
  await goto(page, 'paradox');
  expect((await st(page)).task).toBe('paradox-pair');

  const place = async (x: number, z: number, yaw: number) => {
    await page.evaluate(([a, b]) => window.__beyondEuclid!.teleport(a, b), [x, z] as const);
    await look(page, yaw);
    await page.waitForTimeout(200);
  };
  /** Stand at a doorway mouth and run through it with real keys. */
  const through = async (x: number, z: number, yaw: number, room: string) => {
    await place(x, z, yaw);
    await hold(page, ['KeyW', 'ShiftLeft'], 900);
    expect((await pose(page)).room).toBe(room);
  };
  const task = (id: string) => expect.poll(async () => (await st(page)).task).toBe(id);

  // --- two-door loop: A.N → B.W (pAB1), then back B.S → A.E (pAB2) ---
  await through(6, 1.2, 0, 'B');
  await through(6, 11.0, Math.PI, 'A');
  await task('paradox-triple');

  // --- three-room loop: A → B → C → A ---
  await through(6, 1.2, 0, 'B');
  await through(6, 1.2, 0, 'C');
  await through(11.0, 6, -Math.PI / 2, 'A');
  await task('paradox-tour');

  // --- four-room tour: A → B → C → D → A, each leg through the north door ---
  await watchToasts(page);
  await through(6, 1.2, 0, 'B');
  await through(6, 1.2, 0, 'C');
  await through(6, 1.2, 0, 'D');
  await through(6, 1.2, 0, 'A');
  await task('paradox-sight');
  // completion feedback was shown (recorded by a MutationObserver: the toast itself is transient)
  await expect.poll(() => seenToasts(page)).toContain('完成 · 四室环游');
  // path record / holonomy of the closed tour, and the aperture-clipped deeper copies
  const end = await pose(page);
  expect(end.loop).toContain('旋转 180.0°');
  expect(end.loop).toContain('非平凡和乐');
  expect(end.clipped).toBe(16);
  expect(end.clipsValid).toBe(1);

  // --- sight inference: stand before the mirror door of C (pCD) and name the room seen through it ---
  await through(6, 1.2, 0, 'B');
  await through(6, 1.2, 0, 'C');
  await place(6, 1.2, 0);
  await expect(page.locator('#prompt-text')).toContainText('透过这扇门看到的是');
  // options in room C are 1 B · 2 D · 3 A; the room behind C's north door is D (option 2)
  await page.keyboard.press('1');
  await expect.poll(() => seenToasts(page)).toContain('不是 B');
  expect((await st(page)).task).toBe('paradox-sight');
  await page.keyboard.press('2');
  await expect.poll(async () => (await st(page)).task).toBe('complete');
  await expect.poll(() => seenToasts(page)).toContain('完成 · 看门识室');
  expect(errors).toEqual([]);
});
