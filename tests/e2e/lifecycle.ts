import { expect } from '@playwright/test';
import { database } from '../fixtures/room-db.ts';
import { test } from './fixtures.ts';
import { fresh } from '../../modules/simulation/sim.ts';
import { lanternSave } from '../../modules/simulation/lantern.ts';

interface Counters {
  frames: number;
  intervals: number;
  audio: number;
  graphics: number;
}
declare global {
  interface Window {
    bayCounters: () => Counters;
  }
}

// Install observers in a clean browser realm. The production page never exposes test hooks.
function monitor() {
  const frames = new Set<number>(),
    intervals = new Set<number>();
  let audio = 0,
    graphics = 0;
  const raf = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => {
    const id = raf((time) => {
      frames.delete(id);
      fn(time);
    });
    frames.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    frames.delete(id);
    cancel(id);
  };
  window.setInterval = new Proxy(window.setInterval, {
    apply(fn, self, args) {
      const id = Reflect.apply(fn, self, args);
      intervals.add(id);
      return id;
    },
  });
  window.clearInterval = new Proxy(window.clearInterval, {
    apply(fn, self, args) {
      intervals.delete(args[0]);
      return Reflect.apply(fn, self, args);
    },
  });
  window.AudioContext = new Proxy(AudioContext, {
    construct(fn, args) {
      audio++;
      return Reflect.construct(fn, args);
    },
  });
  const seen = new WeakSet<WebGL2RenderingContext>();
  const canvas = HTMLCanvasElement.prototype;
  canvas.getContext = new Proxy(canvas.getContext, {
    apply(fn, self, args) {
      const context = Reflect.apply(fn, self, args);
      if (context instanceof WebGL2RenderingContext && !seen.has(context)) {
        graphics++;
        seen.add(context);
      }
      return context;
    },
  });
  window.bayCounters = () => ({ frames: frames.size, intervals: intervals.size, audio, graphics });
}

test('ten join, leave and reload cycles release the heartbeat, timers and seats', async ({ newPlayer }) => {
  const page = await newPlayer({
    viewport: { width: 880, height: 540 },
    deviceScaleFactor: 0.4,
    locale: 'en-US',
  });
  const origin = 'https://cycle.invalid';
  const { default: worker } = await import(new URL('../../dist/server/index.js', import.meta.url).href);
  const env = { DB: database() };
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  let leaves = 0;
  await page.addInitScript(monitor);
  await page.context().route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) {
      errors.push('unexpected origin');
      return route.abort();
    }
    const body = req.postData();
    const response: Response = await worker.fetch(
      new Request(req.url(), { method: req.method(), headers: req.headers(), body }),
      env,
    );
    const data = Buffer.from(await response.arrayBuffer());
    if (body && JSON.parse(body).t === 'leave' && JSON.parse(data.toString()).left === true) leaves++;
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: data,
    });
  });
  const cdp = await page.context().newCDPSession(page);
  async function listeners() {
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'window' });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId! });
    await cdp.send('Runtime.releaseObject', { objectId: result.objectId! });
    return listeners.map((l) => l.type).sort();
  }
  await page.goto(origin);
  const journal = lanternSave({ trail: ['desk', 'port'] });
  await page.evaluate((save) => localStorage.setItem('sunset-bay-v1', JSON.stringify(save)), {
    ...fresh(),
    story: { chapter: 1, active: false, paid: 1, ending: 0, badges: [] },
    lantern: journal,
  });
  await page.reload();
  await page.locator('#hud').waitFor();
  await page.keyboard.press('l');
  await page.locator('#netCode').fill('ABCDEF');
  await page.locator('#netJoin').click();
  await expect(page.locator('.net-status')).toContainText(
    'The room is full or closed, or the invite code is invalid.',
  );
  await page.locator('#menu nav [data-open=jobs]').click();
  await expect(page.locator('#notes-airport')).toBeVisible();
  await expect(page.locator('#notes-towers')).toBeVisible();
  await page.locator('#resume').click();
  for (let i = 1; i <= 10; i++) {
    await page.locator('#hud').waitFor({ timeout: 120000 });
    await page.keyboard.press('l');
    await page.locator('#netName').fill('Test');
    const before = await page.evaluate(() => window.bayCounters());
    const prior = await listeners();
    expect(before.frames).toBe(1);
    expect(before.graphics).toBeGreaterThanOrEqual(1);
    const heartbeat = page.waitForEvent('worker');
    await page.locator('#netCreate').click();
    const active = await heartbeat;
    const closed = active.waitForEvent('close');
    await page.locator('#netLeave').click();
    await page.locator('#netCreate').waitFor();
    await closed;
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sunset-bay-v1')!).lantern)).toEqual(
      journal,
    );
    await expect.poll(() => leaves).toBe(i);
    expect(page.workers()).toHaveLength(0);
    expect(await listeners()).toEqual(prior);
    const after = await page.evaluate(() => window.bayCounters());
    expect(after.audio).toBeLessThanOrEqual(1);
    expect(after).toMatchObject({ frames: 1, graphics: before.graphics, intervals: before.intervals });
    expect(
      env.DB.prepare('SELECT COUNT(*) AS n FROM bay_players').bind().all<{ n: number }>().results[0]?.n,
    ).toBe(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await page.locator('#hud').waitFor({ timeout: 120000 });
  expect(page.workers()).toHaveLength(0);
  expect(errors).toEqual([]);
});
