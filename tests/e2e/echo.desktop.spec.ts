import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import { pose, st, waitArea, watchErrors, watchToasts, seenToasts } from './helpers';

const SHOTS = process.env.E2E_SHOTS ?? 'bohr/qa/e2e';
fs.mkdirSync(SHOTS, { recursive: true });

/**
 * The true geodesic midpoint of 碑·壹 / 碑·贰 is
 *   mid = normalize(ob1 + ob2) = (1.9200850060, 1.0038001126, 0, 1.2958054500),
 * at d = arcosh(mid₀) = 1.2695382403 from the spawn origin.
 * For the real-key approach we start 1.0 m behind it on the horizontal perpendicular-bisector
 * geodesic (so d₁ ≡ d₂ by symmetry), facing the midpoint:
 *   origin → p: yaw 1.6964389047, distance 0.8290191757; local turn at p: -1.7407589168.
 * The observer is 1.0 m from the midpoint — inside the 1.1 m interaction radius but
 * outside the 0.40 pass radius. Every move/interaction after placement is real keyboard.
 */
const APPROACH = { yaw: 1.6964389046818849, dist: 0.8290191756829643, faceYaw: -1.7407589167770627 };
/** Same bisector geodesic, 0.45 m from the midpoint (just outside the 0.40 pass radius). */
const NEAR = { yaw: 1.1504182802, dist: 0.9485340507, faceYaw: -0.9843084164 };

