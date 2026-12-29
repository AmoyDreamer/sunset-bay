import { vehicle } from '../../modules/simulation/sim.ts';

type Life = ReturnType<typeof streetLife>;
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { streetLife } from '../../apps/game/gameplay/life.ts';
import { residentProfile } from '../../apps/game/gameplay/social.ts';
import { makePerson } from '../../apps/game/render/people.ts';
import { district, dist } from '../../modules/simulation/sim.ts';
import { packCity, unpackCity, vicinity, gestures } from '../../modules/protocol/streampack.ts';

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
const observer = { x: -534, z: 240, speed: 0, yaw: 0 };
const step = (
  life: Life,
  t: number,
  others: NonNullable<Parameters<Life['update']>[8]> = [],
  p: { x: number; z: number; speed?: number; yaw?: number } = observer,
) =>
  life.update(
    dt,
    t,
    { ...vehicle(), ...p },
    false,
    false,
    () => [],
    () => {},
    null,
    others,
  );
function sidewalk() {
  const life = streetLife(new T.Scene());
  life.traffic.length = 0;
  life.crowd.length = 1;
  const c = life.crowd[0];
  Object.assign(c!, {
    x: 11.6,
    z: 24,
    home: 11.6,
    road: 0,
    center: 45,
    sign: -1,
    buddy: -1,
    pace: 1.2,
    activity: null,
  });
  return { life, c };
}

test('resident IDs, positions and errands are stable and both snapshots index all 592 entities', () => {
  const life = streetLife(new T.Scene());
  const { traffic, crowd, police } = life;
  assert.deepEqual([traffic.length, crowd.length, police.length], [270, 320, 2]);
  assert.equal(traffic.filter((c) => !c.sign).length, 40);
  assert.equal(traffic[64]!.x, -1077.8);
  assert(Math.abs(crowd[204]!.x + 78.2075974366162) < 1e-7);
  assert.equal(crowd[205]!.x, -1338.86);
  assert.equal(residentProfile(crowd[204]!)[0], '阿纪');
  const areas: Record<string, number> = {};
  for (const c of crowd.slice(205)) {
    const name = district(c);
    assert.equal(c.neighborhood, name);
    areas[name] = (areas[name] || 0) + 1;
  }
  assert.deepEqual(areas, { 云港机场: 27, 滨河新城: 23, 赤岩峡谷: 20, 海角工业区: 18, 南湾度假区: 27 });
  assert.equal(new Set(crowd.slice(205).map((c) => residentProfile(c)[0])).size, 15);
  for (const group of [traffic, crowd, police]) group.forEach((c, i) => assert.equal(c.id, i));
  const all = [...traffic, ...crowd, ...police];
  const original = packCity(life, { weather: 1, night: false }, 0, 11);
  const full = unpackCity(original, life);
  const part = unpackCity(vicinity(original, crowd[205]), life);
  assert(part!.partial);
  all.forEach((c, i) => {
    assert(dist(c, full!.units[i]!) < 0.015);
    if (part!.units[i]) assert.deepEqual(part!.units[i], full!.units[i]);
  });
  assert(part!.units[traffic.length + 205]);
});

test('drivers anticipate merging players and braking traffic without slowing at matched speeds', () => {
  const life = streetLife(new T.Scene());
  life.crowd.length = 0;
  life.traffic.length = 1;
  const c = life.traffic[0];
  assert(c && c.sign !== 0);
  const probe = (x: number, speed: number, turnRate: number, braking: boolean) => {
    Object.assign(c!, { x: 2.2, z: 46, v: 10, cruise: 10, target: 10, plan: 0 });
    step(life, 0, [Object.freeze({ x, z: 34, speed, yaw: 0, turnRate, braking, foot: false })]);
    return c.target;
  };
  assert.equal(probe(-3, 6, 0, false), 10);
  assert(probe(-3, 6, 2, false) < 9);
  assert.equal(probe(2.2, 10, 0, false), 10);
  assert(probe(2.2, 10, 0, true) < 7);
});

test('pedestrians on green check approaching traffic and ignore vehicles moving away', () => {
  const { life, c } = sidewalk();
  Object.assign(c!, { z: 12, canCross: true });
  const car = { x: 6.6, z: 54, yaw: 0, speed: 30, foot: false };
  step(life, 12.1, [car]);
  assert.equal(c!.mode, 'wait');
  step(life, 12.1 + dt, [{ ...car, yaw: Math.PI }]);
  assert.equal(c!.mode, 'cross');
});

