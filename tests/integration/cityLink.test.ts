import type { Room } from '../../apps/game/network/packets.ts';
import type { Game } from '../../apps/game/state.ts';
import { createHub } from '../../modules/room/hub.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';

import { packCity, unpackCity } from '../../modules/protocol/streampack.ts';
import { cityLink } from '../../apps/game/network/cityLink.ts';
import { handle } from '../../apps/worker/worker.ts';
import { database } from '../fixtures/room-db.ts';

function populate(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    x: -3.867 - i * 4.3,
    z: -478.754 + i * 4.5,
    yaw: -0.15,
    v: 7.91,
    braking: i % 3 === 0,
    speed: 11.1,
    body: { visible: true },
    pose: { action: 'dance' },
    crossing: 1,
  }));
}
const city = () => ({ traffic: populate(184), crowd: populate(205), police: populate(2) });
const snapshot = packCity(city(), { weather: 2, night: true }, 3.125, 39);
test('All 391 actors fit in one small city packet, including pedestrian poses and brake lights', () => {
  const frame = unpackCity(snapshot, city());
  assert.equal(snapshot.length, 3668);
  assert.equal(frame!.units.length, 391);
  assert.equal(frame!.time, 3.125);
  assert.equal(frame!.units[0]!.flag, 1);
  assert.equal(frame!.units[184]!.flag, 10);
  assert.equal(frame!.units[390]!.flag, 1);
  assert.ok(Math.abs(frame!.units[100]!.x - city().traffic[100]!.x) <= 0.0101);
  assert.ok(Math.abs(frame!.units[0]!.v - 7.91) <= 0.11);
  assert.equal(unpackCity(snapshot.slice(4), city()), null);
  assert.equal(unpackCity(snapshot, { ...city(), traffic: [] }), null);
});
test('Role changes stop stale packets, allow new hosts and preserve local weather', () => {
  const g = { life: city(), time: 1, save: { weather: 0, night: false } };
  const link = cityLink(g as unknown as Game);
  link.role('first', false);
  link.accept(snapshot, 0);
  assert.ok(link.following);
  assert.equal(g.save.weather, 2);
  link.accept(packCity(g.life, { weather: 1, night: true }, 4, 37), 0);
  assert.equal(link.version, 39);
  link.role('next', false);
  link.accept(packCity(g.life, { weather: 1, night: true }, 1, 1), 0);
  assert.equal(g.save.weather, 1);
  link.role('self', true);
  const first = link.sample();
  assert.equal(first, link.sample());
  g.save.night = false;
  assert.notEqual(first, link.sample());
  link.accept(snapshot, 0);
  assert.equal(g.save.night, false);
  link.restore();
  assert.deepEqual(g.save, { weather: 0, night: false });
});
test('Room hub shares only the host city and preserves the co-op run across handover', () => {
  let time = 90;
  const hub = createHub(() => time);
  const link = (code: string, name: string) => {
    const m = {} as { send: (msg: object) => void; joined: { code: string; id: string }; room: Room };
    m.send = hub.connect((p) => Object.assign(m, { [p.t]: p })).receive;
    m.send({ t: 'join', name, code });
    return m;
  };
  const a = link('', '鸥'),
    b = link(a.joined.code, '海风');
  const p = {
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    foot: true,
    inside: 0,
    model: 0,
    paint: 0,
    car: { x: 0, z: 0, yaw: 0 },
  };
  a.send({ t: 'move', p, city: snapshot });
  b.send({ t: 'move', p, city: packCity(city(), { weather: 0, night: false }, 1, 1) });
  b.send({ t: 'ready', value: true });
  a.send({ t: 'team', op: 'start' });
  const run = b.room.team!.id;
  assert.equal(b.room.city, snapshot);
  b.send({ t: 'team', op: 'scene', run, p, rev: 1 });
  assert.equal(a.room.team!.chapter, 1);
  a.send({ t: 'leave' });
  time += 70;
  hub.tick();
  assert.equal(b.room.host, b.joined.id);
  assert.equal(b.room.city, null);
  const c = link(b.joined.code, '岛');
  assert.equal(c.room.team!.id, run);
  assert.equal(c.room.team!.chapter, 1);
});
test('Acknowledged city does not repeat across HTTPS polls, next frame still arrives', async () => {
  const db = database();
  const a = (await handle(db, { t: 'join', name: '蓝' })).joined;
  const b = (await handle(db, { t: 'join', name: '金', code: a!.code })).joined;
  await handle(db, { ...a, t: 'sync', city: snapshot });
  const query = { ...b, t: 'sync', seenCity: a!.id + snapshot.slice(0, 20) };
  assert.equal((await handle(db, query)).room!.city, null);
  const next = packCity(city(), { weather: 2, night: true }, 4.225, 40);
  await handle(db, { ...a, t: 'sync', city: next });
  assert.equal((await handle(db, query)).room!.city, next);
});
