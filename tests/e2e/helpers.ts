import { expect, type Page } from '@playwright/test';

/**
 * Shared helpers for the end-to-end tests. They drive the application through
 * real keyboard / pointer events wherever possible, and use the documented
 * `window.__beyondEuclid` debug API only to position the observer or read the
 * engine state (never to write geometry results).
 */

type Api = {
  state(): Record<string, any>;
  pose(): Record<string, any>;
  gotoArea(id: string): Promise<void> | void;
  setLook(yaw: number, pitch: number): void;
  teleport(forward: number, right: number): void;
  press(code: string): void;
  setQuality(q: 'high' | 'low'): void;
  log(): string;
  resetLog(): void;
  rendererInfo(): Record<string, any>;
};

declare global {
  interface Window {
    __beyondEuclid?: Api;
  }
}

export async function boot(page: Page, query = ''): Promise<void> {
  await page.goto('/' + query, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__beyondEuclid, null, { timeout: 30_000 });
  await page.click('#btn-start');
  await waitArea(page, 'nexus');
  await page.waitForTimeout(400);
}

export async function waitArea(page: Page, area: string): Promise<void> {
  await page.waitForFunction(
    (a) => {
      const s = window.__beyondEuclid?.state();
      return !!s && s.area === a && !s.transitioning;
    },
    area,
    { timeout: 120_000 },
  );
  await page.waitForTimeout(450);
}

export const st = (page: Page) => page.evaluate(() => window.__beyondEuclid!.state());
export const pose = (page: Page) => page.evaluate(() => window.__beyondEuclid!.pose());
export const api = (page: Page, fn: (a: Api) => unknown) => page.evaluate(`(${fn.toString()})(window.__beyondEuclid)`);

export const logOf = async (page: Page): Promise<any> => JSON.parse(await page.evaluate(() => window.__beyondEuclid!.log()));

export async function goto(page: Page, area: string): Promise<void> {
  await page.evaluate((a) => {
    void window.__beyondEuclid!.gotoArea(a);
  }, area);
  await waitArea(page, area);
}

export async function look(page: Page, yaw: number, pitch = 0): Promise<void> {
  await page.evaluate(([y, p]) => window.__beyondEuclid!.setLook(y, p), [yaw, pitch] as const);
  await page.waitForTimeout(200);
}

export async function tp(page: Page, forward: number, right = 0): Promise<void> {
  await page.evaluate(([f, r]) => window.__beyondEuclid!.teleport(f, r), [forward, right] as const);
  await page.waitForTimeout(350);
}

/** Hold real keyboard keys for `ms` milliseconds. */
export async function hold(page: Page, keys: string[], ms: number): Promise<void> {
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(ms);
  for (const k of keys) await page.keyboard.up(k);
  await page.waitForTimeout(300);
}

/** Dispatch one keyboard "edge" through the debug API (keydown + consumption). */
export async function tap(page: Page, code: string): Promise<void> {
  await page.evaluate((c) => window.__beyondEuclid!.press(c), code);
  await page.waitForTimeout(350);
}

export async function waitObserving(page: Page, on: boolean): Promise<void> {
  await page.waitForFunction((v) => window.__beyondEuclid!.state().observing === v, on, { timeout: 15_000 });
  await page.waitForTimeout(350);
}

export async function obsText(page: Page): Promise<string> {
  return (await page.locator('#obs-panel').innerText()).replace(/\u00a0/g, ' ');
}

export async function expectObsContains(page: Page, pattern: RegExp): Promise<void> {
  await expect
    .poll(async () => (await page.locator('#obs-panel').innerText()).replace(/\u00a0/g, ' '), { timeout: 20_000 })
    .toMatch(pattern);
}

/** Set the value of a range slider inside the area panel and fire `input`. */
export async function setSlider(page: Page, id: string, value: number): Promise<void> {
  await page.evaluate(
    ([sel, v]) => {
      const el = document.querySelector(sel) as HTMLInputElement | null;
      if (!el) throw new Error('slider not found: ' + sel);
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    [id, value] as const,
  );
  await page.waitForTimeout(450);
}

/**
 * Record every text that appears in the toast stack from now on (toasts live ~3.4 s, so an
 * assertion made after slower steps can miss one that was really shown).
 */
export async function watchToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __seenToasts?: string[] };
    w.__seenToasts = [];
    const el = document.getElementById('toasts');
    if (!el) return;
    new MutationObserver(() => w.__seenToasts!.push(el.textContent ?? '')).observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

export async function seenToasts(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { __seenToasts?: string[] }).__seenToasts?.join(' | ') ?? '');
}

/** Collect console errors and uncaught exceptions for the whole test. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}
