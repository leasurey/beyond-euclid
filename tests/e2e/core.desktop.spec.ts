import { expect, test } from '@playwright/test';
import { pose, setSlider, st, tap, tp, waitArea, watchErrors } from './helpers';

/**
 * 06 THE UNKNOWN — the geometric core (final research). The hub gate 06 stays locked until
 * the 02–05 research tasks are archived; the bench readings come from the live engines and
 * the L slider, and starting the core shows the research-complete screen.
 */
test('06 geometric core: gate 06 opens after 02–05 research, the bench is calibrated and the core starts with the ending screen', async ({ page }) => {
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
  await expect.poll(async () => (await st(page)).task, { timeout: 10_000 }).toBe('complete');
  // the foyer projector room keeps the observer inside its boundaries for ~1.45 s while it lifts
  await page.waitForTimeout(1700);

  // hub gate 06 is locked while any 02–05 research step is open
  // (stand just beside the gate: the exact gate centre is inside the gate's own collider)
  await tp(page, -27, -15);
  await expect(page.locator('#prompt-text')).toContainText('先在 02–05 区完成研究任务');
  await page.keyboard.press('e');
  await page.waitForTimeout(500);
  expect((await st(page)).area).toBe('nexus');

  // campaign fixture: archive the 02–05 research steps through the normal settlement path
  await page.evaluate(() =>
    (window.__beyondEuclid as unknown as { debugGrant: (ids: string[]) => void }).debugGrant([
      'sphere-route', 'sphere-loop', 'sphere-choice',
      'paradox-pair', 'paradox-triple', 'paradox-tour', 'paradox-sight',
      'beyond-tetra', 'beyond-trunc', 'beyond-hex',
      'unbound-turn', 'unbound-return', 'unbound-closure',
    ]),
  );
  await tp(page, -27, -15);
  await expect(page.locator('#prompt-text')).toContainText('06 · THE UNKNOWN');
  await page.keyboard.press('e');
  await waitArea(page, 'unknown');
  expect((await st(page)).task).toBe('core-bench');

  // stand beside the central console (observer placement only)
  await tp(page, 0, 3.0);
  const task = (id: string) => expect.poll(async () => (await st(page)).task).toBe(id);

  // default L = 1.20: S³ 230° is below 260°, so the bench is refused with the live readings
  expect((await pose(page)).L).toBeCloseTo(1.2, 6);
  await expect(page.locator('#prompt-text')).toContainText('记录曲率三角');
  await tap(page, 'KeyE');
  await expect(page.locator('#toasts')).toContainText('S³ 230');
  expect((await st(page)).task).toBe('core-bench');

  // L = 1.60: S³ ≥ 260° and H³ ≤ 137° → recorded
  await setSlider(page, '#uk-L', 1.6);
  const bench = await pose(page);
  expect(bench.sumS).toBeGreaterThanOrEqual(260);
  expect(bench.sumH).toBeLessThanOrEqual(137);
  await tap(page, 'KeyE');
  await task('core-ignite');

  // starting the core shows the research-complete screen
  await expect(page.locator('#prompt-text')).toContainText('启动几何核心');
  await tap(page, 'KeyE');
  await expect(page.locator('#ending')).toHaveClass(/open/);
  await expect(page.locator('#ending')).toContainText('几何核心已启动');
  await expect(page.locator('#ending-stats')).toContainText('已归档研究任务');
  await expect(page.locator('#toasts')).toContainText('完成 · 几何核心 · 启动');
  expect((await st(page)).task).toBe('complete');

  // continue exploring: the ending screen closes and the visitor stays in 06
  await page.click('#ending-continue');
  await expect(page.locator('#ending')).not.toHaveClass(/open/);
  expect((await st(page)).area).toBe('unknown');
  expect(errors).toEqual([]);
});
