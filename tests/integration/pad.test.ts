import type { Vehicle, Controls } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readPad } from '../../apps/game/input/pad.ts';
import { drive, vehicle, cars } from '../../modules/simulation/sim.ts';

function gamepad(axes = [0, 0, 0, 0], values: Record<number, number> = {}) {
  return {
    mapping: 'standard',
    connected: true,
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({
      value: values[i] ?? 0,
      pressed: (values[i] ?? 0) >= 0.5,
    })),
  };
}
const rest = {
  steer: 0,
  gas: 0,
  brake: 0,
  boost: false,
  handbrake: false,
  look: 0,
  walkX: 0,
  walkZ: 0,
  interact: false,
  camera: false,
  reset: false,
  pause: false,
};
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);
function hold(p: Vehicle, pad: Controls | null, frames = 60, codes: readonly string[] = []) {
  const keys = new Set(codes);
  for (let f = 0; f < frames; f++) drive(p, keys, 1 / 60, cars[0]!, 0, pad);
  return p;
}
const moving = () => ({ ...vehicle(-90), speed: 25, gear: 3 });

test('disconnected, absent and unmapped gamepads send no commands', () => {
  for (const device of [
    null,
    undefined,
    {},
    { ...gamepad(), connected: false },
    { ...gamepad(), mapping: '' },
    { ...gamepad(), mapping: 'xr-standard' },
  ]) {
    assert.equal(readPad(device), null);
  }
});

test('minor drift and trigger noise do not trigger actions or mutate device snapshots', () => {
  const pad = gamepad([-0.09, 0.09, -0.095, 0.95], { 6: 0.03, 7: 0.02 });
  const copy = structuredClone(pad);
  assert.deepEqual(readPad(pad), rest);
  assert.deepEqual(readPad(pad), rest);
  assert.deepEqual(pad, copy);
  assert.deepEqual(readPad(gamepad([NaN, Infinity], { 6: -1, 7: NaN })), rest);
});

test('standard buttons and both triggers map independently and release immediately', () => {
  const map = { 0: 'boost', 1: 'handbrake', 2: 'interact', 3: 'camera', 8: 'reset', 9: 'pause' };
  for (const [index, name] of Object.entries(map)) {
    const pad = gamepad([], { [index]: 1 });
    assert.deepEqual(readPad(pad), { ...rest, [name]: true });
    pad.buttons[Number(index)] = { value: 0, pressed: false };
    assert.deepEqual(readPad(pad), rest);
  }
  const inputs = readPad(gamepad([], { 6: 0.28, 7: 0.76 }));
  close(inputs!.brake, 0.25);
  close(inputs!.gas, 0.75);
  assert.deepEqual(readPad(gamepad([], { 6: 1, 7: 1 })), { ...rest, brake: 1, gas: 1 });
});

test('stick axes scale outside the dead zone, cap diagonal speed and keep right input independent', () => {
  const mid = readPad(gamepad([0.57, 0, -0.58, 0]));
  close(mid!.steer, 0.5);
  close(mid!.look, -0.5);
  const diagonal = readPad(gamepad([1, -1, 1, 0]));
  close(diagonal!.steer, 1);
  close(diagonal!.look, 1);
  close(diagonal!.walkZ, -Math.SQRT1_2);
  close(Math.hypot(diagonal!.walkX, diagonal!.walkZ), 1);
  assert.deepEqual(readPad(gamepad([0, -1, 0, 0])), { ...rest, walkZ: -1 });
  assert.deepEqual(readPad(gamepad([-1, 0, -1, 0])), { ...rest, steer: -1, walkX: -1, look: -1 });
});

test('full steering, throttle, braking, nitro and handbraking match keyboard trajectories', () => {
  const pad = moving(),
    keyboard = moving();
  for (const [x, buttons, keys] of [
    [-1, { 7: 1 }, ['KeyA', 'KeyW']],
    [0, { 7: 1, 0: 1 }, ['KeyW', 'ShiftLeft']],
    [1, { 7: 1, 1: 1 }, ['KeyD', 'KeyW', 'Space']],
    [0, { 6: 1 }, ['KeyS']],
    [0, {}, []],
  ] as const) {
    hold(pad, readPad(gamepad([x, 0], buttons)), 24);
    hold(keyboard, null, 24, keys);
    assert.deepEqual(pad, keyboard);
  }
});

test('analog inputs continuously vary throttle, braking, reverse and front wheel angle', () => {
  const samples = [0.2, 0.5, 0.8, 1];
  const speeds = samples.map((gas) => hold(vehicle(), { gas }).speed);
  const brakes = samples.map((brake) => hold(moving(), { brake }, 18).speed);
  const reverse = samples.map((brake) => hold(vehicle(), { brake }).speed);
  const steering = samples.map((steer) => hold(moving(), { steer }, 18).yaw);
  for (let i = 1; i < samples.length; i++) {
    assert.ok(speeds[i]! > speeds[i - 1]! && speeds[i - 1]! > 0);
    assert.ok(brakes[i]! < brakes[i - 1]!);
    assert.ok(reverse[i]! < reverse[i - 1]! && reverse[i - 1]! < 0);
    assert.ok(steering[i]! > steering[i - 1]! && steering[i - 1]! > 0);
  }
  assert.ok(hold(moving(), { brake: 0.01 }, 10).speed < hold(moving(), null, 10).speed);
  assert.ok(
    hold(moving(), { brake: 0.05, handbrake: true }, 10).speed <=
      hold(moving(), { handbrake: true }, 10).speed,
  );
  assert.equal(hold(moving(), { brake: 1 }, 120).gear, -1);
});

test('keyboard input takes precedence per axis and opposing keys suppress stick drift', () => {
  const pad = { gas: 0.75, brake: 0.95, steer: 0.93 };
  assert.deepEqual(
    hold(vehicle(), pad, 30, ['ArrowUp', 'ArrowLeft']),
    hold(vehicle(), null, 30, ['KeyW', 'KeyA']),
  );
  assert.deepEqual(hold(vehicle(), pad, 30, ['KeyW']), hold(vehicle(), { gas: 1, steer: 0.93 }, 30));
  for (const gas of [0, pad.gas]) {
    assert.deepEqual(
      hold(vehicle(), { ...pad, gas }, 30, ['KeyD', 'KeyA']),
      hold(vehicle(), { gas, brake: pad.brake }, 30),
    );
  }
  assert.deepEqual(hold(vehicle(), { gas: 1 }, 30, ['KeyS']), hold(vehicle(), null, 30, ['ArrowDown']));
});

test('disconnect releases controls and invalid analog input cannot corrupt driving state', () => {
  const p = hold(moving(), { boost: true, gas: 0.8, steer: 0.5 }, 10);
  assert.equal(p.boost, true);
  hold(p, { boost: true, gas: 0.8, handbrake: true }, 6);
  assert.equal(p.boost, false);
  assert.equal(p.handbrake, true);
  hold(p, readPad(null), 60);
  assert.equal(p.handbrake, false);
  assert.ok(Math.abs(p.steer) < 0.001 && p.throttle < 0.001);
  assert.deepEqual(
    hold(vehicle(), { gas: Infinity, brake: NaN, steer: -44 }),
    hold(vehicle(), null, 60, ['KeyA']),
  );
});
