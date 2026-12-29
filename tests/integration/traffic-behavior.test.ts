import { gameFixture } from '../fixtures/game.ts';
import { fresh } from '../../modules/simulation/sim.ts';

type Life = ReturnType<typeof streetLife>;
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { streetLife, collide } from '../../apps/game/gameplay/life.ts';
import { makePerson } from '../../apps/game/render/people.ts';
import { makeSocial } from '../../apps/game/gameplay/social.ts';
import { vehicle, dist } from '../../modules/simulation/sim.ts';

const ctx = new Proxy(
  { createRadialGradient: () => ({ addColorStop() {} }) },
  { get: (obj, key) => Reflect.get(obj, key) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => ctx }) },
  writable: true,
  configurable: true,
});
const dt = 1 / 60,
  empty = () => [],
  noop = () => {};
const spectator = vehicle(-546, -403);
function step(
  life: Life,
  time: number,
  others: NonNullable<Parameters<Life['update']>[8]> = [],
  p = spectator,
) {
  life.update(dt, time, p, false, false, empty, noop, null, others);
}
function boulevard() {
  const life = streetLife(new T.Scene());
  life.crowd.length = 0;
  life.traffic.length = 1;
  const c = life.traffic[0];
  Object.assign(c!, { x: 2.2, z: 46, v: 10, cruise: 10, target: 10, plan: 0 });
  return { life, c };
}

test('parked vehicles retain their fixed coordinates without taking a traffic lane', () => {
  const life = streetLife(new T.Scene());
  const parked = life.traffic.filter((car) => car.sign === 0);
  assert(parked.length > 0);
  const locations = parked.map(({ x, z }) => [x, z]);
  for (let i = 0; i < 60; i++) step(life, i * dt);
  assert.deepEqual(
    parked.map(({ x, z }) => [x, z]),
    locations,
  );
  for (const car of parked) {
    assert.equal(car.mode, 'parked');
    assert.equal(car.v, 0);
    assert(!('lane' in car) && !('road' in car));
  }
});

test('multiplayer preserves NPC IDs, references and order and leaves remote player data intact', () => {
  const life = streetLife(new T.Scene());
  const drivers = [...life.traffic],
    residents = [...life.crowd];
  const peers = Object.freeze([
    Object.freeze({ x: 2, z: 39, speed: 23, yaw: 0, foot: false }),
    Object.freeze({ x: 11, z: 30, foot: true, car: Object.freeze({ x: 6, z: 30 }) }),
    Object.freeze({ x: NaN, z: 0, speed: 999 }),
  ]);
  for (let i = 0; i < 80; i++) step(life, i * dt, peers);
  life.reset();
  assert.equal(typeof collide, 'function');
  for (const [original, now] of [
    [drivers, life.traffic],
    [residents, life.crowd],
  ] as const) {
    assert.equal(original.length, now.length);
    original.forEach((c, i) => {
      assert.equal(now[i], c);
      assert.equal(c.id, i);
      if ('local' in c && c.local != null) assert.equal(c.id, c.local);
      assert([c.x, c.z, c.v, c.yaw].every(Number.isFinite));
    });
  }
});

test('drivers anticipate remote players crossing off screen and resume after pedestrians pass', () => {
  const { life, c } = boulevard();
  const crossing = { x: 6.2, z: 34, yaw: -Math.PI / 2, speed: 3.5, foot: true };
  step(life, 0, [crossing]);
  assert.equal(c!.mode, 'yielding');
  assert(c!.braking);
  assert(!c!.body.visible);
  const stopped = { ...crossing, x: 2.2, speed: 0 };
  for (let i = 1; i < 210; i++) step(life, i * dt, [stopped]);
  assert(c!.v < 0.25 && c!.z - stopped.z > 4);
  for (let i = 210; i < 300; i++) step(life, i * dt, []);
  assert(c!.v > 3 && String(c!.mode) === 'cruise');
});

