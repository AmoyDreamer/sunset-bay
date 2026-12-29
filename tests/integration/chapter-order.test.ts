import assert from 'node:assert/strict';
import { test, vi, type TestContext } from 'vitest';
import { cloudRoom } from '../../apps/game/network/internet.ts';
import type { Room } from '../../apps/game/network/packets.ts';
import type { Team } from '../../modules/room/team.ts';
import { sampleState } from '../fixtures/network.ts';
import { stalledClock } from '../fixtures/stalled-clock.ts';
import { agreedStory, assertChaseLaunch } from '../fixtures/story-progress.ts';

const fourth: Team = {
  id: 'story',
  chapter: 3,
  rev: 8,
  changed: 800,
  gate: 0,
  driver: 'Guest',
  fail: 0,
  start: null,
  ending: null,
};
const fifth: Team = { ...fourth, chapter: 4, rev: 9, changed: 900 };
const driving: Team = { ...fifth, rev: 10, changed: 1000, start: 1000, driver: 'Host' };
const nextRun: Team = { ...fourth, id: 'next', rev: 1, chapter: 0, changed: 1300 };

test('the six current snapshots can agree after a driver has already started chapter five', () => {
  const seats = Array.from({ length: 6 }, () => ({ ...driving }));
  assert.deepEqual(agreedStory(fifth, seats), driving);
  assert.deepEqual(agreedStory(driving, seats), driving);
  assert.equal(agreedStory(fifth, [fifth, ...seats.slice(1)]), null);
  assert.equal(agreedStory(fifth, [null, ...seats.slice(1)]), null);
});

test('chapter checks cannot pass on a stale, divergent, restarted or unrelated story', () => {
  assert.equal(agreedStory(fifth, []), null);
  for (const invalid of [
    fourth,
    { ...driving, id: 'other' },
    { ...driving, chapter: 5 },
    { ...driving, gate: 1 },
    { ...driving, fail: 1 },
    { ...driving, rev: 11 },
    { ...driving, start: null },
    { ...driving, ending: 1 },
    { ...driving, kind: 'relay' as const },
  ]) {
    assert.equal(agreedStory(fifth, [invalid, invalid]), null);
  }
  assert.equal(agreedStory(driving, [driving, { ...driving, gate: 1 }]), null);
  assert.equal(agreedStory(fourth, [{ ...fourth, rev: 9, changed: 900, start: 900 }]), null);
});

test('a slow render sample can outlive the first chase without starting it twice', () => {
  const launch = { op: 'roll', team: driving };
  const caught = { ...driving, rev: 11, changed: 13645, start: null, fail: 1 };
  const retry = { op: 'retry', team: caught };
  assertChaseLaunch(fifth, [launch]);
  assertChaseLaunch(fifth, [launch, retry]);
  assertChaseLaunch(fifth, [launch, { op: 'retry', team: { ...caught, changed: 8000 } }]);
  for (const events of [
    [],
    [retry],
    [launch, launch],
    [launch, retry, launch],
    [launch, { op: 'gate', team: caught }],
    [{ op: 'roll', team: { ...driving, gate: 1 } }],
    [{ op: 'roll', team: { ...driving, rev: 11 } }],
    [{ op: 'roll', team: fifth }],
  ])
    assert.throws(() => assertChaseLaunch(fifth, events));
  for (const invalid of [
    { changed: 7999 },
    { fail: 0 },
    { rev: 12 },
    { chapter: 5 },
    { start: 1000 },
    { gate: 1 },
    { driver: 'Other' },
    { id: 'next' },
  ])
    assert.throws(() => assertChaseLaunch(fifth, [launch, { op: 'retry', team: { ...caught, ...invalid } }]));
});

