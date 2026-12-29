import assert from 'node:assert/strict';
import { access, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from './fixtures.ts';
import { observeShaders } from '../fixtures/observe-shaders.ts';
import type { Page } from '@playwright/test';

const game = new URL('../../SunsetBay.html', import.meta.url);
const artifacts = new URL('../../artifacts/', import.meta.url);

// Sample the canvas itself. A working HUD over a black game or an empty map
// must fail. Read during animation frames, before WebGL discards its buffer.
async function checkCanvas(page: Page, selector: string, webgl = false) {
  const start = Date.now();
  await page.locator(selector).waitFor({ state: 'visible' });
  await page.waitForFunction(
    ({ selector, webgl }) => {
      const canvas = globalThis.document.querySelector<HTMLCanvasElement>(selector)!;
      if (webgl) {
        const gl = canvas.getContext('webgl2');
        if (!gl || gl.isContextLost()) throw new Error('WebGL 2 context unavailable or lost');
        const error = gl.getError();
        if (error !== gl.NO_ERROR) throw new Error('WebGL draw failed with error ' + error);
        if (gl.drawingBufferWidth < 320 || gl.drawingBufferHeight < 180) {
          throw new Error('WebGL drawing buffer is unexpectedly small');
        }
      }
      const sample = canvas.ownerDocument.createElement('canvas');
      sample.width = 64;
      sample.height = 36;
      const ctx = sample.getContext('2d')!;
      ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
      const { data } = ctx.getImageData(0, 0, sample.width, sample.height);
      const colors = new Set();
      let low = 255;
      let high = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! < 128) continue;
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        const light = (r + 2 * g + b) / 4;
        low = Math.min(low, light);
        high = Math.max(high, light);
        colors.add((r >> 4) * 256 + (g >> 4) * 16 + (b >> 4));
      }
      return colors.size >= 12 && high - low >= 45;
    },
    { selector, webgl },
    // Initial shader compilation and GPU readback run on the CPU in hosted CI.
    { polling: 'raf', timeout: webgl ? 180_000 : 60_000 },
  );
  console.log(`${selector} pixels verified in ${Date.now() - start} ms`);
}

