import type { Team } from '../../modules/room/team.ts';
import type { Session } from '../../apps/game/network/packets.ts';
type Player = Session & { id: string; name: string };
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { handle } from '../../apps/worker/worker.ts';
import { database } from '../fixtures/room-db.ts';
import { decideTeam, running } from '../../modules/room/team.ts';
import { episodes, evidence } from '../../modules/simulation/plot.ts';
import { packCity, unpackCity } from '../../modules/protocol/streampack.ts';

// Drive the real worker against the production SQLite schema. Advance its clock
// explicitly so packet races, inactivity and deadlines need no sleeps.
function cloud() {
  const db = database();
  let now = 100000;
  const send = (user: Session, t = 'sync', fields = {}) =>
    handle(db, { code: user.code, token: user.token, t, ...fields }, ++now);
  async function join(name: string, existing: Session | null = null, direct = true) {
    const reply = await handle(db, { t: 'join', name, code: existing?.code || '', direct }, ++now);
    assert.ok(reply.joined, 'a new member can join');
    return { ...reply.joined, name, room: reply.room };
  }
  const request = (user: Session, op: string, t?: Team, fields?: object) =>
    send(user, 'team', { op, run: t?.id, rev: t?.rev, ...fields });
  const sync = async (user: Session, fields?: object) => {
    const { room } = await send(user, 'sync', fields);
    assert.ok(room, 'joined members can sync the room');
    return room;
  };
  async function claim(user: Player, op: string, previous?: Team, fields?: object) {
    const { room, error } = await request(user, op, previous, fields);
    assert.ok(!error && room?.team, 'a valid mission should be accepted');
    const t = room.team;
    assert.equal(t.rev, (previous?.rev ?? 0) + 1);
    assert.equal(t.changed, room.time);
    assert.equal(t.driver, user.name);
    if (previous) assert.equal(t.id, previous.id);
    return t;
  }
  return { join, send, sync, request, claim, advance: (ms: number) => (now += ms) };
}

const position = ({ x = 0, z = 0 } = {}, foot = false, inside: number | null = null) => ({
  x,
  z,
  yaw: 0,
  speed: foot ? 0 : 18,
  model: 0,
  paint: 0,
  foot,
  inside,
  car: foot ? { x: 4, z: 45, yaw: 0 } : { x, z, yaw: 0 },
});

const sceneAt = (id: number) => position(episodes[id]!.point, true, episodes[id]!.venue ?? null);
const gateAt = (t: Team) => ({ index: t.gate, p: position(episodes[t.chapter]!.path![t.gate]) });

async function pair(start = true) {
  const c = cloud();
  const a = await c.join('南湾');
  const b = await c.join('北港', a);
  let team;
  if (start) {
    await c.send(b, 'ready', { value: true });
    team = await c.claim(a, 'start');
  }
  return { ...c, a, b, team };
}

for (const ending of [0, 1]) {
  test(`teammates alternate for six chapters and nine gates, sync ending ${ending + 1} and restart`, async () => {
    const { a, b, sync, team, request, claim, send, advance } = await pair();
    let t = team;
    let turns = 0;
    assert.equal(episodes.length, 6);
    assert.equal(t!.ending, null);
    assert.ok((await sync(b)).players.every((actor) => !actor.ready));
    for (const [chapter, episode] of episodes.entries()) {
      assert.equal(t!.chapter, chapter);
      assert.equal(t!.gate, 0);
      assert.equal(t!.start, null);
      assert.ok(running(t));
      if (episode.path) {
        t = await claim(a, 'roll', t, { p: position(episode.start) });
        const start = t.changed;
        for (const [index] of episode.path.entries()) {
          assert.equal(t.gate, index);
          assert.equal(t.start, start);
          const driver = turns++ % 2 ? b : a;
          advance(3500);
          // Regular player snapshots continue while the team is driving.
          await sync(a);
          await sync(b);
          t = await claim(driver, 'gate', t, gateAt(t));
          assert.deepEqual((await sync(driver === a ? b : a)).team, t);
        }
      } else {
        const actor = chapter % 2 ? b : a;
        if (chapter === 5) {
          assert.ok((await request(actor, 'scene', t, { p: sceneAt(5), choice: 2 })).error);
        }
        t = await claim(actor, 'scene', t, { p: sceneAt(chapter), choice: ending });
      }
      assert.equal(t.chapter, chapter + 1);
      assert.equal(t.gate, 0);
      assert.equal(t.start, null);
      assert.deepEqual((await sync(a)).team, t);
      assert.deepEqual((await sync(b)).team, t);
    }
    assert.equal(turns, 9);
    assert.equal(t!.ending, ending);
    assert.equal(running(t), false);
    assert.ok((await request(b, 'scene', t, { p: sceneAt(5), choice: 1 - ending })).error);
    assert.deepEqual((await sync(a)).team, t);
    await send(b, 'ready', { value: true });
    const replay = await claim(a, 'start');
    assert.notEqual(replay.id, team!.id);
    assert.equal(replay.chapter, 0);
    assert.equal(replay.ending, null);
    assert.ok((await request(a, 'scene', team, { p: sceneAt(0) })).error);
    assert.ok((await request(a, 'stop', team)).error);
    assert.deepEqual((await sync(a)).team, replay);
  });
}

