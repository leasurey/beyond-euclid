import { expect, test } from '@playwright/test';
import { pose, setSlider, st, tap, tp, waitArea, watchErrors, watchToasts, seenToasts } from './helpers';

/**
 * 06 THE UNKNOWN — the curvature core. Hub gate 06 stays locked until all five echoes
 * (01 equidistant + the 02–05 chains) are restored; the bench readings come from the live
 * engines and the L slider, and starting the core shows the fold-reopens ending screen.
 */
test('06 curvature core: gate 06 opens after all five echoes, the bench is calibrated and the core starts the ending', async ({ page }) => {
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

  // hub gate 06 is locked while any echo step across 01–05 is still open
  // (stand just beside the gate: the exact gate centre is inside the gate's own collider)
  await tp(page, -27, -15);
  await expect(page.locator('#prompt-text')).toContainText('五枚回声');
  await expect(page.locator('#prompt-text')).toContainText('还剩 14 步');
  await page.keyboard.press('e');
  await page.waitForTimeout(500);
  expect((await st(page)).area).toBe('nexus');

  // campaign fixture: restore the 01–05 echo steps through the normal settlement path
  await page.evaluate(() =>
    (window.__beyondEuclid as unknown as { debugGrant: (ids: string[]) => void }).debugGrant([
      'equidistant',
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
  await watchToasts(page);

  // default L = 1.20: S³ 230° is below 260°, so the bench is refused with the live readings
  expect((await pose(page)).L).toBeCloseTo(1.2, 6);
  await expect(page.locator('#prompt-text')).toContainText('记录曲率三角');
  await tap(page, 'KeyE');
  await expect.poll(async () => await seenToasts(page), { timeout: 8000 }).toContain('S³ 230');
  expect((await st(page)).task).toBe('core-bench');

  // L = 1.60: S³ ≥ 260° and H³ ≤ 137° → recorded
  await setSlider(page, '#uk-L', 1.6);
  const bench = await pose(page);
  expect(bench.sumS).toBeGreaterThanOrEqual(260);
  expect(bench.sumH).toBeLessThanOrEqual(137);
  await tap(page, 'KeyE');
  await task('core-ignite');

  // starting the core shows the research-complete screen
  await expect(page.locator('#prompt-text')).toContainText('启动曲率核心');
  await tap(page, 'KeyE');
  await expect(page.locator('#ending')).toHaveClass(/open/);
  await expect(page.locator('#ending')).toContainText('折界重新开启');
  await expect(page.locator('#ending-stats')).toContainText('已完成的空间试炼');
  await expect.poll(async () => await seenToasts(page), { timeout: 8000 }).toContain('完成 · 曲率核心');
  expect((await st(page)).task).toBe('complete');

  // continue exploring: the ending screen closes and the visitor stays in 06
  await page.click('#ending-continue');
  await expect(page.locator('#ending')).not.toHaveClass(/open/);
  expect((await st(page)).area).toBe('unknown');
  expect(errors).toEqual([]);
});
