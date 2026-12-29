import type { Team, Kind } from '../../modules/room/team.ts';
import type { Session } from '../../apps/game/network/packets.ts';

import type { Point } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { database } from '../fixtures/room-db.ts';
import { handle } from '../../apps/worker/worker.ts';
import { operations, assigned, laneStart } from '../../modules/room/operations.ts';
import {
  destinations,
  projectRoad,
  route,
  district,
  cityBounds,
  dist,
} from '../../modules/simulation/sim.ts';

const pos = (point: Point, speed = 0) => ({
  ...point,
  yaw: 0,
  speed,
  inside: null,
  model: 0,
  paint: 0,
  car: { ...point, yaw: 0 },
  foot: false,
});
async function crew(kind: Kind | 'invalid') {
  const db = database();
  let now = 100;
  const join = async (name: string, code?: string) =>
    (await handle(db, { t: 'join', name, code }, ++now)).joined!;
  const a = await join('岚'),
    b = await join('汐', a.code);
  const call = (id: Session, t: string, packet = {}) => handle(db, { ...id, t, ...packet }, ++now);
  await call(b, 'ready', { value: true });
  const started = await call(a, 'team', { kind, op: 'start' });
  const request = (user: Session, t: Team, op: string, body?: object) =>
    call(user, 'team', { rev: t.rev, run: t.id, op, ...body });
  const enter = (user: Session, t: Team, index: number, speed?: number) =>
    request(user, t, 'gate', { index, p: pos(operations[kind as Kind].path[index]!, speed) });
  return {
    a,
    b,
    join,
    call,
    request,
    enter,
    get t() {
      assert(started.room?.team);
      return started.room.team;
    },
    started,
    advance: (ms: number) => (now += ms),
  };
}
test('the expanded 5.0 road network connects five new landmark arrivals to the main routes', () => {
  const { east, west, north, south } = cityBounds;
  assert.equal(((east - west) * (south - north)) / 8100, 288);
  assert.deepEqual(
    destinations.map((d) => district(d)),
    ['云港机场', '滨河新城', '赤岩峡谷', '海角工业区', '南湾度假区'],
  );
  for (const d of destinations) {
    assert.deepEqual(projectRoad(d.approach), d.approach);
    const path = route({ x: 0, z: 0 }, d.approach);
    assert.equal(dist(path.at(-1)!, d.approach), 0);
    for (let i = 1; i < path.length; i++)
      assert.ok(path[i]!.x === path[i - 1]!.x || path[i]!.z === path[i - 1]!.z);
  }
});
test('Airport Relay requires driver changes, excludes sprints and ignores stale retries', async () => {
  const c = await crew('relay');
  let t = c.t;
  assert.ok((await c.call(c.a, 'start')).error);
  assert.ok((await c.enter(c.a, t, 2)).error);
  const first = await c.enter(c.a, t, 0, 23);
  assert.equal(first.room!.team!.gate, 1);
  assert.deepEqual((await c.enter(c.b, t, 0)).room!.team, first.room!.team);
  t = first.room!.team!;
  assert.ok((await c.enter(c.a, t, 1)).error);
  for (let i = 1; i < 5; i++) {
    c.advance(2400);
    await c.call(c.a, 'sync');
    await c.call(c.b, 'sync');
    t = (await c.enter(i % 2 ? c.b : c.a, t, i, 26)).room!.team!;
    assert.equal(t.gate, i + 1);
  }
  assert.equal(t.chapter, 6);
  assert.ok(t.elapsed! >= 9600);
  assert.deepEqual((await c.call(c.b, 'sync')).room!.team, t);
  assert.ok((await c.request(c.a, t, 'stop')).error);
});
test('Power Surge supports role swaps but needs two players and rejects rushed or solo claims', async () => {
  const c = await crew('grid');
  let t = c.t;
  assert.equal(assigned(t, c.b.id, 1), 1);
  assert.equal(assigned(t, c.a.id, 0), 0);
  assert.ok((await c.enter(c.a, t, 1, 5)).error);
  assert.ok((await c.enter(c.b, t, 2)).error);
  t = (await c.enter(c.a, t, 1)).room!.team!;
  assert.equal(assigned(t, c.a.id, 0), 2);
  assert.equal(assigned(t, c.b.id, 1), 0);
  assert.ok((await c.enter(c.a, t, 0)).error);
  assert.ok((await c.enter(c.b, t, 1)).error);
  t = (await c.enter(c.b, t, 0)).room!.team!;
  assert.equal(t.gate, 1);
  assert.deepEqual(t.pads, []);
  t = (await c.enter(c.a, t, 2)).room!.team!;
  assert.ok((await c.enter(c.a, t, 2)).error);
  t = (await c.enter(c.b, t, 2)).room!.team!;
  assert.equal(t.chapter, 6);
});
test('missions support retries and substitutions and reject unready or invalid starts', async () => {
  assert.ok((await crew('invalid')).started.error);
  const c = await crew('relay');
  let t = c.t;
  const starts = Array.from({ length: 6 }, (_, i) => laneStart(t, i));
  for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) assert.ok(dist(starts[i]!, starts[j]!) >= 3);
  t = (await c.enter(c.b, t, 0)).room!.team!;
  await c.call(c.b, 'leave');
  assert.ok((await c.enter(c.a, t, 1)).error);
  const late = await c.join('后来者', c.a.code);
  t = (await c.enter(late, t, 1)).room!.team!;
  assert.equal(t.gate, 2);
  for (let i = 0; i < 17; i++) {
    c.advance(5600);
    await c.call(c.a, 'sync');
    await c.call(late, 'sync');
  }
  t = (await c.enter(c.a, t, 2)).room!.team!;
  assert.equal(t.fail, 1);
  assert.equal(t.start, null);
  assert.equal(t.gate, 0);
  assert.ok((await c.request(late, t, 'stop')).error);
  assert.equal((await c.request(c.a, t, 'stop')).room!.team, null);
});

test('teammates can retry once after timeout even when the connected host is paused', async () => {
  for (const kind of ['relay', 'grid'] as const) {
    const c = await crew(kind);
    const t = (await c.enter(c.a, c.t, 0, 0)).room!.team!;
    assert.ok((await c.request(c.b, t, 'retry')).error);
    for (let i = 0; i <= operations[kind].limit / 5; i++) {
      c.advance(5000);
      await c.call(c.a, 'sync');
      await c.call(c.b, 'sync');
    }
    const retry = (await c.request(c.b, t, 'retry')).room!.team!;
    assert.equal(retry.start, null);
    assert.equal(retry.fail, 1);
    assert.deepEqual((await c.request(c.a, t, 'retry')).room!.team, retry);
  }
});
