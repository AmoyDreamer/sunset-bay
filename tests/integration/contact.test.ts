import assert from 'node:assert/strict';
import { test } from 'vitest';
import { vehicle, drive, cars, resolve } from '../../modules/simulation/sim.ts';
import { collide } from '../../apps/game/gameplay/life.ts';

const wall = { x: 0, z: 0, w: 2, d: 12 };
const near = (a: number, b: number, tolerance = 1e-7) =>
  assert.ok(Math.abs(a - b) < tolerance, a + ' ≠ ' + b);
const traffic = (v = 0) => ({ x: 0, z: 0, along: true, sign: -1, yaw: 0, v, incident: 0 });

test('side hits use actual speed in either direction and preserve wall tangents without duplicates', () => {
  for (const side of [-1, 1]) {
    for (const speed of [25, -10]) {
      const slide = side * Math.sign(speed) * 0.35;
      const p = { ...vehicle(side * 1.9, 0), speed, slide };
      near(resolve(p, [wall]), Math.abs(speed * Math.sin(slide)));
      near(p.x, 2 * side);
      assert.ok(p.speed / speed > 0.86 && p.speed / speed < 1);
      assert.ok(Math.abs(p.slide) < 0.05);
      near(p.yawRate, 0);
      near(p.contact!.side, -side);
      near(resolve(p, [wall]), 0);
      drive(p, new Set(), 1 / 90, cars[0]!);
      assert.ok(resolve(p, [wall]) < 0.1);
    }
  }
});

test('sliding away from a wall corrects penetration without an impulse even when facing it', () => {
  const p = { ...vehicle(1.9, 0, -0.2), speed: 24, slide: -0.4 };
  near(resolve(p, [wall]), 0);
  near(p.speed, 24);
  near(p.slide, -0.4);
  near(p.yawRate, 0);
});

test('rotation affects contact speed at both ends and resolving one end leaves the other visible', () => {
  for (const yawRate of [-2, 2]) {
    const p = { ...vehicle(1.9, 0), yawRate };
    near(resolve(p, [wall]), 1.24 * Math.abs(yawRate));
    assert.ok(Math.abs(p.yawRate) < Math.abs(yawRate));
    near(p.speed, 0);
  }
});

test('traffic side hits use relative speed and apply opposite torque at the front and rear', () => {
  for (const end of [-1, 1]) {
    const p = { ...vehicle(1.9, end * 2), speed: 24, slide: 0.4 };
    const c = traffic(12);
    near(collide(p, c), 24 * Math.sin(0.4));
    assert.ok(p.yawRate * end > 0 && p.speed < 24 && c.incident > 0);
    assert.ok(Math.abs(p.slide) < 0.4);
    near(p.contact!.side, -1);
  }
});

test('equal speeds cause no impact and relative velocity includes lane changes and rear impacts', () => {
  const p = { ...vehicle(0, 4.2), speed: 16 };
  near(collide(p, traffic(16)), 0);
  near(p.speed, 16);
  p.z = 4.2;
  const c = traffic(8);
  near(collide(p, c), 8);
  assert.ok(c.v > 8 && p.speed < 16);
  const side = { ...vehicle(1.9, 0), speed: 12 };
  near(collide(side, { ...traffic(12), yaw: Math.atan2(1.5, 12) }), 1.5, 0.02);
});

test('slow turns follow the axle direction and simplified police cars still rebound', () => {
  const p = { ...vehicle(1.9, 0), speed: 2, steer: -1 };
  const dt = 1 / 360;
  drive(p, new Set(['KeyA']), dt, cars[0]!);
  const vx = (p.x - 1.9) / dt;
  const expected = -vx + Math.abs(p.yawRate) * 1.24 * Math.cos(p.yaw);
  near(resolve(p, [wall]), expected, 1e-5);
  const cop = { x: 1.9, z: 0, speed: 18, yaw: -Math.PI / 2 };
  near(resolve(cop, [wall]), 18);
  assert.ok(cop.speed < 0);
});

test('angled hits never add speed, penetrate the wall again or flip near the critical angle', () => {
  for (const speed of [45, -10]) {
    let last = speed;
    for (let i = 1; i <= 1571; i++) {
      const yaw = (-i / 1000) * Math.sign(speed);
      const x = 2 + 1.24 * Math.abs(Math.sin(yaw)) - 0.005;
      const p = { ...vehicle(x, 0, yaw), speed };
      const hit = resolve(p, [wall]);
      near(hit, -speed * Math.sin(yaw));
      assert.ok(Math.abs(p.speed) <= Math.abs(speed) + 1e-6);
      assert.ok(p.speed * Math.sin(p.yaw - p.slide) >= -1e-6, 'inward at ' + yaw);
      assert.ok(Math.abs(p.speed - last) < 0.5, 'discontinuity at ' + yaw);
      last = p.speed;
    }
    assert.ok(last * speed < 0);
  }
});

test('side hits from traffic add no artificial speed and simplified parked cars can collide safely', () => {
  const p = vehicle(3.13, 0);
  near(collide(p, { ...traffic(12), along: false, sign: 1, yaw: Math.PI / 2 }), 12);
  near(p.speed, 0);
  const q = { ...vehicle(1.9, 0), speed: 25, slide: 0.35 };
  near(collide(q, { x: 0, z: 0, v: 0, along: true, sign: 0, incident: 0 }), 25 * Math.sin(0.35));
  assert.ok(Number.isFinite(q.yawRate) && Number.isFinite(q.pitch));
});

test('a near-parallel scrape preserves speed along the wall even at a large drift angle', () => {
  for (const slide of [-0.6, -0.68, -0.72, -0.73]) {
    const yaw = slide - 0.001;
    const p = { ...vehicle(2 + 1.24 * Math.abs(Math.sin(yaw)) - 0.001, 0, yaw), speed: 35, slide };
    near(resolve(p, [wall]), 35 * Math.sin(0.001));
    assert.ok(p.speed > 34.9 && p.speed < 35);
  }
});

test('simultaneous wall and pole contacts resolve all overlap with a single impact response', () => {
  const obstacles = [
    { x: -115.63081, z: 294.96808, w: 23.48162, d: 22.15616 },
    { x: -100.43, z: 284.55912, w: 0.44, d: 0.44 },
  ];
  const p = { ...vehicle(-102.2121, 284.6728, -2.3516), speed: 42.9719, slide: 0.2858, yawRate: 1.9718 };
  assert.ok(resolve(p, obstacles) > 4);
  const { x, z } = p;
  near(resolve(p, obstacles), 0);
  assert.ok(Math.hypot(x - p.x, z - p.z) < 0.001);
});

test('cars without tire data still produce a finite side impact response', () => {
  const p = { x: 2, z: 0, yaw: -0.2, speed: 30, yawRate: 0 };
  assert.ok(resolve(p, [wall]) > 0);
  assert.ok(Number.isFinite(p.speed) && Number.isFinite(p.yawRate));
});
