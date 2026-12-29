import assert from 'node:assert/strict';
import { test } from 'vitest';
import { drivingKeys } from '../../apps/game/input/drivingKeys.ts';
import { cars, drive, vehicle } from '../../modules/simulation/sim.ts';

test('a steering tap between samples reaches one driving tick, even in a catch-up batch', () => {
  for (const code of ['KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft']) {
    const input = drivingKeys();
    input.press(code);
    input.release(code);
    const car = vehicle();
    drive(car, input.sample(true), 1 / 90, cars[0]!);
    const value = car.steer;
    assert.ok(code === 'KeyD' || code === 'ArrowRight' ? value > 0 : value < 0);
    drive(car, input.sample(true), 1 / 90, cars[0]!);
    assert.ok(Math.abs(car.steer) < Math.abs(value));
    assert.ok(!input.keys.has(code));
  }
});

test('neutral, cancelled, paused and on-foot inputs leave no deferred turn or throttle', () => {
  const input = drivingKeys();
  for (const code of ['KeyW', 'ArrowDown', 'Space', 'ShiftLeft']) {
    input.press(code);
    input.release(code);
    assert.equal(input.sample(true).size, 0);
  }
  input.press('KeyA');
  input.release('KeyA');
  input.press('KeyD');
  assert.deepEqual([...input.sample(true)], ['KeyD']);
  input.release('KeyD');
  assert.equal(input.sample(true).size, 0);
  input.press('KeyA');
  input.press('KeyD');
  input.release('KeyD');
  input.release('KeyA');
  assert.equal(input.sample(true).size, 0);
  input.press('KeyD', 7);
  input.release('KeyD', 7, true);
  assert.equal(input.sample(true).size, 0);
  input.press('KeyD');
  input.release('KeyD');
  input.sample(false);
  assert.equal(input.sample(true).size, 0);
  input.press('KeyD');
  input.clear();
  input.release('KeyD');
  assert.equal(input.sample(true).size, 0);
});

test('one finger lifting cannot release another finger or the keyboard', () => {
  const input = drivingKeys();
  input.press('KeyA', 3);
  input.press('KeyA', 7);
  input.press('KeyA');
  input.release('KeyA', 3);
  assert.ok(input.sample(true).has('KeyA'));
  assert.ok(input.touching('KeyA'));
  input.release('KeyA', 7);
  assert.ok(!input.touching('KeyA'));
  assert.ok(input.sample(true).has('KeyA'));
  input.release('KeyA');
  assert.ok(!input.sample(true).has('KeyA'));
});

test('reversing at speed unwinds the old steering lock within three physics steps', () => {
  for (const spec of cars)
    for (const wet of [0, 1])
      for (const sign of [-1, 1]) {
        const start = { ...vehicle(-90, 0), speed: 43, steer: sign * 0.45, gear: 5 };
        const reverse = { ...start },
          straight = { ...start };
        const keys = new Set<string>();
        for (let i = 0; i < 3; i++) {
          drive(reverse, keys, 1 / 90, spec, wet, { steer: -sign });
          drive(straight, keys, 1 / 90, spec, wet);
        }
        assert.ok(reverse.steer * sign < 0, spec.type + ' still turning the wrong way');
        assert.ok(Math.abs(reverse.steer) < 0.18);
        assert.ok(straight.steer * sign > 0);
      }
});

test('steering reversals retain city-speed precision and ease in with speed and stick travel', () => {
  for (const spec of cars) {
    // Compare the fraction of the requested turn covered in one physics substep.
    // Crossing the centre, a different car or a slide would change the response.
    const gain = (speed: number, input: number) => {
      const car = { ...vehicle(-90, 0), speed, steer: 0.45 };
      const target = input * (0.73 + 0.27 * input * input);
      drive(car, new Set(), 1 / 360, spec, 0, { steer: input });
      return (car.steer - 0.45) / (target - 0.45);
    };
    for (const speed of [5, 15, 25, 30]) assert.ok(Math.abs(gain(speed, -1) - gain(speed, 1)) < 1e-10);
    const extra = (speed: number, input: number) => gain(speed, -input) - gain(speed, input);
    assert.ok(extra(36, 1) > 0 && extra(36, 1) < extra(45, 1));
    assert.ok(extra(45, 0.2) > 0 && extra(45, 0.2) < extra(45, 1));
  }
});
