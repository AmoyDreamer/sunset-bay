import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readPad } from '../../apps/game/input/pad.ts';
import { cars, drive, vehicle } from '../../modules/simulation/sim.ts';

const keys = new Set<string>();
function pedals(rt: number, lt: number) {
  return readPad({ mapping: 'standard', axes: [], buttons: { 6: { value: lt }, 7: { value: rt } } });
}

test('both triggers hold a stopped car like opposing keyboard pedals and block nitro', () => {
  for (const car of cars) {
    const pad = vehicle();
    const keyboard = vehicle();
    drive(pad, keys, 1, car, 0, { ...pedals(1, 1), boost: true });
    drive(keyboard, new Set(['KeyW', 'KeyS', 'ShiftLeft']), 1, car);
    assert.equal(pad.z, 45);
    assert.equal(pad.speed, 0);
    assert.equal(pad.gear, 0);
    assert.equal(pad.braking, true);
    assert.equal(pad.nitro, 1);
    assert.deepEqual(pad, keyboard);
  }
});

test('opposing pedals brake to rest both ways at consistent distances from 30 to 144 Hz', () => {
  const both = pedals(0.67, 0.55);
  for (const car of cars) {
    for (const speed of [22, -7]) {
      const distances = [30, 60, 90, 144].map((hz) => {
        const p = { ...vehicle(), speed, gear: speed > 0 ? 3 : -1, throttle: 0.7 };
        for (let i = 0; i < hz * 3; i++) {
          drive(p, keys, 1 / hz, car, 1, both);
          assert.ok(p.speed * speed >= 0);
        }
        assert.equal(p.speed, 0);
        assert.equal(p.gear, 0);
        const stopped = p.z;
        drive(p, keys, 0.5, car, 1, both);
        assert.equal(p.z, stopped);
        return Math.abs(stopped - 45);
      });
      assert.ok(Math.max(...distances) - Math.min(...distances) < 0.02);
    }
  }
});

test('overlapping pedals brake in proportion to the opposing trigger instead of forcing full braking', () => {
  for (const speed of [18, -9]) {
    const slow = (pressure: number) => {
      const p = { ...vehicle(), speed, gear: speed > 0 ? 2 : -1 };
      drive(p, keys, 0.2, cars[0]!, 0, speed > 0 ? pedals(1, pressure) : pedals(pressure, 1));
      assert.equal(p.braking, true);
      return Math.abs(p.speed);
    };
    assert.ok(slow(0.088) > slow(0.52));
    assert.ok(slow(0.52) > slow(1));
  }
});

test('releasing one pedal lets the other move the car despite noise inside the dead zone', () => {
  for (const direction of [-1, 1]) {
    const p = vehicle();
    drive(p, keys, 0.5, cars[0]!, 0, pedals(0.05, 0.16));
    assert.equal(p.speed, 0);
    const released = direction < 0 ? pedals(0.04, 0.16) : pedals(0.16, 0.04);
    drive(p, keys, 1, cars[0]!, 0, released);
    assert.ok(p.speed * direction > 0);
    assert.equal(p.gear, direction);
    assert.equal(p.braking, false);
  }
});