test('entry + free exploration present the Fold as a game: five-echo pitch, chapter card, compact HUD, no echo strip', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30_000 });
  await expect(page.locator('#entry')).toContainText('五枚回声');
  await expect(page.locator('#entry')).toContainText('曲率核心');
  await expect(page.locator('#btn-mission')).toContainText('进入折界');
  await expect(page.locator('.entry-meta')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/echo_entry.png` });

  // record chapter-card shows (the card is intentionally brief and can fade before a slow
  // headless screenshot returns); observe it before starting so no frame is missed
  await page.evaluate(() => {
    const w = window as unknown as { __chapterShown?: string[] };
    w.__chapterShown = [];
    const el = document.getElementById('chapter')!;
    new MutationObserver(() => {
      if (el.classList.contains('show')) w.__chapterShown!.push(el.textContent ?? '');
    }).observe(el, { attributes: true });
  });
  // DOM click avoids Playwright's slow "stable button" wait on the animated entry
  await page.evaluate(() => (document.getElementById('btn-start') as HTMLButtonElement).click());
  await waitArea(page, 'nexus');
  // free exploration keeps the echo strip and status badges out of the HUD
  await expect(page.locator('#echo-row')).toBeHidden();
  const tag = await page.locator('#area-tag').innerText();
  expect(tag).toContain('THE NEXUS');
  expect(tag).not.toContain('已完成');
  expect(tag).not.toContain('曲率 K');
  // a chapter card introduced the space with its epigraph, then receded
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __chapterShown?: string[] }).__chapterShown?.join(' | ') ?? ''), {
    timeout: 8000,
  }).toContain('五枚回声在此沉睡');
  await expect(page.locator('#chapter')).not.toHaveClass(/show/, { timeout: 8000 });
  await expect(page.locator('#objective')).toBeVisible();
  expect(errors).toEqual([]);
});


test('01 echo: real-key midpoint solve — resonance cue, failed attempt, approach, E anchor, HUD + toast', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.goto('/', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30_000 });
  await page.click('#btn-mission');
  await waitArea(page, 'nexus');
  await page.evaluate(() =>
    (window.__beyondEuclid as unknown as { debugGrant: (ids: string[]) => void }).debugGrant([
      'foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report',
    ]),
  );
  // the foyer projector room holds the observer for ~1.45 s while it lifts
  await page.waitForTimeout(1700);
  await page.evaluate(() => void window.__beyondEuclid!.gotoArea('expanding'));
  await waitArea(page, 'expanding');
  expect((await st(page)).task).toBe('equidistant');
  expect((await st(page)).echoes).toBe(0);
  await expect(page.locator('#area-tag')).toContainText('THE EXPANDING');
  await expect(page.locator('#echo-row')).toBeVisible();
  await expect(page.locator('#echo-row .echo-pip')).toHaveCount(5);
  await expect(page.locator('#echo-row .echo-pip').first()).toHaveClass(/active/);
  await expect(page.locator('#objective')).toContainText('测地中点');
  await expect(page.locator('#resonance')).toHaveClass(/visible/);

  // place the observer 1.0 m behind the midpoint on the perpendicular-bisector geodesic, facing it
  await page.evaluate(([y, d, fy]) => {
    window.__beyondEuclid!.setLook(y, 0);
    window.__beyondEuclid!.teleport(d, 0);
    window.__beyondEuclid!.setLook(fy, 0);
  }, [APPROACH.yaw, APPROACH.dist, APPROACH.faceYaw] as const);
  await page.waitForTimeout(600);
  expect((await pose(page)).area).toBe('expanding');
  await expect.poll(async () => (await st(page)).prompt ?? '', { timeout: 8000 }).toContain('锚定测地回声');
  await expect(page.locator('#prompt-text')).toContainText('距中点 1.00');
  const atApproach = await pose(page);
  expect(atApproach.x0).toBeGreaterThan(1.3);
  await expect(page.locator('#resonance')).toHaveAttribute('data-state', 'balanced');
  await expect(page.locator('#resonance')).toContainText('两边等强');
  const barsBefore = await page.evaluate(() => {
    const l = document.getElementById('res-left')!.style.transform;
    const r = document.getElementById('res-right')!.style.transform;
    return { l, r };
  });
  expect(barsBefore.l).toBe(barsBefore.r);
  await page.screenshot({ path: `${SHOTS}/echo_01_before.png` });

  // an early E is a real failed attempt: same distance balance, too far from the midpoint
  await page.keyboard.press('e');
  await expect(page.locator('#toasts')).toContainText('回声尚未重合');
  expect((await st(page)).task).toBe('equidistant');
  expect((await st(page)).echoes).toBe(0);
  await expect(page.locator('#resonance')).toHaveAttribute('data-state', 'balanced');

  // return to the 01 spawn origin (debug placement is relative) and place 0.45 m from the midpoint
  // (still just outside the pass radius), then walk the final stretch with short real W presses.
  await page.evaluate(() => void window.__beyondEuclid!.gotoArea('nexus'));
  await waitArea(page, 'nexus');
  await page.evaluate(() => void window.__beyondEuclid!.gotoArea('expanding'));
  await waitArea(page, 'expanding');
  await page.evaluate(([y, d, fy]) => {
    window.__beyondEuclid!.setLook(y, 0);
    window.__beyondEuclid!.teleport(d, 0);
    window.__beyondEuclid!.setLook(fy, 0);
  }, [NEAR.yaw, NEAR.dist, NEAR.faceYaw] as const);
  await page.waitForTimeout(600);
  await expect(page.locator('#prompt-text')).toContainText('距中点 0.45');
  await expect(page.locator('#resonance')).toHaveAttribute('data-state', 'balanced');
  for (let step = 0; step < 8; step++) {
    const prev = (await st(page)).prompt ?? '';
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(40);
    await page.keyboard.up('KeyW');
    await page.waitForFunction((p) => window.__beyondEuclid!.state().prompt !== p, prev, { timeout: 4000 }).catch(() => undefined);
    const now = (await st(page)).prompt ?? '';
    if (now.includes('回声重合')) break;
  }
  await expect(page.locator('#prompt-text')).toContainText('回声重合');
  await expect(page.locator('#resonance')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#resonance')).toContainText('中点重合');
  await expect(page.locator('#prompt-text')).toContainText('回声重合');
  const atMid = await pose(page);
  expect(atMid.area).toBe('expanding');
  await page.screenshot({ path: `${SHOTS}/echo_01_ready.png` });

  await watchToasts(page);
  await page.keyboard.press('e');
  await expect.poll(async () => (await st(page)).task, { timeout: 8000 }).toBe('beam');
  expect((await st(page)).echoes).toBe(1);
  await expect.poll(async () => await seenToasts(page), { timeout: 8000 }).toContain('回声已稳定 · 测地回声');
  await expect.poll(async () => await seenToasts(page), { timeout: 8000 }).toContain('1 / 5');
  await expect(page.locator('#echo-row .echo-pip').first()).toHaveClass(/done/);
  await expect(page.locator('#echo-row .echo-pip').nth(1)).toHaveClass(/active/);
  await expect(page.locator('#resonance')).not.toHaveClass(/visible/);
  await expect(page.locator('#objective')).toContainText('测地线束');
  await page.screenshot({ path: `${SHOTS}/echo_01_done.png` });

  // echo state is persisted to the save
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('beyond-euclid.save.v2') ?? '{}'));
  expect(JSON.stringify(saved)).toContain('equidistant');
  expect(errors).toEqual([]);
});
