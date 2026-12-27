import { expect, test } from '@playwright/test';
import { goto, pose, setSlider, st, tap, tp, waitArea, watchErrors, watchToasts, seenToasts } from './helpers';

/**
 * 04 THE BEYOND research side quest: stop the auto-rotation, move the 4D rotation and the
 * slice offset through the exhibit sliders, and record each named section at the section plinth.
 * The main line is a campaign fixture; the slider inputs and E presses act on the live world.
 */
test('04 research: cut a tetrahedron, a truncated tetrahedron and a hexagonal prism and record each at the exhibit', async ({ page }) => {
  test.setTimeout(180000);
  const errors = watchErrors(page);
  await page.goto('/');
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  await page.evaluate(() =>
    (window.__beyondEuclid as unknown as { debugGrant: (ids: string[]) => void }).debugGrant([
      'foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report',
    ]),
  );
  await goto(page, 'beyond');
  expect((await st(page)).task).toBe('beyond-tetra');

  // stop the automatic 4D rotation
  await tap(page, 'KeyR');
  expect((await pose(page)).auto).toBe(0);
  await watchToasts(page);

  // stand in front of the section exhibit (debug teleport only positions the observer)
  await tp(page, 3.7, 1.6);
  const record = async () => {
    await expect(page.locator('#prompt-text')).toContainText('记录当前截形');
    await tap(page, 'KeyE');
  };
  const task = (id: string) => expect.poll(async () => (await st(page)).task).toBe(id);

  // axis-aligned and through the centre the slice is a cube type: refused, naming the current shape
  await setSlider(page, '#fd-ax', 0);
  await setSlider(page, '#fd-ay', 0);
  await setSlider(page, '#fd-az', 0);
  await setSlider(page, '#fd-c', 0);
  expect((await pose(page)).sliceBase).toBe('平行六面体');
  await record();
  await expect.poll(async () => await seenToasts(page), { timeout: 8000 }).toContain('还不是「四面体」');
  expect((await st(page)).task).toBe('beyond-tetra');

  // the diagonal orientation; moving c inward walks the corner → centre family
  await setSlider(page, '#fd-ax', 132);
  await setSlider(page, '#fd-ay', 36);
  await setSlider(page, '#fd-az', 30);

  // c = 1.40 → tetrahedron
  await setSlider(page, '#fd-c', 1.4);
  expect((await pose(page)).sliceBase).toBe('四面体');
  await record();
  await task('beyond-trunc');

  // c = 0.40 → truncated tetrahedron
  await setSlider(page, '#fd-c', 0.4);
  expect((await pose(page)).sliceBase).toBe('截角四面体');
  await record();
  await task('beyond-hex');

  // c = 0.00 → hexagonal prism
  await setSlider(page, '#fd-c', 0);
  expect((await pose(page)).sliceBase).toBe('六棱柱');
  await record();
  await expect.poll(async () => (await st(page)).task).toBe('complete');
  await expect.poll(async () => await seenToasts(page), { timeout: 8000 }).toContain('完成 · 截面 · 六棱柱');
  expect(errors).toEqual([]);
});
