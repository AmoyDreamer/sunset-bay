type Feedback = { weakMagnitude: number; strongMagnitude: number; duration: number };
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as pad from '../../apps/game/input/pad.ts';

test('dual rumble takes priority, sends one command per impact and resets the original device', async () => {
  const calls: ([boolean, string, Feedback?] | string)[] = [];
  const motor = {
    effects: ['dual-rumble', 'trigger-rumble'],
    playEffect(type: string, options: Feedback) {
      calls.push([this === motor, type, options]);
      return Promise.resolve('complete');
    },
    reset() {
      calls.push([this === motor, 'reset']);
    },
  };
  const device = {
    vibrationActuator: motor,
    hapticActuators: [{ pulse: () => calls.push('duplicate') }],
  };
  await pad.rumble(device, 0.5);
  assert.equal(calls.length, 1);
  assert.ok(Array.isArray(calls[0]));
  const [bound, type, effect] = calls[0];
  assert.ok(effect);
  assert.ok(bound);
  assert.equal(type, 'dual-rumble');
  assert.equal(effect.duration, 105);
  assert.ok(effect.strongMagnitude > 0 && effect.weakMagnitude > 0);
  await pad.stopRumble(device);
  assert.deepEqual(calls.slice(1), [[true, 'reset']]);
});

test('single-motor and legacy devices use pulse and stop with zero strength and duration', async () => {
  const calls: ([number, number, boolean] | string)[] = [];
  const motor = {
    pulse(value: number, ms: number) {
      calls.push([value, ms, this === motor]);
      return Promise.resolve(true);
    },
  };
  for (const device of [
    { vibrationActuator: motor },
    { hapticActuators: [null, {}, motor, motor] },
    {
      vibrationActuator: { effects: ['trigger-rumble'], playEffect: () => calls.push('unsupported') },
      hapticActuators: [motor],
    },
  ]) {
    calls.length = 0;
    await pad.rumble(device, 0.1);
    await pad.rumble(device, 1);
    assert.equal(calls.length, 2);
    const [soft, hard] = calls;
    assert.ok(Array.isArray(soft) && Array.isArray(hard));
    assert.ok(soft[0] > 0 && soft[0] < hard[0] && hard[0] <= 1);
    assert.ok(soft[1] > 0 && soft[1] < hard[1] && hard[1] <= 200);
    await pad.stopRumble(device);
    assert.deepEqual(calls[2], [0, 0, true]);
  }
});

test('direct actuators clamp strength and dual motors without reset stop at zero amplitude', async () => {
  const calls: Feedback[] = [];
  const motor = { playEffect: (_: string, options: Feedback) => calls.push(options) };
  for (const level of [-1, 0, NaN, Infinity, '1', undefined]) await pad.rumble(motor, level!);
  assert.equal(calls.length, 0);
  await pad.rumble(motor, 5);
  await pad.rumble(motor, 1);
  assert.deepEqual(calls[0], calls[1]);
  await pad.stopRumble(motor);
  assert.equal(calls[2]!.weakMagnitude, 0);
  assert.equal(calls[2]!.strongMagnitude, 0);
  assert.equal(calls[2]!.duration, 0);
});

test('a late failure after preemption, rejection or pause cannot restart rumble', async () => {
  for (const result of ['preempted', 'rejected']) {
    const pending = Promise.withResolvers();
    const calls: string[] = [];
    const motor = {
      playEffect() {
        calls.push('play');
        return pending.promise;
      },
      pulse: () => calls.push('duplicate'),
      reset: () => calls.push('stop'),
    };
    const device = { vibrationActuator: motor };
    const play = pad.rumble(device, 1);
    await pad.stopRumble(device);
    if (result === 'preempted') pending.resolve(result);
    else pending.reject(new Error('denied'));
    await play;
    assert.deepEqual(calls, ['play', 'stop']);
  }
});

test('missing or disconnected devices and read or command errors do not interrupt play', async () => {
  const fail = () => {
    throw new Error('unplugged');
  };
  const reject = () => Promise.reject(new Error('blocked'));
  let started = false;
  for (const device of [
    undefined,
    {},
    { connected: false, vibrationActuator: { playEffect: () => (started = true), reset: fail } },
    {
      get vibrationActuator() {
        return fail();
      },
    },
    {
      get playEffect() {
        return fail();
      },
    },
    { playEffect: fail, reset: reject },
    { pulse: reject, reset: fail },
  ]) {
    await pad.rumble(device!, 1);
    await pad.stopRumble(device!);
  }
  assert.equal(started, false);
});

test('diagnostics match the game output channel and distinguish rejection from acknowledgment', async () => {
  const dual = { vibrationActuator: { playEffect: () => Promise.reject(new Error('denied')) } };
  const pulse = { hapticActuators: [{ pulse: () => Promise.resolve(false) }] };
  assert.equal(pad.vibrationMode(dual), 'dual-rumble');
  assert.equal(pad.vibrationMode(pulse), 'pulse');
  assert.equal(pad.vibrationMode({}), '');
  assert.equal(await pad.rumble(dual, 1), false);
  assert.equal(await pad.rumble(pulse, 1), false);
  assert.equal(await pad.rumble({ playEffect: () => Promise.resolve('complete') }, 1), true);
  assert.equal(await pad.rumble({ playEffect: () => Promise.resolve('preempted') }, 1), false);
});