test('pedestrians dodge oncoming runners nearly four meters away and ignore retreating runners', () => {
  const { life, c } = sidewalk();
  const runner = { x: 11.6, z: 20.1, yaw: 0, speed: 3.5, foot: true };
  step(life, 2, [runner]);
  assert.equal(c!.vx, 0);
  step(life, 2 + dt, [{ ...runner, yaw: Math.PI }]);
  assert(c!.vx > 0.3);
});

test('residents respond to remote waves and dances but yield to danger, local chat and disconnects', () => {
  for (const action of ['wave', 'dance']) {
    const { life, c } = sidewalk();
    const other = Object.freeze({ x: 12, z: 22.9, foot: true, pose: Object.freeze({ action }) });
    for (let i = 0; i < 10; i++) step(life, dt * i, [other]);
    assert.equal(c!.mode, 'greet');
    assert.equal(c!.pose!.action, action);
    assert(c!.pose!.t > 0.1);
    assert.equal(c!.asked, -Infinity);
    const packet = packCity(life, { weather: 1, night: false }, dt * 10, 1);
    assert.equal(gestures[unpackCity(packet, life)!.units[0]!.flag >> 2], action);
    if (action === 'wave') {
      step(life, 0.2, [other, { x: 11.5, z: 33, yaw: 0, speed: 15, foot: false }]);
      assert.equal(c!.mode, 'evade');
      assert(!c!.pose);
    } else {
      c!.talkUntil = 3;
      step(life, 0.2, [other], { x: 12, z: 25 });
      assert.equal(c!.mode, 'talk');
      assert(!c!.reply);
    }
  }
  const { life, c } = sidewalk();
  step(life, 1, [{ x: 12, z: 23, foot: true, pose: { action: 'dance' } }]);
  step(life, 1.6);
  assert.equal(c!.mode, 'walk');
});

test('footfalls follow terrain, ankles lift after push-off and independent bones animate blinks', () => {
  const p = makePerson();
  const skin = p.children[0];
  assert(skin instanceof T.SkinnedMesh);
  const skeleton = skin.skeleton;
  const eyes = skeleton.getBoneByName('eyes');
  p.userData.update(dt, 0, 3.107);
  assert(eyes!.scale.y < 0.1);
  p.userData.update(dt, 0, 3.4);
  assert(eyes!.scale.y > 0.95);
  const foot = skeleton.getBoneByName('footR');
  for (const speed of [1.6, 6.8]) {
    let last = null,
      contacts = 0,
      lift = 0;
    for (let i = 0; i < 240; i++) {
      p.position.z -= speed * dt;
      p.userData.update(dt, speed, i * dt);
      p.updateMatrixWorld(true);
      if (i < 60) continue;
      const a = foot!.getWorldPosition(new T.Vector3());
      lift = Math.max(lift, a.y);
      assert(a.y > 0.083);
      if (Math.abs(a.y - 0.084) < 0.0003) {
        if (last) {
          assert(Math.abs(a.z - last.z) < 0.0001);
          contacts++;
        }
        last = a;
      } else last = null;
    }
    assert(contacts > 5);
    assert(lift > (speed > 5 ? 0.35 : 0.16));
  }
});

test('drivers wait for a gap when a player approaches fast from behind in the passing lane', () => {
  const life = streetLife(new T.Scene());
  life.crowd.length = 0;
  life.traffic.length = 1;
  const c = life.traffic[0];
  Object.assign(c!, { x: 2.2, z: 46, v: 10, cruise: 10, target: 10, plan: 0 });
  const parked = { x: 11, z: 26, foot: true, car: { x: 2.2, z: 26 } };
  const closing = { x: 6.6, z: 67, yaw: 0, speed: 28, foot: false };
  step(life, 0, [parked, closing]);
  assert(!c!.passing && c!.x === 2.2);
  c!.plan = 0;
  step(life, dt, [parked]);
  assert(c!.passing && c!.x > 2.2);
});

test('drivers yield before a pedestrian enters the lane and resume cruising once clear', () => {
  const life = streetLife(new T.Scene());
  life.crowd.length = 1;
  life.traffic.length = 1;
  const c = life.traffic[0],
    person = life.crowd[0];
  Object.assign(c!, { x: 2.2, z: 46, v: 10, cruise: 10, target: 10, plan: 0 });
  Object.assign(person!, { x: 6.7, z: 34, crossing: -1, vx: -3.06, buddy: -1 });
  step(life, 0);
  assert(c!.braking && c!.mode === 'yielding');
  c!.plan = 0;
  person!.x = -4;
  step(life, dt);
  assert(!c!.braking && String(c!.mode) === 'cruise');
});
