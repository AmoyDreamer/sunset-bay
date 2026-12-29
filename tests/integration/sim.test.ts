import type { Point, Vehicle, Car } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { translate } from '../../modules/localization/i18n.ts';
import {
  advance,
  angle,
  cars,
  dist,
  drive,
  fresh,
  grid,
  loadGame,
  missions,
  projectRoad,
  resolve,
  route,
  span,
  startRun,
  tapes,
  vehicle,
  wrap,
} from '../../modules/simulation/sim.ts';

function close(actual: number, expected: number, delta = 1e-7) {
  assert.ok(Math.abs(actual - expected) <= delta, `${actual} differs from ${expected} by more than ${delta}`);
}
function hold(p: Vehicle, keys: string[], seconds: number, hz = 60, car = cars[0]!) {
  const input = new Set(keys);
  const frames = Math.round(seconds * hz);
  for (let i = 0; i < frames; i++) drive(p, input, 1 / hz, car);
  return p;
}
const moving = (point: Point) => ({ ...point, speed: 20 });

// Each event must fire once. These tests drive the same state transition
// function used by the renderer, with no wall clock or graphics dependencies.
for (const [id, stages] of [5, 7, 7, 9].entries()) {
  test(`mission ${id + 1} requires checkpoints in order and pays only once`, () => {
    const m = missions[id];
    assert.equal(m!.path.length, stages);
    const run = startRun(id);
    assert.equal(advance(run, moving(m!.path[1]!), 1, false), undefined);
    assert.equal(run.stage, 0, 'a later checkpoint cannot skip the previous one');
    for (let i = 0; i < stages; i++) {
      const p = moving(m!.path[i]!);
      assert.equal(advance(run, p, 1, false), i + 1 === stages ? 'won' : 'passed');
      assert.equal(run.stage, i + 1);
      assert.equal(advance(run, p, 0.1, false), undefined);
      assert.equal(run.stage, i + 1);
    }
    assert.ok(run.ended);
    const snapshot = { ...run };
    assert.equal(advance(run, moving(m!.path[0]!), 200, true), undefined);
    assert.deepEqual(run, snapshot);
  });
}

test('free exploration is untimed and Coast Run cannot time out', () => {
  const free = startRun(-1);
  advance(free, moving(missions[0]!.path[0]!), 999, true);
  assert.deepEqual(free, startRun(-1));
  const run = startRun(0);
  assert.equal(advance(run, moving(missions[0]!.path[0]!), 999, true), 'passed');
  assert.equal(run.held, 0);
});

for (const [id, seconds] of [
  [1, 90],
  [3, 135],
] as const) {
  test(`${translate('en', missions[id]!.name)} times from launch through stops and allows retries`, () => {
    const run = startRun(id);
    assert.equal(missions[id]!.limit, seconds);
    const p = vehicle();
    advance(run, p, seconds + 1, false);
    assert.equal(run.elapsed, 0);
    advance(run, moving(p), 1, false);
    advance(run, p, seconds - 1, false);
    assert.equal(run.elapsed, seconds);
    assert.equal(run.ended, false);
    assert.equal(advance(run, moving(missions[id]!.path[0]!), 0.01, false), 'failed');
    assert.equal(run.stage, 0);
    assert.equal(advance(run, p, 1, false), undefined);
    const retry = startRun(id);
    assert.equal(advance(retry, moving(missions[id]!.path[0]!), 1, false), 'passed');
    assert.equal(retry.elapsed, 1);
  });
}

test('pursuit pressure fades after escape and seven seconds of sustained proximity ends the run', () => {
  const run = startRun(2);
  const p = moving(vehicle());
  advance(run, p, 6, true);
  assert.equal(run.held, 6);
  advance(run, p, 2, false);
  assert.ok(run.held < 6 && run.held > 0);
  advance(run, p, 20, false);
  assert.equal(run.held, 0);
  assert.equal(advance(run, p, 6.75, true), undefined);
  assert.equal(advance(run, p, 0.25, true), 'failed');
  assert.equal(run.ended, true);
});

// Drive the stock vehicle using only keyboard inputs. The simulation here
// excludes traffic and police. Test actual cornering and time budgets without
// teleporting to waypoints, steering by hand or changing the car's speed.
for (const [id, mission] of missions.entries()) {
  test(`the default car finishes ${translate('en', mission.name)} with pedals and steering`, () => {
    const p = vehicle(),
      run = startRun(id);
    let target = 0,
      outcome;
    for (let frame = 0; !run.ended && frame < 60 * 150; frame++) {
      if (dist(p, mission.path[target]!) < 5.75 && target < mission.path.length - 1) target++;
      const point = mission.path[target];
      const delta = wrap(angle(p, point!) - p.yaw);
      // Enter turns at 9 m/s. Reserve 7 m for the turn and use a conservative
      // 15 m/s² braking estimate to choose the target approach speed.
      const remaining = Math.max(dist(p, point!) - 7, 0);
      const speed = Math.abs(delta) > 0.55 ? 9 : Math.min(42, Math.sqrt(9 ** 2 + 30 * remaining));
      const keys = new Set<string>();
      if (p.speed < speed) keys.add('KeyW');
      if (p.speed > speed + 1) keys.add('KeyS');
      if (Math.abs(delta) > 0.025) keys.add(delta > 0 ? 'KeyD' : 'KeyA');
      drive(p, keys, 1 / 60, cars[0]!);
      assert.ok(dist(p, projectRoad(p)) <= 6.75, 'the car must stay on the 18 m road');
      outcome = advance(run, p, 1 / 60, false);
    }
    assert.equal(outcome, 'won');
    console.info('Time without traffic or police: ' + run.elapsed.toFixed(2) + ' s');
  });
}