test('co-op requires a host and ready teammates and cannot overlap a sprint', async () => {
  const { a, b, sync, claim, request, send } = await pair(false);
  assert.ok((await request(a, 'start')).error);
  await send(b, 'ready', { value: true });
  assert.ok((await request(b, 'start')).error);
  const team = await claim(a, 'start');
  assert.ok((await request(a, 'start')).error);
  assert.ok((await send(b, 'ready', { value: true })).error);
  assert.ok((await send(a, 'start')).error);
  assert.ok((await request(b, 'stop', team)).error);
  assert.deepEqual((await sync(b)).team, team);
  assert.equal((await request(a, 'stop', team)).room!.team, null);
  await send(b, 'ready', { value: true });
  const race = (await send(a, 'start')).room!.race;
  assert.ok(race && !race.ended);
  assert.ok((await request(a, 'start')).error);
  assert.equal((await sync(b)).team, null);
});

test('concurrent sprint and co-op starts leave exactly one active event in either order', async () => {
  for (const teamFirst of [true, false]) {
    const { a, b, send, sync, request } = await pair(false);
    await send(b, 'ready', { value: true });
    const startRace = () => send(a, 'start');
    const startTeam = () => request(a, 'start');
    const operations = teamFirst ? [startTeam, startRace] : [startRace, startTeam];
    await Promise.all(operations.map((op) => op()));
    for (const user of [a, b]) {
      const room = await sync(user);
      const racing = !!room.race && !room.race.ended;
      assert.notEqual(racing, running(room.team), 'a sprint and a co-op story cannot run together');
      if (racing) assert.equal(room.race!.rows.length, 2);
    }
  }
});

test('concurrent submissions, stale retries and future revisions cannot skip a stage', async () => {
  const { a, b, sync, claim, request, team } = await pair();
  const start = { p: sceneAt(0) };
  await Promise.all([request(a, 'scene', team, start), request(b, 'scene', team, start)]);
  const current = (await sync(a)).team;
  assert.equal(current!.rev, team!.rev + 1);
  assert.equal(current!.chapter, 1);
  assert.ok([a.name, b.name].includes(current!.driver));
  for (const rev of [team!.rev, current!.rev + 1, undefined]) {
    const stale = await request(b, 'scene', current!, { p: sceneAt(1), rev });
    assert.deepEqual(stale.room!.team, current);
    assert.deepEqual((await sync(a)).team, current);
  }
  const road = await claim(a, 'scene', current!, { p: sceneAt(1) });
  await Promise.all([request(a, 'gate', road, gateAt(road)), request(b, 'gate', road, gateAt(road))]);
  const locked = (await sync(b)).team;
  assert.equal(locked!.rev, road.rev + 1);
  assert.equal(locked!.gate, 1);
  assert.deepEqual((await request(a, 'gate', road, gateAt(road))).room!.team, locked);
});

test('gates require ordered driving and venue and locker submissions need the right location', async () => {
  const { a, b, team, sync, claim, request } = await pair();
  assert.ok((await request(a, 'scene', team)).error);
  for (const p of [sceneAt(1), position(), { ...sceneAt(0), x: 3.1 }, { ...sceneAt(0), x: NaN }]) {
    assert.ok((await request(a, 'scene', team, { p })).error);
  }
  assert.deepEqual((await sync(a)).team, team);
  let t = await claim(b, 'scene', team, { p: sceneAt(0) });
  t = await claim(a, 'scene', t, { p: sceneAt(1) });
  const path = episodes[2]!.path!;
  for (const fields of [
    { index: 0, p: position(path[0], true) },
    { index: 0, p: sceneAt(1) },
    { index: 1, p: position(path[1]) },
    { index: 0, p: position(path[1]) },
  ])
    assert.ok((await request(b, 'gate', t, fields)).error);
  assert.deepEqual((await sync(b)).team, t);
  for (let i = 0; i < path.length; i++) t = await claim(b, 'gate', t, gateAt(t));
  assert.equal(t.chapter, 3);
  for (const p of [
    position(evidence),
    position({ x: evidence.x - 5, z: evidence.z }, true),
    position(evidence, true, 2),
  ]) {
    assert.ok((await request(a, 'scene', t, { p })).error);
  }
  assert.equal((await claim(b, 'scene', t, { p: sceneAt(3) })).chapter, 4);
});

