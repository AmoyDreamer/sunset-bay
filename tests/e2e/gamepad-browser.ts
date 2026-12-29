declare global {
  interface Window {
    probe: { calls: [string, number?][]; pads: unknown[]; blocked?: boolean };
  }
}
/* global document, window */
// Exercise the offline tester with browser Gamepad-shaped objects. No physical
// actuator can be reached: the substitute is installed before the page script.
import assert from 'node:assert/strict';
import { test } from './fixtures.ts';

test('gamepad selection, motors, permissions and focus', async ({ newPlayer }) => {
  const page = await newPlayer({ offline: true, viewport: { width: 390, height: 844 } });
  const errors: string[] = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push('unexpected network request');
  });
  await page.addInitScript(() => {
    const calls: [string, number?][] = [];
    const standard = (index: number) => ({
      index,
      connected: true,
      mapping: 'standard',
      axes: [],
      buttons: [],
    });
    const dual = {
      ...standard(1),
      buttons: { 6: { value: 0.52 }, 7: { value: 1 }, 9: { pressed: true } },
      axes: [-1, 0, 0.16],
      vibrationActuator: {
        playEffect: (name: string, effect: { duration: number }) => calls.push([name, effect.duration]),
        reset: () => calls.push(['reset']),
      },
    };
    const pulse = {
      ...standard(2),
      hapticActuators: [{ pulse: (_: number, ms: number) => calls.push(['pulse', ms]) }],
    };
    const probe: Window['probe'] = {
      calls,
      pads: [null, dual, pulse, { ...standard(3), mapping: '' }, standard(4)],
    };
    window.probe = probe;
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        if (probe.blocked) throw new DOMException('Denied', 'SecurityError');
        return probe.pads;
      },
    });
  });
  await page.goto(new URL('../../artifacts/gamepad-check.html', import.meta.url).href);
  const status = (key: string) => page.locator('#state[data-state="' + key + '"]').waitFor();
  const disabled = () => page.locator('#heavy').isDisabled();
  const calls = () => page.evaluate(() => window.probe.calls);
  await status('ready');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.equal(await page.locator('#brake').textContent(), '0.50');
  assert.equal(await page.locator('#gas').textContent(), '1.00');
  assert.equal(await page.locator('#steer').textContent(), '-1.00');
  assert.equal(await page.locator('#look').textContent(), '0.00');
  assert.equal(await page.locator('#pause').getAttribute('data-active'), 'true');
  assert.deepEqual(await calls(), []);
  await page.click('#light');
  await page.click('#heavy');
  await page.selectOption('#device', '2');
  await page.click('#heavy');
  await page.click('#stop');
  assert.deepEqual(await calls(), [
    ['dual-rumble', 69],
    ['dual-rumble', 165],
    ['reset'],
    ['pulse', 165],
    ['pulse', 0],
  ]);
  await page.selectOption('#device', '3');
  await status('unsupported');
  assert.ok(await disabled());
  await page.selectOption('#device', '4');
  await status('ready');
  assert.ok(await disabled());
  await page.selectOption('#device', '1');
  await page.click('#heavy');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await status('paused');
  assert.deepEqual((await calls()).at(-1), ['reset']);
  assert.ok(await disabled());
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await status('ready');
  await page.evaluate(() => {
    (
      window.probe.pads[1] as { vibrationActuator: { playEffect: () => unknown } }
    ).vibrationActuator.playEffect = () => Promise.reject(new Error('blocked'));
  });
  await page.click('#heavy');
  await page.locator('#feedback[data-action="failed"]').waitFor();
  await page.evaluate(() => {
    window.probe.blocked = true;
  });
  await status('blocked');
  assert.ok(await disabled());
  assert.equal(await page.locator('#gas').textContent(), '0.00');
  await page.evaluate(() => {
    Object.assign(window.probe, { blocked: false, pads: [] });
  });
  await status('empty');
  assert.ok(await disabled());
  assert.deepEqual(errors, []);
  console.log('Offline gamepad check: input, motor routing, focus, disconnect and permissions passed.');
});
