import { gameFixture } from '../fixtures/game.ts';
import { fresh } from '../../modules/simulation/sim.ts';
import type { Vehicle } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { cars, drive, vehicle, resolve } from '../../modules/simulation/sim.ts';
import { signal, streetLife } from '../../apps/game/gameplay/life.ts';
import { makeCar } from '../../apps/game/render/cars.ts';

// Use the real meshes, clocks and motion code. Canvas painting is the only stub.
const ctx = new Proxy(
  { createRadialGradient: () => ({ addColorStop() {} }) },
  { get: (obj, key) => Reflect.get(obj, key) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => ctx }) },
  writable: true,
  configurable: true,
});

const dt = 1 / 60;
function hold(p: Vehicle, codes: string[], frames: number, wet = 0) {
  const keys = new Set(codes);
  for (let i = 0; i < frames; i++) drive(p, keys, dt, cars[0]!, wet);
  return p;
}
const moving = () => ({ ...vehicle(-90, 0), speed: 32, gear: 4 });
const empty = () => [];
const noop = () => {};

test('automatic upshifts lower RPM one gear at a time and braking in reverse returns to neutral', () => {
  const p = vehicle();
  const seen = new Set<number>();
  let drops = 0;
  for (let i = 0; i < 570; i++) {
    const previous = p.rpm;
    hold(p, ['KeyW'], 1);
    if (previous - p.rpm > 90 && p.shifting) drops++;
    seen.add(p.gear);
    assert.ok(p.rpm >= 850 && p.rpm <= 7800);
  }
  assert.deepEqual([...seen], [1, 2, 3, 4, 5, 6]);
  assert.ok(drops >= 5);
  hold(p, ['KeyS'], 210);
  assert.ok(p.speed < 0 && p.gear === -1);
  hold(p, ['Space'], 120);
  assert.equal(p.gear, 0);
  assert.ok(Math.abs(p.rpm - 850) < 0.5);
});

test('rain lengthens stops and acceleration and braking pitch the body in opposite directions', () => {
  const dry = hold(moving(), ['KeyS'], 60);
  const wet = hold(moving(), ['KeyS'], 60, 1);
  const accel = hold(moving(), ['KeyW'], 60);
  assert.ok(wet.z < dry.z - 1.5 && wet.speed > dry.speed + 3);
  assert.ok(accel.pitch > 0 && dry.pitch < 0);
  assert.equal(wet.wet, 1);
  assert.equal(dry.wet, 0);
});

test('the handbrake breaks rear grip and countersteering shortens recovery', () => {
  const p = hold(moving(), ['KeyD', 'Space'], 26);
  assert.ok(p.slip > 0.65 && p.slide > 0.19 && p.roll > 0);
  const counter = hold({ ...p }, ['KeyA'], 12);
  const released = hold({ ...p }, [], 12);
  assert.ok(Math.abs(counter.slide) < Math.abs(released.slide));
  assert.ok(counter.yawRate < released.yawRate);
  hold(counter, [], 130);
  assert.ok(Math.abs(counter.slide) < 0.001 && Math.abs(counter.roll) < 0.001);
});

test('a zero time step preserves state and off-center scrapes generate yaw torque', () => {
  const p = { ...vehicle(1.8, 1.9, -0.23), speed: 26 };
  const before = { ...p };
  drive(p, new Set(['KeyW']), 0, cars[0]!);
  assert.deepEqual(p, before);
  const force = resolve(p, [{ x: 0, z: 0, w: 2, d: 12 }]);
  assert.ok(force > 2 && p.speed > 16 && p.speed < 26);
  assert.ok(p.yawRate > 0);
});

test('inner wheels turn farther, wet paint sharpens highlights and handbraking locks rear wheels', () => {
  const car = makeCar('#ef3524');
  const paint = (car.children[0]!.children[0] as T.Mesh<T.BufferGeometry, T.MeshPhysicalMaterial>).material;
  const dry = paint.clearcoatRoughness;
  const state = hold(moving(), ['KeyD', 'Space'], 12, 1);
  car.userData.update(dt, state.speed, state.steer, true, 1, false, state);
  const wheels = car.children.filter((child) => child instanceof T.Group && child.position.y > 0.3);
  const front = wheels.filter((w) => w.position.z < 0).sort((a, b) => a.position.x - b.position.x);
  const back = wheels.find((w) => w.position.z > 0);
  assert.ok(Math.abs(front[1]!.rotation.y) > Math.abs(front[0]!.rotation.y));
  assert.ok(paint.clearcoatRoughness < dry);
  assert.ok(Math.abs(back!.children[0]!.rotation.x) < Math.abs(front[0]!.children[0]!.rotation.x) * 0.2);
});

