import { defineConfig } from '@playwright/test';
const software = [
  '--enable-webgl',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
];
const foreground = {
  launchOptions: {
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--mute-audio',
    ],
  },
};
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  retries: 0,
  timeout: 360_000,
  forbidOnly: true,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}),
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    serviceWorkers: 'block',
  },
  projects: [
    ...['lifecycle', 'development'].map((name) => ({
      name,
      timeout: name === 'lifecycle' ? 600_000 : 360_000,
      testMatch: '**/' + name + '.ts',
      use: {
        launchOptions: { args: software },
        locale: 'en-US',
        deviceScaleFactor: 0.4,
        viewport: { width: 880, height: 540 },
      },
    })),
    {
      name: 'offline',
      testMatch: ['**/browser-smoke.ts', '**/lantern.ts', '**/first-hour.ts'],
      use: { launchOptions: { args: software } },
    },
    { name: 'gamepad', testMatch: '**/gamepad-browser.ts' },
    {
      name: 'field',
      testMatch: '**/field-browser.ts',
      grepInvert: /@hardware\b/,
      use: { launchOptions: { args: software } },
    },
    {
      name: 'webkit',
      testMatch: ['**/browser-room.ts', '**/chapter-order.ts', '**/updates.ts'],
      use: { browserName: 'webkit', channel: '' },
    },
    ...['lan', 'worker', 'fallback'].map((name) => ({
      name,
      testMatch:
        name === 'worker'
          ? ['**/browser-room.ts', '**/chapter-order.ts', '**/updates.ts']
          : name === 'fallback'
            ? ['**/browser-room.ts', '**/chapter-start.ts']
            : '**/browser-room.ts',
      use: { launchOptions: { args: software } },
    })),
    ...['solo', 'six', 'software-check'].map((name) => ({
      name,
      testMatch: '**/software-benchmark.ts',
      timeout: name === 'software-check' ? 360000 : 1800000,
      use: { launchOptions: { args: [...software, '--disable-backgrounding-occluded-windows'] } },
    })),
    { name: 'endurance', testMatch: '**/endurance.ts', use: foreground },
    { name: 'field-hardware', testMatch: '**/field-browser.ts', grep: /@hardware\b/, use: foreground },
    { name: 'render', testMatch: '**/render-benchmark.ts', timeout: 1_200_000 },
  ],
});