test('drivers yield to remote players, check before passing and stay in lane at rest', () => {
  const { life, c } = boulevard();
  const obstacle = Object.freeze({ x: 2.2, z: 23, foot: false, speed: 0, yaw: 0 });
  const adjacent = { x: 11.4, z: 25, foot: true, car: { x: 6.6, z: 26 } };
  for (let i = 0; i < 246; i++) step(life, i * dt, [adjacent, obstacle]);
  assert(c!.v < 0.25 && Math.abs(c!.x - 2.2) < 0.01);
  let passed = false;
  for (let i = 246; i < 540; i++) {
    const prev = c!.x;
    step(life, i * dt, [obstacle]);
    assert(Math.abs(c!.x - prev) <= c!.v * dt * 0.64 + 1e-6);
    if (Math.abs(c!.z - obstacle.z) < 4.5) {
      passed = true;
      assert(c!.x - obstacle.x > 2.3);
    }
  }
  assert(passed && c!.z < obstacle.z);
});

test('approaching cars interrupt conversations while walkers prompt only a glance and a sidestep', () => {
  const life = streetLife(new T.Scene());
  life.traffic.length = 0;
  life.crowd.length = 1;
  const c = life.crowd[0],
    near = { x: c!.x + 0.39, z: c!.z - 0.79, foot: true, speed: 0 };
  const start = c!.x;
  for (let i = 0; i < 16; i++) step(life, i * dt, [near]);
  assert(c!.x < start - 0.04 && Math.abs(c!.look) > 0.1 && !c!.alert);
  const threat = { x: c!.x, z: c!.z + 8, speed: 17, yaw: 0, foot: false };
  Object.assign(c!, { talkUntil: 22, poseUntil: 22, poseStart: 0, poseAction: 'dance' });
  step(life, 0.5, [threat]);
  assert.equal(c!.mode, 'evade');
  assert.equal(c!.talkUntil, 0);
  assert.equal(c!.pose, undefined);
  assert(c!.alert > 0 && c!.witness === 0.5);
});

test('companions greet and dance together but track encounters and rewards independently', () => {
  const life = streetLife(new T.Scene());
  const a = life.crowd.find((c) => c.buddy >= 0),
    b = life.crowd[a!.buddy];
  assert.equal(b!.buddy, a!.id);
  step(life, 0.1);
  assert.equal(a!.mode, 'chat');
  assert.equal(b!.mode, 'chat');
  assert.equal(a!.pose!.action, 'wave');
  const p = vehicle(a!.x, a!.z - 1),
    g = gameFixture({ p, life, time: 1, foot: true, save: { ...fresh(), cash: 0 } });
  const social = makeSocial(g);
  assert.equal(life.neighbor(p), a);
  assert(social.act('dance'));
  step(life, 1.1, [], p);
  assert.equal(a!.pose!.action, 'dance');
  assert.equal(b!.pose!.action, 'dance');
  assert.deepEqual(g.save.social.met, [a!.local]);
  assert.equal(g.save.cash, 0);
  for (let i = 0; i < 180; i++) step(life, 14 + i * dt);
  assert(dist(a!, b!) > 0.85 && dist(a!, b!) < 1.55);
});

test('each character has one skin and shadow group with independent jump, landing and turn updates', () => {
  for (const i of [0, 1, 4, 7]) {
    const person = makePerson(i);
    assert.equal(person.children.length, 2);
    const [skin, shadow] = person.children;
    assert(skin instanceof T.SkinnedMesh && shadow instanceof T.Mesh);
    assert(skin.geometry.index!.count / 3 < (i === 0 ? 25000 : 4500));
    assert(skin.geometry.attributes.position!.count < skin.geometry.index!.count / 2);
    const alpha = () => shadow.geometry.attributes.color!.getW(0);
    assert(alpha() > 0.5);
    person.userData.update(dt, 0, 0.46, { action: 'jump', t: 0.46 });
    assert.equal(alpha(), 0);
    person.userData.look = 0.76;
    for (let n = 0; n < 60; n++) person.userData.update(dt, 0, 1 + n * dt);
    assert(alpha() > 0.5);
    assert(skin.skeleton.getBoneByName('head')!.rotation.y > 0.5);
    assert(shadow.geometry.attributes.position!.array.every(Number.isFinite));
  }
});
