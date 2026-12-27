import { expect, test } from '@playwright/test';
import { pose, st, tp, waitArea, watchErrors } from './helpers';

test('research foyer: walk to the console, resume, then unlock gate 01 only at the terminal', async ({ page }) => {
  const errors = watchErrors(page);
  // An exploration shortcut must not skip the research entry sequence.
  await page.goto('/?quality=low&area=expanding');
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  expect((await st(page)).task).toBe('foyer');
  const start = await pose(page);
  const prompt = page.locator('#prompt-text');
  await page.keyboard.down('w');
  try {
    await expect(prompt).toContainText('启动前厅控制台');
  } finally {
    await page.keyboard.up('w');
  }
  expect((await pose(page)).z).toBeLessThan(start.z - 1);
  await page.keyboard.press('e');
  await expect.poll(async () => (await st(page)).task).toBe('sync');

  await page.reload();
  await page.click('#btn-continue');
  await waitArea(page, 'nexus');
  expect((await st(page)).task).toBe('sync');
  expect((await pose(page)).z).toBeLessThan(start.z - 1);

  await tp(page, 0, -28);
  await expect(prompt).toContainText(/锁定.*01.*终端/);
  await page.keyboard.press('e');
  await expect(page.locator('#toasts')).toContainText('终端');
  expect(await st(page)).toMatchObject({ area: 'nexus', transitioning: false, task: 'sync' });

  await tp(page, 0, 5);
  await expect(prompt).toContainText('启动中央终端');
  await page.keyboard.press('e');
  await expect.poll(async () => (await st(page)).task).toBe('triangulate');
  await tp(page, 0, -28);
  await expect(prompt).toContainText('进入 01 · THE EXPANDING');
  await tp(page, 26, -15);
  await expect(prompt).toContainText(/锁定.*02.*归返之境/);
  expect(errors).toEqual([]);
});