test('chapter three resets on timeout without losing progress or reviving stale checkpoints', async () => {
  const { a, b, team, sync, claim, request, advance } = await pair();
  let t = await claim(a, 'scene', team, { p: sceneAt(0) });
  t = await claim(b, 'scene', t, { p: sceneAt(1) });
  t = await claim(a, 'gate', t, gateAt(t));
  assert.ok((await request(b, 'retry', t, gateAt(t))).error);
  const old = t;
  for (let elapsed = 0; elapsed < episodes[2]!.limit!; elapsed += 5) {
    advance(5000);
    await sync(a);
    await sync(b);
  }
  t = await claim(b, 'gate', old, gateAt(old));
  assert.equal(t.chapter, 2);
  assert.equal(t.fail, 1);
  assert.equal(t.gate, 0);
  assert.equal(t.start, null);
  assert.deepEqual((await request(a, 'gate', old, gateAt(old))).room!.team, t);
  t = await claim(b, 'gate', t, gateAt(t));
  t = await claim(a, 'retry', t, { p: position(episodes[2]!.start) });
  assert.equal(t.fail, 2);
  assert.equal(t.gate, 0);
  assert.equal(t.start, null);
  for (let i = 0; i < episodes[2]!.path!.length; i++) t = await claim(a, 'gate', t, gateAt(t));
  assert.equal(t.chapter, 3);
  assert.equal(t.fail, 0);
});

test('late joiners inherit gates and timers and host migration preserves the current chapter', async () => {
  const { a, b, team, sync, join, claim, request, send, advance } = await pair();
  let t = await claim(b, 'scene', team, { p: sceneAt(0) });
  t = await claim(a, 'scene', t, { p: sceneAt(1) });
  t = await claim(b, 'gate', t, gateAt(t));
  const c = await join('接力', a);
  assert.deepEqual(c.room.team, t);
  assert.equal(c.room.host, a.id);
  assert.ok((await send(a, 'leave')).left);
  const inherited = await sync(c);
  assert.equal(inherited.host, b.id);
  assert.deepEqual(inherited.team, t);
  assert.ok((await request(a, 'gate', t, gateAt(t))).expired);
  t = await claim(c, 'gate', t, gateAt(t));
  assert.deepEqual((await sync(b)).team, t);
  for (let i = 0; i < 5; i++) {
    advance(5000);
    const room = await sync(c);
    if (i > 0) assert.equal(room.host, c.id);
    if (i === 1) {
      // The old host is offline but its reconnect window has not expired.
      assert.equal(room.players.find((p) => p.id === b.id)!.online, false);
      assert.ok((await request(b, 'gate', t, gateAt(t))).error);
    }
    assert.deepEqual(room.team, t);
  }
  assert.ok((await request(b, 'gate', t, gateAt(t))).expired);
  const d = await join('夜班', c);
  assert.equal(d.room.host, c.id);
  assert.deepEqual(d.room.team, t);
  assert.ok((await request(d, 'stop', t)).error);
  assert.equal((await request(c, 'stop', t)).room!.team, null);
  assert.equal((await sync(d)).team, null);
});

test('shared decisions preserve snapshots and reject stale runs and missing teammates', () => {
  const a = { id: 'a', name: '南湾', online: true, ready: false, state: sceneAt(0) };
  const b = { id: 'b', name: '北港', online: true, ready: true };
  const offline = { id: 'c', online: false, ready: false };
  const room = { host: a.id, team: null as Team | null, players: [a, offline] };
  assert.ok(decideTeam(room, a, { op: 'start' }, 1).error);
  room.players.push(b);
  const started = decideTeam(room, a, { op: 'start' }, 2);
  assert(started.team);
  room.team = Object.freeze(started.team);
  const command = { op: 'scene', run: room.team.id, rev: room.team.rev };
  const next = decideTeam(room, a, command, 3);
  assert.equal(next.team!.chapter, 1);
  assert.equal(room.team.chapter, 0);
  assert(next.team);
  room.team = Object.freeze(next.team);
  assert.ok(decideTeam(room, a, command, 4).stale);
  assert.ok(decideTeam(room, a, { ...command, run: 'past' }, 5).error);
});

