import { notebookCamera, test } from './fixtures.ts';
import { expect, type Page } from '@playwright/test';
import type { SessionSave } from '../../apps/game/state.ts';
import { lanternSave, routes } from '../../modules/simulation/lantern.ts';
import { fresh } from '../../modules/simulation/sim.ts';

const options = { locale: 'en-US', viewport: { width: 850, height: 560 }, deviceScaleFactor: 0.45 };
const url = new URL('../../SunsetBay.html', import.meta.url);
const read = (p: Page) => p.evaluate(() => JSON.parse(localStorage.getItem('sunset-bay-v1')!) as SessionSave);
async function ready(p: Page) {
  await p.locator('#hud').waitFor({ state: 'visible' });
}
async function counter(p: Page, expected: RegExp) {
  await p.keyboard.press('f');
  await p.locator('#mini').waitFor({ state: 'hidden' });
  await p.keyboard.down('w');
  try {
    await p.locator('#context').filter({ hasText: expected }).waitFor();
  } finally {
    await p.keyboard.up('w');
  }
  await p.keyboard.press('f');
}
for (const drive of [false, true])
  test(
    (drive ? 'park then walk' : 'walk') + ' to reception from the coast without travel',
    async ({ newPlayer }) => {
      const p = await newPlayer({ ...options, offline: true });
      p.setDefaultTimeout(30000);
      await p.goto(url.href, { waitUntil: 'domcontentloaded' });
      await ready(p);
      await expect(p.locator('#detail')).toContainText('Follow gold');
      if (drive) {
        // A slow parking approach avoids overshooting the doorway between software frames.
        await p.evaluate(() => {
          let stopping = false;
          Object.defineProperty(navigator, 'getGamepads', {
            configurable: true,
            value: () => {
              const buttons = Array(17).fill(0);
              const speed = Number(document.querySelector('#speed')!.textContent);
              const distance = parseFloat(document.querySelector('#bearing b')!.textContent!);
              if (distance <= 17) stopping = true;
              if (stopping) buttons[1] = 1;
              else if (speed < 9) buttons[7] = 0.4;
              return [
                { id: 'test', mapping: 'standard', connected: true, index: 0, axes: [0, 0, 0, 0], buttons },
              ];
            },
          });
        });
        await p.waitForFunction(() => Number(document.querySelector('#speed')!.textContent) > 3);
        await p.waitForFunction(
          () =>
            Number(document.querySelector('#speed')!.textContent) === 0 &&
            parseFloat(document.querySelector('#bearing b')!.textContent!) <= 17,
        );
      }
      await p.keyboard.press('f');
      await p.locator('#foot').waitFor({ state: 'attached' });
      await expect(p.locator('#detail')).toContainText('Walk');
      // The car faces north. Use only the distance on the HUD and a standard
      // controller to walk the diagonal from the left door to the entrance.
      const range = parseFloat((await p.locator('#bearing b').textContent()) || '');
      console.log('Walking distance', range);
      expect(range).toBeGreaterThan(12);
      const dx = 4 - 1.73 + 11.55;
      const dz = drive ? Math.sqrt(Math.max(0, range * range - dx * dx)) : 10;
      await p.evaluate(
        ([x, z]) => {
          const axes = [x, z, 0, 0],
            buttons = Array(17).fill(0);
          Object.defineProperty(navigator, 'getGamepads', {
            configurable: true,
            value: () => [{ id: 'test', index: 0, mapping: 'standard', connected: true, axes, buttons }],
          });
        },
        [-dx / range, -dz / range],
      );
      await p.locator('#context').filter({ hasText: 'Enter' }).waitFor();
      await p.evaluate(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [] }));
      await counter(p, /Ask the clerk/);
      const greeting = await p.locator('#sentence').innerText();
      console.log('arrival', drive, range, greeting);
      expect(greeting).toMatch(drive ? /engine/i : /strides/);
      for (let i = 0; i < 5; i++) await p.locator('#answers .primary').click();
      expect((await read(p)).story.chapter).toBe(1);
    },
  );