// The Worker timestamps requests before awaiting storage. Two reads can
// observe the same story in a different order from the request timestamps.
async function session(ctx: TestContext) {
  const advance = stalledClock(ctx);
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const pending: { signal: AbortSignal; resolve: (res: Response) => void; op: unknown }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((_, { signal, body } = {}) => {
    const { promise, resolve, reject } = Promise.withResolvers<Response>();
    signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
    pending.push({ resolve, signal: signal!, op: JSON.parse(String(body)).op });
    return promise;
  });
  const received: Room[] = [];
  const deliveries: string[] = [];
  const code = 'ABCDEF';
  const client = cloudRoom(
    { t: 'join', name: 'Guest', code },
    (msg, change) => {
      if (msg.t === 'room') {
        received.push(msg);
        deliveries.push(change ?? 'room');
      }
    },
    assert.fail,
  );
  ctx.onTestFinished(() => client.close());
  async function reply(index: number, time: number, team: Team | null, migrated = false) {
    const players = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
      id,
      name: id,
      online: !migrated || id !== 'a',
      ready: false,
      state: null,
    }));
    const room: Room = {
      t: 'room',
      code,
      host: migrated ? 'b' : 'a',
      players,
      time,
      team,
      city: null,
      race: null,
    };
    const joined = index === 0 ? { t: 'joined', id: 'c', code, token: 'guest' } : undefined;
    pending[index]!.resolve(Response.json({ room, joined }));
    await new Promise((resolve) => setImmediate(resolve));
    return received.at(-1)!;
  }
  function tick(ms: number) {
    now += ms;
    advance(ms);
  }
  tick(540);
  await reply(0, 850, fourth);
  // Start overlapping polls before either can answer.
  tick(280);
  tick(280);
  assert.ok(pending.length >= 4, 'three simultaneous polls required');
  return { client, pending, received, reply, deliveries };
}

for (const [order, time] of [
  ['tied timestamps', 1100],
  ['different timestamps', 1200],
] as const) {
  test(`a quick chapter five start can skip revision 9 without a rollback with ${order}`, async (ctx) => {
    const { received, reply } = await session(ctx);
    await reply(1, 1100, driving);
    const latest = await reply(2, time, fifth, true);
    assert.equal(latest.host, 'b');
    assert.equal(latest.players[0]!.online, false);
    assert.deepEqual(
      received.map((r) => r.team?.rev),
      [8, 10, 10],
    );
    assert.deepEqual(latest.team, driving);
  });

  test(`a late read advances the same story without undoing the roster with ${order}`, async (ctx) => {
    const { client, pending, reply, deliveries } = await session(ctx);
    const migrated = await reply(2, time, fifth, true);
    client.send({ t: 'team', op: 'roll', run: fifth.id, rev: fifth.rev, p: sampleState() });
    const command = pending.at(-1)!;
    assert.equal(command.op, 'roll');
    const latest = await reply(1, 1100, driving);
    assert.equal(latest.host, 'b');
    assert.equal(latest.players[0]!.online, false);
    assert.deepEqual(latest.team, driving);
    assert.deepEqual(latest, { ...migrated, team: driving });
    assert.deepEqual(deliveries, ['room', 'room', 'team']);
    assert.ok(command.signal.aborted, 'another driver already started this objective');
    assert.deepEqual((await reply(3, 1300, fifth, true)).team, driving);
  });
}

test('late progress cannot reopen a finished story or change its ending', async (ctx) => {
  const { reply, deliveries } = await session(ctx);
  const finished = { ...fifth, chapter: 6, rev: 16, ending: 1 };
  await reply(2, 1200, driving, true);
  assert.deepEqual((await reply(1, 1100, finished)).team, finished);
  assert.deepEqual((await reply(3, 1300, driving, true)).team, finished);
  assert.deepEqual(deliveries, ['room', 'room', 'team', 'room']);
});

for (const next of [null, nextRun]) {
  test(`a late read cannot ${next ? 'replace a new run' : 'revive a stopped story'}`, async (ctx) => {
    const { reply } = await session(ctx);
    assert.equal((await reply(2, 1200, null)).team, null);
    if (next) assert.deepEqual((await reply(3, 1300, next)).team, next);
    assert.deepEqual((await reply(1, 1100, driving)).team, next);
  });
}