test('only the current host supplies traffic, residents, police and weather within each room', async () => {
  const { a, b, send, sync, join } = await pair();
  const other = await join('另一个房间');
  const life = {
    traffic: [{ x: -340.02, z: 151.38, yaw: Math.PI / 2, v: 12.4, braking: true }],
    crowd: [{ x: -51.5, z: 13.2, yaw: 0, crossing: true, pose: { action: 'wave' } }],
    police: [{ x: -300, z: -200, yaw: -1, speed: 33, body: { visible: true } }],
  };
  const packet = packCity(life, { night: true, weather: 2 }, 43.18, 78);
  const alternate = packCity(life, { night: false, weather: 1 }, 58, 79);
  assert.equal((await sync(a, { city: packet })).city, null);
  const delivered = await sync(b, { city: alternate });
  const snapshot = unpackCity(delivered.city, life);
  assert.equal(snapshot!.night, true);
  assert.equal(snapshot!.weather, 2);
  assert.equal(snapshot!.time, 43.18);
  assert.equal(snapshot!.seq, 78);
  assert.deepEqual(
    snapshot!.units.map((unit) => unit!.flag),
    [1, 6, 1],
  );
  for (const [i, actor] of [life.traffic[0], life.crowd[0], life.police[0]].entries()) {
    const unit = snapshot!.units[i];
    assert.ok(Math.abs(actor!.x - unit!.x) < 0.011 && Math.abs(actor!.z - unit!.z) < 0.011);
    assert.ok(Math.abs(actor!.yaw - unit!.yaw) < 0.013);
    assert.ok(Math.abs(('v' in actor! ? actor.v : 'speed' in actor! ? actor.speed : 0) - unit!.v) < 0.101);
  }
  const c = await join('落日', b);
  assert.equal(c.room.city, packet);
  assert.equal((await sync(other)).city, null);
  assert.equal((await sync(other)).team, null);
  await sync(a, { city: '无效数据' });
  assert.equal((await sync(c)).city, packet);
  assert.equal(unpackCity(packet, { ...life, crowd: [] }), null);
  await send(a, 'leave');
  const host = await sync(b, { city: alternate });
  assert.equal(host.host, b.id);
  assert.equal(host.city, null);
  assert.equal((await sync(c)).city, alternate);
});

test('direct signaling stays scoped to the target peer and room, respects opt-out and expires', async () => {
  const { a, b, send, sync, join, advance } = await pair();
  const spectator = await join('观众', a);
  const relay = await join('中继', a, false);
  const other = await join('其他房间');
  // Synthetic data-channel descriptions only, without actual ICE credentials.
  const sdp = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
  const description = { type: 'offer', sdp, session: 'TESTCHATJKMN' };
  const signal = (from: Player, to: Player, changes?: object) =>
    send(from, 'signal', { to: to.id, offer: { ...description, ...changes } });
  assert.ok((await signal(a, b)).sent);
  for (const target of [a, spectator, relay, other]) {
    assert.deepEqual(Object.keys((await sync(target)).seeds), []);
  }
  const invitation = (await sync(b)).seeds;
  assert.deepEqual(Object.keys(invitation), [a.id]);
  assert.equal(invitation[a.id]!.type, 'offer');
  assert.equal(invitation[a.id]!.sdp, sdp);
  assert.ok((await signal(b, a, { type: 'answer' })).sent);
  const reply = (await sync(a)).seeds;
  assert.deepEqual(Object.keys(reply), [b.id]);
  assert.equal(reply[b.id]!.type, 'answer');
  assert.equal(reply[b.id]!.session, invitation[a.id]!.session);
  for (const [from, to] of [
    [a, other],
    [other, a],
    [a, relay],
    [relay, b],
  ] as const) {
    assert.equal((await signal(from, to)).sent, false);
  }
  for (const invalid of [
    { type: 'candidate' },
    { session: 'invalid' },
    { sdp: sdp + 'm=audio 0\r\n' },
    { sdp: sdp + 'm=video 0\r\n' },
    { sdp: sdp + 'a'.repeat(6500) },
  ])
    assert.ok((await signal(a, b, invalid)).error);
  assert.deepEqual((await sync(b)).seeds, invitation);
  const publicRoom = await sync(spectator);
  for (const user of [a, b, relay, spectator]) {
    assert.ok(
      !JSON.stringify(publicRoom).includes(user.token),
      'player snapshots must omit join credentials',
    );
  }
  assert.deepEqual(publicRoom.seeds, {});
  for (let i = 0; i < 6; i++) {
    advance(5000);
    await sync(a);
    await sync(b);
  }
  assert.deepEqual((await sync(a)).seeds, {});
  assert.deepEqual((await sync(b)).seeds, {});
});
