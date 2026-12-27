import { expect, test, type Page } from '@playwright/test';
import { pose, st, waitArea, watchErrors } from './helpers';

/** Keep the ordinary keys held until the live interface gives its cue. No
 * debug movement, pose writes, localStorage edits or simulated puzzle events. */
async function walk(page: Page, key: string, until: () => boolean) {
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(until, undefined, { timeout: 25000 });
  } finally {
    await page.keyboard.up(key);
  }
  await page.waitForTimeout(380);
}

test('infinite corridor: walk from the foyer through the survey and file the report using only player controls', async ({ page }) => {
  test.setTimeout(260000);
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1024, height: 600 });
  const shot = async (name: string) => {
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/research-${name}.png` });
  };
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(420);
  };
  const task = async (id: string) => expect.poll(async () => (await st(page)).task).toBe(id);
  const prompt = page.locator('#prompt-text');
  const orient = page.locator('#orient');
  await page.goto('/?quality=low');
  await shot('menu');
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  await shot('foyer');
  await walk(page, 'w', () => window.__beyondEuclid!.state().prompt?.includes('前厅控制台'));
  await press('e');
  await task('sync');
  await walk(page, 'w', () => window.__beyondEuclid!.state().prompt?.includes('启动中央终端'));
  await press('e');
  await task('triangulate');
  await shot('hub');
  // Walk around the raised central plinth. The north gate is straight ahead.
  await walk(page, 'd', () => window.__beyondEuclid!.pose().x > 4);
  await walk(page, 'w', () => window.__beyondEuclid!.pose().z < -26);
  await walk(page, 'a', () => window.__beyondEuclid!.pose().x < 1);
  await expect(prompt).toContainText('01 · THE EXPANDING');
  await press('e');
  await waitArea(page, 'expanding');
  await expect(page.locator('#signals b')).toHaveText(['2.95', '3.85', '1.95']);
  await press('3');
  await press('2');
  await expect(page.locator('#toasts')).toContainText('顺序错误');
  expect((await st(page)).signals).toBe(0);
  await press('3');
  await page.reload();
  await page.click('#btn-continue');
  await waitArea(page, 'expanding');
  await expect(page.locator('#signals [aria-pressed=true]')).toContainText('岚');
  await shot('signals');
  await press('1');
  await press('2');
  await task('bridge');
  await press('e');
  await task('bridge');
  await expect(prompt).toContainText('偏离连线');
  await press('q');
  await expect(orient).toContainText('正前方');
  await shot('bridge');
  await walk(page, 'w', () => document.querySelector('#orient')!.textContent!.includes('沿线'));
  await expect(orient).toContainText('沿线去潮');
  await press('q');
  await walk(page, 'w', () => window.__beyondEuclid!.state().prompt?.includes('已对齐'));
  await expect(prompt).toContainText('已对齐');
  await press('e');
  await task('calibrate');
  await press('q');
  await expect(orient).toContainText('校准环');
  await shot('ring');
  await walk(page, 'w', () => window.__beyondEuclid!.state().prompt?.includes('环内'));
  await expect(prompt).toContainText('回望起点');
  await press('e');
  await task('calibrate');
  await press('q');
  await expect(prompt).toContainText('已瞄准');
  await shot('echo');
  expect((await pose(page)).recenters).toBeGreaterThan(2);
  await press('e');
  await task('report');
  await walk(page, 'w', () => window.__beyondEuclid!.state().prompt?.includes('返回枢纽'));
  await press('e');
  await waitArea(page, 'nexus');
  await walk(page, 'w', () => window.__beyondEuclid!.state().prompt?.includes('提交双曲测距报告'));
  await press('e');
  await task('complete');
  await page.reload();
  await page.click('#btn-continue');
  await waitArea(page, 'nexus');
  await task('complete');
  await press('e');
  await page.click('button[data-category=experiment]');
  await expect(page.locator('#record-list')).toContainText('岚、潮、星');
  await shot('report');
  expect(errors).toEqual([]);
});
