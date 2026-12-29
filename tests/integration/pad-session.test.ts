import type { PadDevice } from '../../apps/game/input/pad.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPadInput } from '../../apps/game/input/padInput.ts';

function device(
  index: number,
  buttons: Record<number, number | { value?: number; pressed?: boolean }> = {},
  axes: number[] = [],
) {
  return {
    ...({} as { vibrationActuator?: NonNullable<PadDevice['vibrationActuator']> }),
    index,
    mapping: 'standard',
    connected: true,
    buttons,
    axes,
  };
}

test('idle pads never block the second pad and only the current driver gets impact feedback', () => {
  const actions: string[] = [];
  const first = device(0, {}, [0.08]);
  const second = device(2, { 7: { value: 1, pressed: true } });
  for (const pad of [first, second]) {
    pad.vibrationActuator = {
      playEffect() {
        actions.push('hit' + pad.index);
      },
      reset() {
        actions.push('stop' + pad.index);
      },
    };
  }
  const source = { getGamepads: () => [first, null, second] };
  const input = createPadInput();
  assert.equal(input.poll(source)!.gas, 1);
  input.hit(0.5);
  second.buttons = {};
  input.poll(source);
  assert.equal(input.device, second);
  first.axes = [-1];
  assert.equal(input.poll(source)!.steer, -1);
  input.hit(1);
  input.poll(null);
  assert.deepEqual(actions, ['hit2', 'stop2', 'hit0', 'stop0']);
});

test('fresh snapshots and competing input keep the driver in control until disconnection', () => {
  const input = createPadInput();
  const pads = [device(0), device(1, { 7: 1 })];
  const source = { getGamepads: () => structuredClone(pads) };
  assert.equal(input.poll(source)!.gas, 1);
  pads[0]!.buttons = { 6: 1 };
  assert.equal(input.poll(source)!.gas, 1);
  pads[1]!.connected = false;
  const pad = input.poll(source);
  assert.equal(pad!.gas, 0);
  assert.equal(pad!.brake, 1);
});

test('blur, disconnect or denied access clears input and a held Start cannot toggle pause twice', () => {
  const input = createPadInput();
  const pad = device(1, { 9: 1, 7: 0.6 });
  const source = { getGamepads: () => [pad] };
  for (const gap of [
    null,
    {},
    { getGamepads: () => [] },
    {
      getGamepads() {
        throw new Error('denied');
      },
    },
  ]) {
    pad.buttons[9] = 0;
    input.poll(source);
    pad.buttons[9] = 1;
    input.poll(source);
    assert.ok(input.edge('pause'));
    assert.equal(input.poll(gap), null);
    assert.equal(input.device, null);
    assert.ok(!input.edge('pause'));
    assert.ok(input.poll(source)!.gas > 0);
    assert.ok(!input.edge('pause'));
  }
});

test('a new pad opens the menu on first press and faulty devices do not block other pads', () => {
  const input = createPadInput();
  const pad = device(3, { 9: { pressed: true } });
  const source = {
    getGamepads: () => [
      null,
      { ...device(1), mapping: '' },
      {
        get axes(): never {
          throw new Error('gone');
        },
      },
      pad,
    ],
  };
  assert.equal(input.poll({ getGamepads: () => [] }), null);
  assert.equal(input.poll(source)!.pause, true);
  assert.ok(input.edge('pause'));
  input.poll(source);
  assert.ok(!input.edge('pause'));
});

test('stopping rumble targets the original actuator even after a browser snapshot refresh', () => {
  const log: string[] = [];
  const read = (n: number) => ({
    getGamepads: () => [
      {
        ...device(0, { 7: 1 }),
        vibrationActuator: { playEffect: () => log.push('hit' + n), reset: () => log.push('stop' + n) },
      },
    ],
  });
  const input = createPadInput();
  input.poll(read(1));
  input.hit(1);
  input.poll(read(2));
  input.stop();
  input.stop();
  assert.deepEqual(log, ['hit1', 'stop1']);
});
