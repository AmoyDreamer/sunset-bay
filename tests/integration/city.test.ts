import { test } from 'vitest';
import assert from 'node:assert/strict';
import { translate } from '../../modules/localization/i18n.ts';
import * as T from 'three';
import { streetLife } from '../../apps/game/gameplay/life.ts';
import { buildCity } from '../../apps/game/render/buildings.ts';
import { streets } from '../../apps/game/render/world.ts';
import { buildCoast } from '../../apps/game/render/coast.ts';
import {
  advance,
  canArrest,
  angle,
  cars,
  dist,
  drive,
  grid,
  missions,
  resolve,
  startRun,
  tapes,
  vehicle,
  wrap,
  guidance,
} from '../../modules/simulation/sim.ts';

// Only texture paint operations are stubbed. Build the same geometry, actors,
// road layout and collision boxes used by the WebGL client.
const ctx = new Proxy(
  {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 90 }),
  },
  { get: (obj, k) => Reflect.get(obj, k) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => ctx }) },
  writable: true,
  configurable: true,
});
const scene = new T.Scene();
const city = buildCity(scene),
  coast = buildCoast(scene);
const boxes = [...streets(scene), ...coast.colliders, ...city.colliders];
const near = grid(boxes);
test('every tape is reachable on foot and every checkpoint admits a car', () => {
  for (const t of tapes) {
    const p = vehicle(t.x, t.z);
    resolve(p, near(t.x, t.z), true);
    assert.ok(dist(t, p) < 0.5);
  }
  for (const m of missions)
    for (const t of m.path) {
      const p = vehicle(t.x, t.z);
      resolve(p, near(t.x, t.z));
      assert.ok(dist(t, p) < 0.5);
    }
});
test('navigation warns before a junction and suggests a U-turn after a missed turn', () => {
  const r = startRun(1),
    target = missions[1]!.path[0];
  assert.equal(guidance(r, vehicle(), target)!.dir, -1);
  assert.equal(guidance(r, vehicle(2, -30), target)!.dir, 2);
});
test('stopping during a chase lets police catch up and end the run', () => {
  const life = streetLife(new T.Scene()),
    p = vehicle(),
    run = startRun(2);
  run.moving = true;
  let state;
  for (let f = 0; f < 1600 && !run.ended; f++) {
    const range = life.update(1 / 90, f / 90, p, true, true, near, () => {});
    state = advance(run, p, 1 / 90, canArrest(range, p));
  }
  assert.equal(state, 'failed');
});
for (const [id, mission] of missions.entries()) {
  // V8 coverage slows full-city replays on shared runners. Keep the 90 Hz frame cap and game clock independent.
  test(
    `${translate('en', mission.name)} finishes on autopilot with traffic, buildings and police`,
    { timeout: 60_000 },
    () => {
      const p = vehicle(),
        run = startRun(id),
        life = streetLife(new T.Scene()),
        dt = 1 / 90;
      let target = 0,
        outcome,
        hits = 0;
      for (let frame = 0; !run.ended && frame < 90 * 160; frame++) {
        if (dist(p, mission.path[target]!) < 6 && target < mission.path.length - 1) target++;
        const point = mission.path[target],
          delta = wrap(angle(p, point!) - p.yaw);
        const remaining = Math.max(dist(p, point!) - 7, 0);
        const limit = Math.abs(delta) > 0.55 ? 9 : Math.min(42, Math.sqrt(81 + 30 * remaining));
        const keys = new Set<string>();
        if (p.speed < limit) keys.add('KeyW');
        if (p.speed > limit + 1) keys.add('KeyS');
        if (Math.abs(delta) > 0.02) keys.add(delta > 0 ? 'KeyD' : 'KeyA');
        drive(p, keys, dt, cars[0]!);
        const range = life.update(dt, frame * dt, p, true, id === 2 && run.moving, near, () => hits++);
        resolve(p, near(p.x, p.z, 4));
        outcome = advance(run, p, dt, canArrest(range, p));
      }
      console.info(JSON.stringify({ seconds: run.elapsed, completed: run.stage, hits }));
      assert.equal(outcome, 'won');
    },
  );
}
import { recoveryPoint } from '../../modules/simulation/sim.ts';
test('resets at all four edges face the city in the right lane', () => {
  for (const [x, z, yaw] of [
    [-90, -720, 0],
    [-90, 720, Math.PI],
    [0, 90, Math.PI / 2],
    [-1620, 90, -Math.PI / 2],
  ] as const) {
    const p = recoveryPoint(vehicle(x, z, yaw));
    const right = (p.x - x) * Math.cos(p.yaw) + (p.z - z) * Math.sin(p.yaw);
    assert.ok(right > 3.5 && Math.abs(wrap(yaw - p.yaw)) > 3);
  }
});
test('nearby police cannot stop a fleeing car at high speed', () => {
  assert.equal(canArrest(5, { speed: 33 }), false);
  assert.equal(canArrest(5, { speed: 1 }), true);
  assert.equal(canArrest(35, { speed: 1 }), false);
});