test('staggered intersections separate opposing signal phases with yellow and all-red intervals', () => {
  let staggered = false;
  for (let t = 0; t < 48; t += 0.1) {
    assert.ok(signal(t, 0, 0) < 0 || signal(t, 0, 0, true) < 0);
    if (signal(t, 0, 0) !== signal(t, 90, 0)) staggered = true;
  }
  assert.ok(staggered);
  assert.equal(signal(10, 0, 0), 0);
  assert.equal(signal(11.5, 0, 0), -1);
  assert.equal(signal(11.5, 0, 0, true), -1);
});

test('queues stop behind the line, maintain a gap and restart on green', () => {
  const life = streetLife(new T.Scene());
  const [first, second] = life.traffic;
  life.traffic.length = 2;
  life.crowd.length = 0;
  Object.assign(first!, { z: 46, v: 11, cruise: 11, target: 11 });
  Object.assign(second!, { ...first, body: second!.body, z: 59 });
  const p = vehicle(-180, 0);
  for (let i = 0; i < 960; i++) {
    life.update(dt, 12 + i * dt, p, true, false, empty, noop);
    assert.ok(second!.z - first!.z > 5);
    if (i === 540) {
      assert.equal(first!.mode, 'queued');
      assert.equal(second!.mode, 'following');
      assert.ok(first!.z >= 17.34 && first!.z < 17.8);
      assert.ok(first!.v < 0.25 && second!.v < 0.3);
    }
  }
  assert.ok(first!.z < 1 && second!.z < 14);
});

test('pedestrians wait for signals and dodge nearby fast cars', () => {
  const life = streetLife(new T.Scene());
  life.traffic.length = 0;
  const person = life.crowd[0];
  life.crowd.length = 1;
  Object.assign(person!, { road: 0, x: 11.6, z: 12, center: 45, sign: -1, canCross: true });
  life.update(dt, 5, vehicle(), true, false, empty, noop);
  assert.equal(person!.mode, 'wait');
  life.update(dt, 12.1, vehicle(), true, false, empty, noop);
  assert.equal(person!.mode, 'cross');
  for (let i = 0; i < 120; i++) life.update(dt, 12.1 + i * dt, vehicle(), true, false, empty, noop);
  assert.ok(person!.x < 6.5);
  const threat = { ...vehicle(person!.x, 22), speed: 21 };
  life.update(dt, 14.1, threat, true, false, empty, noop);
  assert.equal(person!.mode, 'evade');
});

test('police use different pursuit targets and despawn when the chase ends', () => {
  const life = streetLife(new T.Scene());
  const p = { ...vehicle(2.5, 41), speed: 17 };
  const gap = life.update(dt, 0, p, true, true, empty, noop);
  assert.ok(Number.isFinite(gap));
  const [tail, interceptor] = life.police;
  assert.notDeepEqual(tail!.goal, interceptor!.goal);
  assert.ok(tail!.body.visible && interceptor!.body.visible);
  life.reset();
  assert.ok(!tail!.body.visible && !interceptor!.body.visible);
});

test('pedestrians turn to give directions, prioritize safety and remember near misses', () => {
  const life = streetLife(new T.Scene()),
    c = life.crowd[0],
    p = vehicle(c!.x, c!.z + 2);
  const g = gameFixture({ p, time: 0, save: { ...fresh(), weather: 1, tapes: [] } });
  assert.equal(life.neighbor(p), c);
  assert.match(life.ask(g)!, /磁带/);
  assert.ok(g.goal);
  for (let k = 0; k < 42; k++) life.update(dt, k * dt, p, false, false, empty, noop);
  assert.equal(c!.mode, 'talk');
  assert.ok(Math.cos(c!.yaw) < -0.91);
  const car = vehicle(c!.x, c!.z + 7);
  car.speed = 14;
  life.update(dt, 0.9, car, true, false, empty, noop);
  assert.equal(c!.mode, 'evade');
  assert.notEqual(life.neighbor(p), c);
  for (let k = 0; k < 64; k++) life.update(dt, 1 + k * dt, vehicle(-310, 140), false, false, empty, noop);
  Object.assign(p, { x: c!.x, z: c!.z + 1.65 });
  g.time = 3;
  assert.match(life.ask(g)!, /吓我一跳/);
});
test('pedestrians prefer the current destination and suggest no missing tapes after completion', () => {
  const life = streetLife(new T.Scene()),
    c = life.crowd[0],
    p = vehicle(c!.x, c!.z + 2);
  const goal = { x: c!.x - 50, z: c!.z };
  const g = gameFixture({
    p,
    goal,
    time: 0,
    save: { ...fresh(), weather: 2, tapes: Array.from({ length: 12 }, (_, i) => i) },
  });
  assert.match(life.ask(g)!, /朝西/);
  assert.equal(g.goal, goal);
  g.goal = null;
  g.time = 25;
  assert.match(life.ask(g)!, /集齐/);
  assert.equal(g.goal, null);
});