test('arrow keys match WASD and forward travel can transition through braking to reverse', () => {
  const a = hold(vehicle(), ['KeyW', 'KeyA'], 1);
  const b = hold(vehicle(), ['ArrowUp', 'ArrowLeft'], 1);
  assert.deepEqual(a, b);
  assert.ok(a.x < 4 && a.z < 45 && a.yaw < 0);
  const p = hold(vehicle(), ['KeyW'], 1);
  const speed = p.speed;
  hold(p, ['ArrowDown'], 0.2);
  assert.ok(p.braking && p.speed > 0 && p.speed < speed);
  hold(p, ['KeyS'], 3);
  assert.ok(p.speed < 0 && p.z > 45);
  hold(p, ['Space'], 2);
  assert.equal(p.speed, 0);
});

test('three cars have distinct speed limits and nitro exceeds them, cools down and recharges', () => {
  for (const car of cars) {
    const p = hold(vehicle(), ['KeyW'], 12, 60, car);
    close(p.speed, car.v);
    hold(p, ['KeyW', 'ShiftLeft'], 2, 60, car);
    assert.ok(p.boost && p.speed > car.v);
    close(p.nitro, 0.5);
    hold(p, [], 1, 60, car);
    assert.equal(p.boost, false);
    close(p.nitro, 0.5);
    hold(p, [], 18, 60, car);
    assert.equal(p.nitro, 1);
    assert.equal(p.speed, 0);
  }
});

test('the handbrake increases drift and blocks nitro and released steering returns to center', () => {
  const p = hold(vehicle(-180, 0), ['KeyW'], 3);
  const normal = hold({ ...p }, ['KeyD'], 0.4);
  hold(p, ['KeyD', 'KeyW', 'Space', 'ShiftRight'], 0.4);
  assert.ok(p.slide > normal.slide && p.yaw > normal.yaw && p.speed < normal.speed);
  assert.equal(p.boost, false);
  assert.equal(p.nitro, 1);
  hold(p, [], 1.5);
  close(p.steer, 0, 0.001);
  close(p.slide, 0, 0.001);
});

test('sand slows the sports car while the off-road vehicle retains road performance', () => {
  const run = (x: number, car: Car) => hold(vehicle(x, 0), ['KeyW'], 4, 60, car).speed;
  const suv = cars.find((c) => c.type === 'suv');
  assert.ok(suv);
  close(run(30, suv), run(4, suv));
  assert.ok(run(30, cars[0]!) < run(4, cars[0]!));
});

test('four seconds of driving at 30, 60, 120 and 144 Hz finish within one meter', () => {
  function simulate(hz: number) {
    const p = vehicle(-200, 200);
    hold(p, ['KeyW'], 2, hz);
    hold(p, ['KeyW', 'KeyD'], 0.5, hz);
    hold(p, ['KeyW'], 1, hz);
    return hold(p, ['Space'], 0.5, hz);
  }
  const reference = simulate(144);
  for (const hz of [30, 60, 120]) {
    const p = simulate(hz);
    assert.ok(dist(p, reference) < 1);
    close(p.speed, reference.speed, 0.1);
    close(p.yaw, reference.yaw, 0.01);
  }
});

test('building collisions across negative grid boundaries push the nose back outside the wall', () => {
  const wall = { x: -30, z: -30, w: 12, d: 2 };
  const far = { x: -450, z: 270, w: 20, d: 20 };
  const near = grid([wall, far]);
  for (const x of [-31, -29]) {
    const p = { ...vehicle(x, -27.3), speed: 22 };
    const candidates = near(p.x, p.z);
    assert.ok(candidates.includes(wall) && !candidates.includes(far));
    close(resolve(p, candidates), 22);
    assert.ok(p.speed < 0 && p.z > -27);
    close(resolve(p, candidates), 0);
  }
});

test('pedestrians can escape walls and tangential driving causes no rebound', () => {
  const wall = { x: 0, z: 0, w: 2, d: 12 };
  const person = { ...vehicle(0.7, 0), speed: 3 };
  resolve(person, [wall], true);
  assert.ok(person.x > 1 && person.x < 1.5);
  assert.equal(person.speed, 3);
  const car = { ...vehicle(1.65, 0), speed: 17 };
  close(resolve(car, [wall]), 0);
  close(car.x, 2);
  close(car.speed, 17);
});

