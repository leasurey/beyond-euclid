import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

/** Prefer system Edge/Chrome on this machine; Playwright's bundled browser is not downloaded. */
const candidates = [
  process.env.EDGE_PATH,
  process.env.CHROME_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter((p): p is string => !!p);
const executablePath = candidates.find((p) => fs.existsSync(p));

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:4173/';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: 'bohr/qa/e2e-report.json' }],
    ['html', { outputFolder: 'bohr/qa/playwright-report', open: 'never' }],
  ],
  use: {
    baseURL,
    headless: true,
    launchOptions: {
      executablePath,
      // Real GPU when available (ANGLE + D3D11), software rasteriser as fallback.
      args: [
        '--ignore-gpu-blocklist',
        '--enable-gpu',
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--enable-unsafe-swiftshader',
        '--disable-frame-rate-limit',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    viewport: { width: 1280, height: 720 },
    screenshot: 'only-on-failure',
    video: 'off',
    trace: 'off',
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort',
        url: 'http://127.0.0.1:4173/',
        reuseExistingServer: true,
        timeout: 60_000,
      },
  projects: [
    {
      name: 'desktop-chromium',
      testMatch: /desktop\.spec\.ts/,
    },
    {
      name: 'mobile-chromium',
      testMatch: /mobile\.spec\.ts/,
      use: {
        viewport: { width: 844, height: 390 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 2,
      },
    },
  ],
});
