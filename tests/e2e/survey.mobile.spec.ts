import { expect, test, type Page } from '@playwright/test';
import { pose, st, tp, waitArea, watchErrors } from './helpers';

const landscape = [{ width: 780, height: 360 }, { width: 640, height: 320 }];

async function checkHud(page: Page, meter: '#signals' | '#orient'): Promise<void> {
  const parts = [meter, '#prompt', '#toasts', '#joy', '#btn-interact', '#btn-observe', '#btn-log', '#btn-pause', '#objective'];
  const issues = await page.evaluate((selectors) => {
    const errors: string[] = [];
    const boxes = selectors.map((selector) => {
      const el = document.querySelector(selector)!;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(el).visibility === 'hidden') errors.push(`${selector} hidden`);
      if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight) {
        errors.push(`${selector} outside ${innerWidth}×${innerHeight}`);
      }
      return { selector, rect };
    });
    for (const [i, { selector, rect }] of boxes.entries()) {
      for (const other of boxes.slice(i + 1)) {
        const b = other.rect;
        if (rect.left < b.right && rect.right > b.left && rect.top < b.bottom && rect.bottom > b.top) {
          errors.push(`${selector} overlaps ${other.selector}`);
        }
      }
    }
    return errors;
  }, parts);
  expect(issues, `${meter} at ${page.viewportSize()?.width}px`).toEqual([]);
}

test('mobile survey: tap the three signals, recover from a wrong choice and orient without moving', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize(landscape[0]);
  await page.goto('/?touch=1&quality=low');
  await page.tap('#btn-mission');
  await waitArea(page, 'nexus');
  await tp(page, 0, 16.5);
  await expect(page.locator('#prompt-text')).toContainText('启动前厅控制台');
  await page.tap('#btn-interact');
  await expect.poll(async () => (await st(page)).task).toBe('sync');
  // The foyer physically blocks access until its opening animation finishes.
  await expect.poll(async () => {
    await tp(page, 0, 5);
    return (await st(page)).prompt;
  }).toContain('启动研究终端');
  await page.tap('#btn-interact');
  await expect.poll(async () => (await st(page)).task).toBe('triangulate');
  await tp(page, 0, -28);
  await page.tap('#btn-interact');
  await waitArea(page, 'expanding');

  const signal = (name: string) => page.locator('#signals button').filter({ hasText: name });
  const choose = async (name: string, count: number) => {
    await signal(name).tap();
    await expect(page.locator('#signals [aria-pressed="true"]')).toHaveCount(count);
    await page.waitForTimeout(350); // 300 ms instrument cooldown after the input frame
  };
  await expect(signal('岚').locator('b')).toHaveText('1.95');
  await expect(signal('潮').locator('b')).toHaveText('2.95');
  await expect(signal('星').locator('b')).toHaveText('3.85');
  await choose('岚', 1);
  await checkHud(page, '#signals');
  await page.setViewportSize(landscape[1]);
  await choose('星', 0);
  await expect(page.locator('#toasts')).toContainText('已复位');
  expect(await st(page)).toMatchObject({ task: 'triangulate', signals: 0 });
  await checkHud(page, '#signals');
  await choose('岚', 1);
  await choose('潮', 2);
  await signal('星').tap();
  await expect.poll(async () => (await st(page)).task).toBe('bridge');
  await expect(page.locator('#signals')).toBeHidden();
  await expect(page.locator('#orient')).toContainText('蓝线');
  await expect(page.locator('#orient span')).toHaveText(/转.*°/);
  await checkHud(page, '#orient');
  const origin = await pose(page);
  await page.tap('#orient');
  await expect(page.locator('#orient span')).toHaveText('正前方');
  expect((await pose(page)).travel).toBe(origin.travel);
  await page.setViewportSize(landscape[0]);
  await checkHud(page, '#orient');
  expect(errors).toEqual([]);
});