test('the drivable boundary holds at all four corners regardless of vehicle heading', () => {
  for (const x of [-1740, 80])
    for (const z of [-820, 820]) {
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
        const p = vehicle(x, z, angle);
        resolve(p, []);
        for (const offset of [-1.24, 1.24]) {
          const a = p.x + offset * Math.sin(angle);
          const b = p.z - offset * Math.cos(angle);
          assert.ok(a >= -1632.0001 && a <= 44.0001 && Math.abs(b) <= 732.0001);
        }
      }
    }
});

test('navigation uses intersections between parallel streets and clears the route on cancel', () => {
  const p = { x: -10, z: 0 };
  assert.deepEqual(route(p, null), []);
  close(span(route(p, p)), 0);
  close(span(route(p, { x: -33, z: 0 })), 23);
  close(span(route(p, { x: -10, z: 90 })), 110);
  const a = { x: 33, z: 111 };
  close(dist(projectRoad(a), { x: 0, z: 111 }), 0);
});

test('routes between mission junctions and tapes connect without cutting through blocks', () => {
  const points = [...missions.flatMap((m) => m.path), ...tapes].map(projectRoad);
  for (const start of points)
    for (const end of points) {
      const path = route(start, end);
      close(dist(path[0]!, start), 0);
      close(dist(path.at(-1)!, end), 0);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i];
        assert.ok(dist(a!, b!) > 0);
        assert.ok((a!.x === b!.x && a!.x % 90 === 0) || (a!.z === b!.z && a!.z % 90 === 0));
        assert.ok(b!.x >= -540 && b!.x <= 0 && Math.abs(b!.z) <= 360);
      }
    }
});

const storage = (raw: string) => ({ getItem: () => raw });
const restore = (value: unknown) => loadGame(storage(JSON.stringify(value)));

test('disabled storage, missing saves, corrupt JSON and invalid vehicles recover safely', () => {
  assert.deepEqual(
    loadGame({
      getItem() {
        throw new Error('storage unavailable');
      },
    }),
    fresh(),
  );
  for (const raw of [null, '', '{', 'null', '[]']) assert.deepEqual(loadGame(storage(raw!)), fresh());
  for (const patch of [
    { cash: -1 },
    { cash: 4.5 },
    { owned: [] },
    { selected: 2 },
    { selected: 77 },
    { colors: [0, 1, 128] },
    { records: null },
    { tapes: 'invalid' },
  ])
    assert.deepEqual(restore({ ...fresh(), ...patch }), fresh());
});

test('new saves have independent garages, records and collections', () => {
  const a = fresh();
  const b = fresh();
  a.owned[1] = true;
  a.colors[0] = 2;
  a.records[0] = 45;
  a.tapes.push(0);
  assert.deepEqual(b, fresh());
});

test('reload preserves four precise race times, vehicles, paint, settings and collectibles', () => {
  const saved = {
    ...fresh(),
    cash: 380,
    owned: [true, true, false],
    selected: 1,
    colors: [5, 6, 1],
    records: { 0: 39.32, 1: 76.4, 2: 91, 3: 132.12 },
    tapes: [0, 3, 11],
    quality: 2,
    audio: false,
    radio: 1,
  };
  let key;
  const loaded = loadGame({
    getItem(k) {
      key = k;
      return JSON.stringify(saved);
    },
  });
  assert.equal(key, 'sunset-bay-v1');
  assert.deepEqual(loaded, saved);
});

test('invalid vehicle indices, types and out-of-range settings cannot enter game state', () => {
  for (const patch of [
    { selected: 'length' },
    { owned: [true, 'false', false] },
    { colors: [0, 1, 'length'] },
    { radio: 3 },
    { quality: -1 },
    { audio: 'yes' },
  ]) {
    const game = restore({ ...fresh(), ...patch });
    for (const k of Object.keys(patch) as (keyof typeof game)[]) assert.deepEqual(game[k], fresh()[k], k);
  }
});

test('duplicate or invalid tape IDs do not count toward progress', () => {
  for (const ids of [[1, 1], [-1], [tapes.length], ['3'], [1.5]]) {
    const loaded = restore({ ...fresh(), tapes: ids });
    assert.equal(new Set(loaded.tapes).size, loaded.tapes.length);
    assert.ok(loaded.tapes.every((i) => Number.isInteger(i) && i >= 0 && i < tapes.length));
  }
});

test('records require positive times in seconds and valid mission IDs', () => {
  for (const records of ['bad', [], { 0: -5 }, { 1: 'fast' }, { 4: 90 }, { 3: null }]) {
    const loaded = restore({ ...fresh(), records });
    assert.deepEqual(loaded.records, {});
  }
});
