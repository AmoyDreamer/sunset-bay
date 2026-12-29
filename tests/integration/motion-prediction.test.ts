import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { streetLife } from '../../apps/game/gameplay/life.ts';
import { movement, probe, advancePose } from '../../modules/protocol/motion.ts';
import { packCity, vicinity, unpackCity } from '../../modules/protocol/streampack.ts';
import { destinations } from '../../modules/simulation/sim.ts';

const ctx = new Proxy(
  { createRadialGradient: () => ({ addColorStop() {} }) },
  { get: (o, k) => Reflect.get(o, k) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => ctx }) },
  writable: true,
  configurable: true,
});
const car = (t: number, z = -20 * t) => ({
  x: 0,
  z,
  yaw: 0,
  speed: 20,
  stamp: t * 1000,
  foot: false,
  inside: null,
});
test('IDs for 592 entities survive culling of distant traffic and walkers and both police cars stay', () => {
  const life = streetLife(new T.Scene());
  assert.deepEqual([life.traffic.length, life.crowd.length, life.police.length], [270, 320, 2]);
  Object.assign(life.traffic[0]!, { x: -1623.11, z: 723.71, v: 10, yaw: 0.54, braking: true });
  Object.assign(life.crowd[1]!, { x: 6.17, z: 699.34, pose: { action: 'dance' }, alert: 1 });
  const full = packCity(life, { night: true, weather: 2 }, 29.19, 1007);
  const world = unpackCity(full, life);
  assert.equal(full.length, 5544);
  assert.ok(Math.abs(world!.units[0]!.x + 1623.11) < 0.011);
  assert.ok(Math.abs(world!.units[0]!.z - 723.71) < 0.011);
  assert.equal(world!.units[0]!.flag, 1);
  assert.equal(world!.units[271]!.flag, 9);
  assert.ok(Math.abs(world!.units[271]!.x - 6.17) < 0.011 && Math.abs(world!.units[271]!.z - 699.34) < 0.011);
  const lengths = [];
  for (const center of [{ x: 0, z: 45 }, ...destinations.map((d) => d.approach)]) {
    const part = vicinity(full, center),
      local = unpackCity(part, life);
    lengths.push(part.length);
    assert.ok(local!.partial && part.length < full.length / 2);
    assert.equal(local!.seq, 1007);
    assert.equal(local!.weather, 2);
    assert.equal(local!.night, true);
    assert.equal(local!.units.length, 592);
    for (const [id, u] of world!.units.entries()) {
      const within = id >= 590 || Math.hypot(u!.x - center.x, u!.z - center.z) <= (id < 270 ? 317 : 158);
      assert.deepEqual(local!.units[id], within ? u : undefined);
    }
    const corrupt = Buffer.from(part, 'base64');
    corrupt.writeUInt16BE(592, 14);
    assert.equal(unpackCity(corrupt.toString('base64'), life), null);
  }
  console.log('city payload (base64 chars)', full.length, 'nearby', lengths.join('/'));
});

test('jitter estimates filter outliers and spikes and track recovery', () => {
  const m = probe();
  for (const n of [NaN, -3, Infinity, 15000, 60, 60]) m.add(n);
  assert.deepEqual(m.values, { ms: 60, floor: 60, jitter: 0 });
  m.add(1800);
  assert.ok(m.values.ms < 90 && m.values.jitter > 100);
  for (let i = 0; i < 60; i++) m.add(43);
  assert.deepEqual(m.values, { ms: 43, floor: 43, jitter: 0 });
});
test('stale packets cannot rewind state, outages halt prediction and walking or warping resets it', () => {
  const m = movement();
  assert.equal(m.read(1), undefined);
  m.push(car(1), 23.2, 0.2);
  assert.ok(m.read(23.2)!.reset);
  assert.ok(!m.push(car(0.97), 23.22, 0.2));
  assert.ok(!m.push(car(1), 23.26, 0.2));
  const end = m.read(24.9);
  assert.ok(end!.age <= 0.53 && end!.z >= -30.601);
  assert.equal(m.read(26)!.z, end!.z);
  assert.equal(end!.speed, 0);
  assert.ok(m.push(car(2, 447), 26.01, 0.2));
  assert.equal(m.read(26.01)!.z, 447);
  m.push({ ...car(2.02, 447), foot: true }, 26.02, 0.2);
  assert.ok(m.read(26.02)!.reset);
  assert.ok(m.read(30)!.age <= 0.18);
});
test('at 30 Hz with loss, jitter and reordering, speed error is lower than the reference predictor', () => {
  const stream = movement(),
    v = 20,
    dt = 1 / 60,
    lag = 0.055;
  const packets = [];
  for (let i = 1; i < 360; i++) {
    if (i % 13 === 0) continue;
    const t = i / 30;
    packets.push({ t, arrival: t + lag + [0, 0.012, 0.045, 0.004, 0.08, 0.023][i % 6]! });
  }
  packets.sort((a, b) => a.arrival - b.arrival);
  const before = [],
    after = [];
  let last,
    oldZ,
    z,
    late = 0;
  for (let i = 0; i < 715; i++) {
    const now = i * dt;
    while (packets.length && packets[0]!.arrival <= now) {
      const packet = packets.shift();
      if (stream.push(car(packet!.t), packet!.arrival, lag)) last = { ...packet, shown: now };
      else late++;
    }
    if (!last) continue;
    const target = -v * (last.t! + lag + Math.min(0.48, now - last.shown));
    // Reproduce the straight, steady-speed branch of an exponential position filter.
    const next: number = oldZ === undefined ? target : target + (oldZ - v * dt - target) * Math.exp(-18 * dt);
    const view = stream.read(now);
    const peer: { x: number; z: number; yaw: number } = { x: 0, z: z!, yaw: 0 };
    advancePose(peer, view!, dt);
    const p: number = peer.z;
    if (i > 90) {
      assert(z !== undefined && oldZ !== undefined);
      assert.ok(p <= z);
      before.push(Math.abs((oldZ - next) / dt - v));
      after.push(Math.abs((z - p) / dt - v));
    }
    oldZ = next;
    z = p;
  }
  const p95 = (s: number[]) => s.sort((a: number, b: number) => a - b)[Math.floor(s.length * 0.95)];
  console.log('straight trace error p95 m/s', p95(before)!.toFixed(3), p95(after)!.toFixed(3), 'late', late);
  assert.ok(late > 40);
  assert.ok(p95(after)! < p95(before)! * 0.65);
});
