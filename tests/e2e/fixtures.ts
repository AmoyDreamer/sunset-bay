import { test as base, type BrowserContextOptions, type Page } from '@playwright/test';

// The dialogue can be interactive while the previous street is still visible.
// Observe the paused view's own fence. A new sheet must get its own frame,
// including when returning to the same stop. No delay or readback in the game.
type Sheet = HTMLElement & { cameraReady?: () => boolean };
export async function notebookCamera(page: Page) {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const submit = proto.fenceSync;
    proto.fenceSync = function (...args) {
      const fence = submit.call(this, ...args);
      const sheet = document.querySelector<Sheet>('#talk .negative');
      if (fence && sheet && this.canvas === document.getElementById('world'))
        sheet.cameraReady = () =>
          !this.isContextLost() &&
          (!this.isSync(fence) || this.getSyncParameter(fence, this.SYNC_STATUS) === this.SIGNALED);
      return fence;
    };
  });
  return async (name: string) => {
    await page.waitForFunction(() => document.querySelector<Sheet>('#talk .negative')?.cameraReady?.());
    if (process.env.BAY_NOTES_SHOTS) await page.screenshot({ path: 'artifacts/' + name + '.png' });
  };
}

// Each player gets a clean cookie jar, save and language preference.
export const test = base.extend<{ newPlayer: (options: BrowserContextOptions) => Promise<Page> }>({
  newPlayer: async ({ browser }, use) => {
    const pages: Page[] = [];
    try {
      await use(async (options) => {
        const page = await browser.newPage({ serviceWorkers: 'block', ...options });
        pages.push(page);
        return page;
      });
    } finally {
      await Promise.all(pages.map((p) => p.context().close()));
    }
  },
});