async function standardPad(p: Page, lantern = lanternSave()) {
  await p.addInitScript(
    (save) => {
      localStorage.setItem('sunset-bay-v1', JSON.stringify(save));
      const axes = [0, 0, 0, 0],
        buttons = Array(17).fill(0);
      const pad = { id: 'dock', index: 0, connected: true, mapping: 'standard', axes, buttons };
      // Advance an input only once the game has sampled it, even on SwiftShader.
      let sampled: (() => void) | undefined;
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => {
          sampled?.();
          sampled = undefined;
          return [pad];
        },
      });
      Object.assign(window, {
        samplePad: (button: number, x: number, z: number) =>
          new Promise<void>((resolve) => {
            buttons.fill(0);
            if (button >= 0) buttons[button] = 1;
            axes[0] = x;
            axes[1] = z;
            sampled = resolve;
          }),
      });
    },
    { ...fresh(), story: { chapter: 1, active: false, paid: 1, ending: 0, badges: [] }, lantern },
  );
  const sample = (button = -1, x = 0, z = 0) =>
    p.evaluate(
      ([b, h, v]) =>
        (window as unknown as { samplePad: (b: number, h: number, v: number) => Promise<void> }).samplePad(
          b,
          h,
          v,
        ),
      [button, x, z] as const,
    );
  async function tap(button = 2, x = 0, z = 0) {
    await sample(button, x, z);
    await sample();
  }
  async function choose(id: string, menu = false) {
    const target = p.locator('#' + id);
    await target.waitFor();
    for (let i = 0; i < 24 && !(await target.evaluate((el) => el === document.activeElement)); i++)
      await tap(-1, menu ? 0 : 1, menu ? 1 : 0);
    await expect(target).toBeFocused();
    await tap();
  }
  const prompt = (text: string) => p.locator('#context').filter({ hasText: text }).waitFor();
  await p.goto(url.href, { waitUntil: 'domcontentloaded' });
  await ready(p);
  await sample();
  return { sample, tap, choose, prompt };
}
test('a standard controller alone can compare messages, cancel and inspect the dock', async ({
  newPlayer,
}) => {
  const p = await newPlayer({ ...options, offline: true });
  const { sample, tap, choose, prompt } = await standardPad(p);
  await tap(9);
  await choose('notes-go-desk', true);
  await prompt('Enter');
  await tap();
  await p.locator('#mini').waitFor({ state: 'hidden' });
  await sample(-1, 0, -1);
  await prompt('Listen');
  await sample();
  await tap();
  await choose('case-compare');
  await choose('case-rain');
  await choose('case-hear');
  await choose('case-match');
  await choose('case-close');
  await tap(9);
  await choose('notes-go-port', true);
  await tap();
  await prompt('Examine');
  await tap();
  await choose('case-chart');
  await tap(9);
  expect((await read(p)).lantern?.trail).toEqual(['desk']);
  await tap();
  await choose('case-booth07');
  await choose('case-airport');
  expect((await read(p)).lantern?.trail).toEqual(['desk', 'port']);
});

test('a standard controller can cancel a replacement, confirm it and replay the reply', async ({
  newPlayer,
}) => {
  const p = await newPlayer({ ...options, offline: true });
  const before = lanternSave({ trail: routes[1].slice(0, 5), reply: 'porch' });
  const { sample, tap, choose, prompt } = await standardPad(p, before);
  await tap(9);
  await choose('notes-go-answer', true);
  await prompt('Enter');
  await tap();
  await p.locator('#mini').waitFor({ state: 'hidden' });
  await sample(-1, 0, -1);
  await prompt('Examine');
  await sample();
  for (const confirm of [false, true]) {
    await tap();
    await choose('case-crew');
    await choose('case-message');
    expect((await read(p)).lantern).toEqual(before);
    if (!confirm) {
      await tap(9);
      await prompt('Examine');
    } else {
      await choose('case-confirm');
      await choose('case-close');
    }
  }
  await prompt('Revisit');
  await tap();
  await choose('case-again');
  await expect(p.locator('#sentence')).toContainText('Tonight');
  await choose('case-close');
  expect((await read(p)).lantern).toEqual({ ...before, trail: routes[1], reply: 'message' });
});