async function exercise(page: Page) {
  await page.addInitScript(observeShaders);
  await page.goto(game.href, { waitUntil: 'domcontentloaded' });
  await page.locator('#hud').waitFor({ state: 'visible', timeout: 150_000 });
  assert.equal(await page.title(), '落日湾');
  assert.deepEqual(await page.locator('.brand').allTextContents(), ['落日湾', '落日湾']);
  assert.equal(await page.locator('#boot').isVisible(), false, 'Loading screen still visible');
  await page.locator('#hud #name').filter({ hasText: '寄给明天' }).waitFor();
  assert.equal(await page.locator('#district').innerText(), '海岸大道');
  assert.match(await page.locator('#speed').innerText(), /^0+$/);
  assert.match(await page.locator('#cash').innerText(), /\$\s*1,250/);
  await checkCanvas(page, '#world', true);
  await checkCanvas(page, '#minimap');
  console.log('Offline HUD, WebGL 2 scene and minimap rendered.');

  await page.keyboard.press('m');
  await page.locator('#menu[open][data-page="map"]').waitFor();
  assert.equal(
    await page.locator('#resume:focus').count(),
    1,
    'Opening the menu must not focus the language selector',
  );
  assert.match(await page.locator('#menu header .eyebrow').innerText(), /^落日湾/);
  assert.equal(await page.locator('#menuTitle').innerText(), '城市地图');
  await checkCanvas(page, '#chart');
  await page.locator('#chart').click();
  await page.locator('#menu').waitFor({ state: 'hidden' });
  await page.locator('#hud #name').filter({ hasText: '自选目的地' }).waitFor();

  await page.keyboard.press('Escape');
  await page.locator('#menu[open][data-page="jobs"] #follow').waitFor();
  await page.locator('#menu [data-open="settings"]').click();
  await page.locator('#menu[open][data-page="settings"] #quality').waitFor();
  assert.equal(await page.locator('#checkUpdate').count(), 0);
  const picker = page.locator('#language');
  const credits = page.locator('.licenses summary');
  assert.equal(await credits.innerText(), '素材来源与许可');
  await credits.click();
  await page.locator('.licenses pre').filter({ hasText: 'SIL OPEN FONT LICENSE' }).waitFor();
  await credits.click();
  assert.equal(await picker.inputValue(), 'auto');
  await picker.selectOption('en');
  assert.equal(await page.title(), 'Sunset Bay');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.deepEqual(await page.locator('.brand').allTextContents(), ['Sunset Bay', 'Sunset Bay']);
  assert.equal(await page.locator('#menu nav [data-open="settings"]').textContent(), 'Settings');
  assert.equal(await credits.innerText(), 'Credits and licenses');
  await credits.click();
  const licenses = await page.locator('.licenses pre').innerText();
  assert.ok(licenses.includes('CC0 1.0') && licenses.includes('MIT License'));
  assert.doesNotMatch(licenses, /\p{Script=Han}/u);
  await credits.click();
  for (const tab of ['jobs', 'map', 'garage', 'social', 'online', 'settings']) {
    await page.locator('#menu nav [data-open="' + tab + '"]').click();
    await page.locator('#menu[open][data-page="' + tab + '"]').waitFor();
    assert.doesNotMatch(await page.locator('#panel').innerText(), /\p{Script=Han}/u, tab);
  }
  await picker.selectOption('auto');
  assert.equal(await page.title(), '落日湾');
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(await page.locator('#menu nav [data-open="settings"]').textContent(), '设置');
  console.log('Offline language switching and all six English menu panels passed.');
  await page.locator('#play').click();
  await page.locator('#menu').waitFor({ state: 'hidden' });
  await page.locator('#hud #objective').waitFor();
  console.log('Map waypoint, pause, settings and resume passed.');

  // Sample every frame while both triggers are held, then explicitly
  // release LT. Waiting for the final gear alone can miss a short reversal.
  const held = await page.evaluate(async () => {
    let polls = 0;
    let blocked = false;
    const idle = { mapping: 'standard', connected: true, index: 0, axes: [0.03, 0], buttons: [] };
    const buttons = Array(8).fill(0);
    buttons[6] = buttons[7] = 1;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => {
        polls++;
        if (blocked) throw new DOMException('Gamepad access denied', 'SecurityError');
        return [idle, null, { mapping: 'standard', connected: true, index: 2, axes: [], buttons }];
      },
    });
    const samples = [];
    for (let i = 0; i < 12; i++) {
      await new Promise((done) => requestAnimationFrame(done));
      samples.push([
        document.querySelector('#gear')!.textContent,
        Number(document.querySelector('#speed')!.textContent),
      ]);
    }
    const tips = () => document.querySelector('#tips')!.textContent;
    const active = tips();
    blocked = true;
    for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
    const fallback = tips();
    // With a slow renderer, instruments can update between animation frames.
    // Start observing before releasing LT and capture speed and gear together.
    // A later read can see a normal upshift while RT is still held.
    const speed = document.querySelector('#speed')!;
    const gear = document.querySelector('#gear')!;
    try {
      const launch = await new Promise<{ kph: number; gear: string | null }>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          const kph = Number(speed.textContent);
          if (!(kph > 1)) return;
          observer.disconnect();
          clearTimeout(timeout);
          resolve({ kph, gear: gear.textContent });
        });
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(new Error('The car never moved after releasing LT'));
        }, 60_000);
        observer.observe(speed, { childList: true, characterData: true, subtree: true });
        blocked = false;
        buttons[6] = 0;
      });
      return { polls, samples, active, fallback, launch };
    } finally {
      Reflect.deleteProperty(navigator, 'getGamepads');
    }
  });
  assert.ok(held.polls > 0, 'Game did not poll the standard gamepad');
  for (const sample of held.samples) assert.deepEqual(sample, ['N', 0], 'Both pedals must hold at rest');
  assert.match(held.active, /RT/);
  assert.match(held.fallback, /WASD/, 'Blocked Gamepad API must restore keyboard prompts');
  assert.ok(held.launch.kph > 1);
  assert.equal(held.launch.gear, '1');
  console.log('Active second pad held both pedals, recovered from denied access and drove on LT release.');

  // The automatic software preset skips shadows. Photo mode restores the saved
  // balanced preset, including the wet road and the car's reflection passes.
  await page.keyboard.press('h');
  await page.locator('#photo').waitFor();
  await checkCanvas(page, '#world', true);
  await page.keyboard.press('h');
  await page.locator('#hud').waitFor();
  await checkCanvas(page, '#world', true);
  const { checked, logReads } = await page.evaluate(() => window.auditShaders());
  assert.ok(checked > 0);
  assert.equal(logReads, 0, 'Packaged driving must not synchronously fetch shader logs');
  console.log(checked, 'live WebGL programs linked.');
  console.log('Shadowed photo and return to driving rendered without WebGL errors.');
}

test('offline HUD, WebGL, menus and input', async ({ newPlayer }) => {
  await access(game);
  const page = await newPlayer({
    viewport: { width: 960, height: 600 },
    // Keep the desktop layout while limiting SwiftShader to 480 × 300 pixels.
    deviceScaleFactor: 0.5,
    offline: true,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(60_000);
  const browserError = new Promise((_, reject) => {
    page.on('pageerror', reject);
    page.on('console', (message) => {
      if (
        message.type() === 'error' ||
        (message.type() === 'warning' &&
          /GL_INVALID_|WebGL: too many errors|THREE\.WebGLShadowMap:/.test(message.text()))
      )
        reject(new Error(message.text()));
    });
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) reject(new Error('Offline package attempted a network request'));
    });
  });
  try {
    await Promise.race([exercise(page), browserError]);
  } catch (error) {
    console.error('Browser check failed:', error);
    try {
      await mkdir(artifacts, { recursive: true });
      const path = fileURLToPath(new URL('browser-smoke.png', artifacts));
      await page.screenshot({ path, timeout: 10_000 });
      console.error('Failure screenshot saved to artifacts/browser-smoke.png');
    } catch (captureError) {
      console.error(
        'Could not capture failure screenshot:',
        captureError instanceof Error ? captureError.message : 'failed',
      );
    }
    throw error;
  }
});
