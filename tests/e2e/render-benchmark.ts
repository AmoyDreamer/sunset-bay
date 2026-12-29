/* global window, document, KeyboardEvent */
// Compare two trusted local builds. The replay advances the same simulation
// clock per frame. Only real wall-clock times are used for performance.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Scene, Object3D } from 'three';
import { test } from './fixtures.ts';
import { rendererClass } from '../../apps/game/render/renderBudget.ts';
import { median } from '../fixtures/performance.ts';

interface Frame {
  ready: number;
  firstDialMs: number;
  firstSteerMs: number;
  workP95: number;
  minUpdates: number;
  maxUpdates: number;
  readings: [number, string][];
  times: number[];
  still: string;
  road: string;
  error: number;
  lost: boolean;
  size: number[];
  gpu: string;
}
declare global {
  interface Window {
    bayResult: Frame;
  }
}
test('replay driving and compare frame intervals and rendered pixels', async ({ browser, newPlayer }) => {
  const builds: Record<string, URL> = { candidate: new URL('../../SunsetBay.html', import.meta.url) };
  if (process.env.BAY_BASELINE) builds.baseline = pathToFileURL(resolve(process.env.BAY_BASELINE));
  const output = fileURLToPath(new URL('../../artifacts/render/', import.meta.url));
  const scenes = [
    { name: 'sunset', quality: 1, night: false, weather: 1 },
    { name: 'rain', quality: 2, night: true, weather: 2 },
    { name: 'dry', quality: 0, night: false, weather: 0 },
  ];
  const rounds = Number(process.env.BAY_ROUNDS ?? 3);
  assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 10);
  await mkdir(output, { recursive: true });
  const results: (Omit<Frame, 'times' | 'still' | 'road'> & {
    label: string;
    scene: string;
    round: number;
    fps: number;
    p95: number;
    worstMs: number;
    intervals: number[];
    luma: number[];
  })[] = [];
  async function measure(label: string, scene: (typeof scenes)[number], round: number) {
    const page = await newPlayer({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      offline: true,
      locale: 'zh-CN',
      serviceWorkers: 'block',
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (
        m.type() === 'error' ||
        (m.type() === 'warning' && /GL_INVALID_|WebGL: too many errors|THREE\./.test(m.text()))
      )
        errors.push(m.text());
    });
    try {
      await page.addInitScript(({ quality, night, weather }) => {
        let seed = 516;
        Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
        localStorage.setItem(
          'sunset-bay-v1',
          JSON.stringify({
            cash: 1250,
            owned: [true, false, false],
            selected: 0,
            colors: [0, 2, 1],
            records: {},
            tapes: [],
            quality,
            audio: false,
            radio: 0,
            night,
            weather,
          }),
        );
        // Count full outdoor traversals, including those in auxiliary
        // passes. Read the rendered wheel angle without a WebGL readback.
        const tools = new EventTarget();
        Object.assign(window, { __THREE_DEVTOOLS__: tools });
        let updates = 0,
          wheel: Object3D | null | undefined;
        tools.addEventListener('observe', (e) => {
          const scene = (e as CustomEvent<Scene>).detail;
          if (!scene.isScene) return;
          const update = scene.updateMatrixWorld.bind(scene);
          scene.updateMatrixWorld = (force) => {
            if (scene.userData.road) {
              updates++;
              wheel ??= scene.getObjectByName('front tire')?.parent?.parent;
            }
            update(force);
          };
        });
        const raf = window.requestAnimationFrame.bind(window);
        const input = (code: string, down: boolean) =>
          window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
        const canvas = () => document.querySelector<HTMLCanvasElement>('#world')!;
        const work: number[] = [],
          times: number[] = [],
          readings: [number, string][] = [];
        let index = 0,
          ready: number,
          key = 0,
          firstDialMs = -1,
          turn = 0,
          firstSteerMs = -1,
          minUpdates = Infinity,
          maxUpdates = 0,
          still: string;
        window.requestAnimationFrame = (draw) =>
          raf((ts) => {
            if (!document.querySelector<HTMLElement>('#boot')?.hidden) return draw(ts);
            const frame = index++;
            if (frame === 0) ready = performance.now();
            if (frame === 48) {
              key = performance.now();
              input('KeyW', true);
            }
            if (frame === 115) turn = performance.now();
            if (frame === 115 || frame === 126) input('KeyD', frame === 115);
            if (frame === 182) {
              input('KeyW', false);
              input('KeyS', true);
            }
            if (frame === 220) input('KeyS', false);
            updates = 0;
            const started = performance.now();
            draw(1000 + (frame * 1000) / 60);
            if (frame === 16) still = canvas().toDataURL();
            if (frame >= 48 && frame <= 228) {
              const submitted = performance.now();
              times.push(submitted);
              work.push(submitted - started);
              minUpdates = Math.min(minUpdates, updates);
              maxUpdates = Math.max(maxUpdates, updates);
              if (turn && firstSteerMs < 0 && wheel && wheel.rotation.y < -0.001)
                firstSteerMs = submitted - turn;
              if (firstDialMs < 0 && Number(document.querySelector('#speed')!.textContent) > 0)
                firstDialMs = submitted - key;
              if ((frame - 48) % 15 === 0)
                readings.push([
                  Number(document.querySelector('#speed')!.textContent),
                  document.querySelector('#gear')!.textContent,
                ]);
            }
            if (frame === 228) {
              const gl = canvas().getContext('webgl2')!;
              const info = gl.getExtension('WEBGL_debug_renderer_info');
              window.bayResult = {
                ready,
                firstDialMs,
                firstSteerMs,
                minUpdates,
                maxUpdates,
                workP95: work.sort((a, b) => a - b)[Math.ceil(work.length * 0.95) - 1]!,
                readings,
                times,
                still,
                road: canvas().toDataURL(),
                error: gl.getError(),
                lost: gl.isContextLost(),
                size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
                gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '',
              };
            }
          });
      }, scene);
      await page.goto(builds[label]!.href);
      await page.waitForFunction(() => window.bayResult !== undefined, undefined, {
        polling: 100,
        timeout: 180000,
      });
      const { times, still, road, ...metrics } = await page.evaluate(async () => {
        // Decode only after all timings are captured. Compare display luma, not
        // individual pixels at shadow edges or in moving reflections.
        async function meanLuma(data: string) {
          const img = document.createElement('img');
          img.src = data;
          await img.decode();
          const buffer = document.createElement('canvas');
          buffer.width = img.width;
          buffer.height = img.height;
          const ctx = buffer.getContext('2d')!;
          ctx.drawImage(img, 0, 0);
          const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
          let sum = 0;
          for (let i = 0; i < pixels.length; i += 4)
            sum += 0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]!;
          return sum / (img.width * img.height);
        }
        const frame = window.bayResult;
        return { ...frame, luma: [await meanLuma(frame.still), await meanLuma(frame.road)] };
      });
      assert.ok(errors.length === 0, errors[0]);
      assert.ok(!metrics.lost && metrics.error === 0, 'WebGL context or draw error');
      assert.ok(
        rendererClass(metrics.gpu) === 'hardware',
        'Hardware benchmark requires an identifiable accelerated renderer',
      );
      assert.ok(metrics.firstDialMs >= 0 && metrics.firstSteerMs >= 0);
      if (label === 'candidate') {
        assert.equal(metrics.minUpdates, 1, 'Missing outdoor matrix update');
        assert.equal(metrics.maxUpdates, 1, 'Repeated outdoor matrix update');
      }
      if (scene.quality > 0)
        assert.deepEqual(metrics.size, [1280, 720], 'Shadow preset unavailable. Check GPU acceleration.');
      assert.ok(
        metrics.readings.some(([speed]) => speed > 10),
        'Car never accelerated',
      );
      for (const [view, data] of Object.entries({ still, road })) {
        const png = Buffer.from(data.split(',')[1]!, 'base64');
        assert.ok(png.length > 40000, 'Unexpectedly empty image');
        if (round === 1)
          await writeFile(resolve(output, label + '-' + scene.name + '-' + view + '.png'), png);
      }
      const intervals = times.slice(1).map((t, i) => t - times[i]!);
      const sorted = [...intervals].sort((a, b) => a - b);
      const fps = (intervals.length * 1000) / (times.at(-1)! - times[0]!);
      const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1]!;
      const row = {
        label,
        scene: scene.name,
        round,
        ...metrics,
        fps,
        p95,
        worstMs: sorted.at(-1)!,
        intervals,
      };
      const other = results.find((r) => r.scene === row.scene && r.round === round);
      results.push(row);
      await writeFile(
        resolve(output, 'results.json'),
        JSON.stringify({ chrome: browser.version(), results }, null, 2),
      );
      if (other) {
        assert.equal(row.gpu, other.gpu, 'Renderer changed between runs');
        assert.deepEqual(row.size, other.size, 'Rendering resolutions differ');
        assert.deepEqual(row.readings, other.readings, 'Speed or gear changed during the replay');
        assert.ok(
          row.luma.every((v, i) => Math.abs(v - other.luma[i]!) <= 5),
          scene.name + ' mean luma changed by more than 5/255. Review both captures.',
        );
      }
      console.log(
        label,
        scene.name,
        round,
        metrics.size.join('x'),
        Math.round(metrics.ready) + ' ms to HUD',
        fps.toFixed(1) + ' FPS',
        p95.toFixed(1) + ' ms p95',
        row.worstMs.toFixed(1) + ' ms worst',
        metrics.firstDialMs.toFixed(1) + ' ms to moving dial',
        metrics.firstSteerMs.toFixed(1) + ' ms to steering submission',
        metrics.workP95.toFixed(1) + ' ms callback p95',
      );
    } finally {
      await page.close();
    }
  }
  for (let round = 1; round <= rounds; round++) {
    const order = Object.keys(builds);
    if (round % 2 === 1) order.reverse();
    for (const scene of scenes) for (const label of order) await measure(label, scene, round);
  }
  if (builds.baseline && rounds >= 5) {
    for (const scene of scenes)
      for (const key of ['p95', 'ready'] as const) {
        const midpoint = (label: string) => {
          const values = results
            .filter((row) => row.label === label && row.scene === scene.name)
            .map((row) => row[key]);
          return median(values);
        };
        const budget = key === 'p95' ? 1.05 : 1.1;
        assert.ok(
          midpoint('candidate') <= midpoint('baseline') * budget,
          scene.name + ' ' + key + ' exceeded its regression budget',
        );
      }
  }
});