// Observe browser-owned resources before the client loads. Do not attach
// listeners to removed buttons or keep references to game objects.
function observe() {
  let listeners = 0,
    targets = 0,
    voices = 0,
    peak = 0,
    count = 0;
  const pending = new Set<number>(),
    loops = new Set<number>();
  for (const obj of [window, document]) {
    obj.addEventListener = new Proxy(obj.addEventListener, {
      apply(fn, self, args) {
        listeners++;
        return Reflect.apply(fn, self, args);
      },
    });
    obj.removeEventListener = new Proxy(obj.removeEventListener, {
      apply(fn, self, args) {
        listeners--;
        return Reflect.apply(fn, self, args);
      },
    });
  }
  const gl = WebGL2RenderingContext.prototype;
  gl.createFramebuffer = new Proxy(gl.createFramebuffer, {
    apply(fn, self, args) {
      targets++;
      return Reflect.apply(fn, self, args);
    },
  });
  gl.deleteFramebuffer = new Proxy(gl.deleteFramebuffer, {
    apply(fn, self, args) {
      if (args[0]) targets--;
      return Reflect.apply(fn, self, args);
    },
  });
  const a = AudioContext.prototype;
  a.createOscillator = new Proxy(a.createOscillator, {
    apply(fn, self, args) {
      const node = Reflect.apply(fn, self, args) as OscillatorNode;
      voices++;
      node.addEventListener('ended', () => voices--, { once: true });
      return node;
    },
  });
  window.setInterval = new Proxy(window.setInterval, {
    apply(fn, self, args) {
      const id = Reflect.apply(fn, self, args);
      loops.add(id);
      return id;
    },
  });
  window.clearInterval = new Proxy(window.clearInterval, {
    apply(fn, self, args) {
      loops.delete(args[0]);
      return Reflect.apply(fn, self, args);
    },
  });
  window.setTimeout = new Proxy(window.setTimeout, {
    apply(fn, self, args) {
      const cb = args[0];
      if (typeof cb !== 'function') return Reflect.apply(fn, self, args);
      const id = Reflect.apply(fn, self, [
        (...values: unknown[]) => {
          pending.delete(id);
          return cb(...values);
        },
        ...args.slice(1),
      ]);
      pending.add(id);
      return id;
    },
  });
  window.clearTimeout = new Proxy(window.clearTimeout, {
    apply(fn, self, args) {
      pending.delete(args[0]);
      return Reflect.apply(fn, self, args);
    },
  });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      peak = Math.max(peak, e.duration);
      count++;
    }
  }).observe({ type: 'longtask' });
  Object.assign(window, {
    sampleNotes() {
      const snapshot = {
        listeners,
        targets,
        voices,
        frames: document.querySelectorAll('.negative').length,
        loops: loops.size,
        pending: pending.size,
        count,
        peak,
      };
      peak = count = 0;
      return snapshot;
    },
  });
}
test('ten notebook visits release temporary UI, audio and render targets', async ({ newPlayer }) => {
  const p = await newPlayer({ ...options, offline: true });
  await p.addInitScript(observe);
  const sample = () =>
    p.evaluate(() => (window as unknown as { sampleNotes: () => Record<string, number> }).sampleNotes());
  await p.goto(url.href, { waitUntil: 'domcontentloaded' });
  await ready(p);
  console.log('Before route', await sample());
  await p.keyboard.press('j');
  await p.locator('#follow').click();
  await counter(p, /Ask the clerk/);
  for (let i = 0; i < 5; i++) await p.locator('#answers .primary').click();
  await p.locator('#context').filter({ hasText: 'Listen' }).waitFor();
  await p.keyboard.press('f');
  await p.locator('#case-accept').click();
  await p.locator('#case-compare').click();
  await p.locator('#case-match').click();
  await p.locator('#case-close').click();
  console.log('Hotel and navigation', await sample());
  await p.keyboard.press('j');
  await p.locator('#notes-go-port').click();
  await p.keyboard.press('f');
  await p.locator('#context').filter({ hasText: 'Examine' }).waitFor();
  await p.keyboard.press('f');
  await p.locator('#case-booth07').click();
  await p.locator('#case-towers').click();
  await p.keyboard.press('j');
  await p.locator('#notes-go-towers').click();
  await p.keyboard.press('f');
  await p.locator('#context').filter({ hasText: 'Examine' }).waitFor();
  // Sample while paused in the same menu so the render clock has settled.
  async function settled() {
    await p.keyboard.press('j');
    await p.locator('#follow').waitFor();
    // Let the finite sound envelopes finish before counting active oscillators.
    await p.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    const result = await sample();
    await p.locator('#resume').click();
    return result;
  }
  const before = await settled();
  console.log('At towers', before);
  let warm = before;
  for (let i = 1; i <= 10; i++) {
    await p.keyboard.press('f');
    await p.locator('#case-frame').click();
    await p.locator('#case-align').click();
    await p.keyboard.press('Escape');
    await p.locator('#talk').waitFor({ state: 'hidden' });
    if (i === 1 || i === 10) {
      const current = await settled();
      console.log('Tower visits', i, current);
      if (i === 1) warm = current;
      else {
        for (const key of ['listeners', 'targets', 'voices', 'loops', 'pending'])
          expect(current[key]!, key).toBeLessThanOrEqual(warm[key]!);
        expect(current.frames).toBe(0);
      }
    }
  }
  expect((await read(p)).lantern?.trail).toEqual(['desk', 'port']);
});

test('field signs, accepted help and local room suspension work offline', async ({ newPlayer }) => {
  const p = await newPlayer({ ...options, offline: true });
  p.setDefaultTimeout(30000);
  const camera = await notebookCamera(p);
  const errors: string[] = [];
  p.on('pageerror', (error) => errors.push(error.name));
  await p.goto(url.href, { waitUntil: 'domcontentloaded' });
  await ready(p);
  const press = (key: string) => p.keyboard.press(key);
  const hit = (id: string) => p.locator('#' + id).click();
  async function visit(id: 'wind' | 'echo') {
    await press('j');
    await hit('notes-go-' + id);
    await press('f');
    await p
      .locator('#context')
      .filter({ hasText: id === 'wind' ? 'Homeward Lights' : 'Canyon Echoes' })
      .waitFor();
    await press('f');
    await camera(id);
  }
  await press('n');
  await visit('wind');
  await hit('case-accept');
  await press('Escape');
  expect((await read(p)).lantern?.accepted).toBe('wind');
  await press('n');
  await press('l');
  expect(await p.locator('#netMode').inputValue()).toBe('tabs');
  await hit('netCreate');
  await p.locator('#netLeave').waitFor();
  await p.locator('#menu nav [data-open=jobs]').click();
  await expect(p.locator('#notes-go-wind')).toHaveCount(0);
  await p.locator('#menu nav [data-open=online]').click();
  await hit('netLeave');
  await p.locator('#netCreate').waitFor();
  await hit('resume');
  expect((await read(p)).lantern?.accepted).toBe('wind');
  await visit('wind');
  await hit('case-east0');
  await hit('case-east1');
  await hit('case-close');
  await press('f');
  await p.locator('#dial').waitFor({ state: 'visible' });
  await visit('echo');
  await hit('case-accept');
  await hit('case-west');
  await hit('case-west');
  await hit('case-focus');
  await hit('case-close');
  expect((await read(p)).lantern?.seen).toEqual(['wind', 'echo']);
  expect(errors).toEqual([]);
});
