import type { Session } from '../../apps/game/network/packets.ts';

import { test } from 'vitest';
import assert from 'node:assert/strict';
import worker, { handle } from '../../apps/worker/worker.ts';
import { database } from '../fixtures/room-db.ts';
import { pinHost } from '../fixtures/performance.ts';
const pose = { action: 'dance', t: 1.26 };
const sample = (x: number, z: number) => ({
  x,
  z,
  yaw: 0,
  speed: 20,
  foot: false,
  inside: null,
  model: 0,
  paint: 0,
  car: { x, z, yaw: 0 },
});
const create = async () => {
  const db = database();
  let now = 100;
  const call = (msg: object) => handle(db, msg, ++now);
  const send = (p: Session, t = 'sync', fields = {}) => call({ ...p, t, ...fields });
  const join = async (code = '', name = '西岸') => (await call({ t: 'join', name, code })).joined!;
  const host = await join(),
    code = host.code,
    guest = await join(code, '北港');
  return { host, guest, code, send, join, call, wait: (ms: number) => (now += ms) };
};
test('Cloud rooms isolate movement, interior, action, nickname and ticket', async () => {
  const { host, guest, send, join, call, code } = await create();
  const other = await join();
  const p = { ...sample(-1072, 511), foot: true, pose, inside: 8 };
  await send(guest, 'sync', { p });
  const { room } = await send(host);
  assert.equal(room!.players.length, 2);
  assert.equal(room!.players[1]!.state!.inside, 8);
  assert.deepEqual(room!.players[1]!.state!.pose, pose);
  assert.equal(room!.players[1]!.state!.z, 511);
  assert.equal((await send(other)).room!.players.length, 1);
  assert.ok(!JSON.stringify(room).includes(host.token));
  assert.ok((await send(guest, 'sync', { p: { ...p, inside: 9 } })).error);
  assert.ok((await call({ code, token: other.token, t: 'start' })).expired);
  assert.ok(!(await join(code, '<html>')));
  assert.equal((await send(guest, 'join')).joined!.id, guest.id);
});
test('Cloud host, staging, four gates, mixed finish and forfeit, next round', async () => {
  const { host: a, guest: b, send, wait } = await create();
  assert.ok((await send(b, 'start')).error);
  assert.ok((await send(a, 'start')).error);
  await send(b, 'ready', { value: true });
  const { room } = await send(a, 'start');
  assert.equal(room!.race!.rows.length, 2);
  assert.equal(room!.race!.ended, false);
  assert.equal(room!.race!.start - room!.time, 4200);
  await send(b, 'forfeit');
  wait(4200);
  let entry;
  for (let z = 45; z >= -355; z -= 20) {
    wait(500);
    entry = await send(a, 'sync', { p: sample(4, z) });
  }
  assert(entry?.room?.race);
  const r = entry.room.race;
  assert.equal(r!.rows[0]!.cp, 4);
  assert.ok(r!.rows[0]!.ms! > 9700 && r!.rows[0]!.ms! < 11000);
  assert.equal(r!.rows[1]!.dnf, true);
  assert.equal(r!.ended, true);
  await send(b, 'ready', { value: true });
  const next = await send(a, 'start');
  assert.notEqual(next.room!.race!.id, r!.id);
  wait(5200);
  assert.equal((await send(a, 'sync', { p: sample(4, -300) })).room!.race!.rows[0]!.dnf, true);
});
test('a host leaving during race setup cannot start the race or receive the updated room', async () => {
  const { host, guest, send } = await create();
  await send(guest, 'ready', { value: true });
  // The local adapter reads synchronously, then yields before committing the race.
  const pending = send(host, 'start');
  await send(host, 'leave');
  const reply = await pending;
  assert.equal(reply.expired, true);
  assert.equal(reply.room, undefined);
  const { room } = await send(guest);
  assert.equal(room!.host, guest.id);
  assert.equal(room!.race, null);
  assert.equal(room!.players[0]!.ready, true);
});

test('race and co-op requests cannot carry host rights across a seat rotation', async () => {
  for (const action of ['team', 'start']) {
    const { host, guest, send, wait } = await create();
    await send(guest, 'ready', { value: true });
    const pending = send(host, action, { op: 'start' });
    // A guest stays online and the original host rotates before the queued write.
    wait(4500);
    const keep = send(guest, 'sync', { presence: true });
    wait(4000);
    await send(host, 'sync', { presence: true });
    await keep;
    await pending;
    const { room } = await send(guest);
    assert.equal(room!.host, guest.id);
    assert.equal(room!.race, null);
    assert.equal(room!.team, null);
  }
});

test('Cloud capacity, rejoin, inactivity, expiry and host handover', async () => {
  const { host, guest, send, wait, join, code } = await create();
  for (let i = 0; i < 4; i++) assert.ok(await join(code));
  assert.equal(await join(code), undefined);
  assert.ok((await send(host, 'leave')).left);
  assert.equal((await send(guest)).room!.host, guest.id);
  const last = await join(code);
  wait(8900);
  await send(last);
  assert.equal((await send(last)).room!.host, last.id);
  wait(24100);
  assert.ok((await send(guest)).expired);
  assert.ok(!(await join(code)));
});
test('Cloud POST boundary validates format, length and origin', async () => {
  const db = database();
  const request = (body: string, headers = {}) =>
    worker.fetch(
      new Request('https://game.invalid/api/room', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json', ...headers },
      }),
      { DB: db },
    );
  assert.equal((await request('[')).status, 400);
  assert.equal((await request('a'.repeat(2202))).status, 413);
  assert.equal((await request('{}', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  for (const headers of [
    { Origin: 'https://other.game.invalid', 'Sec-Fetch-Site': 'same-site' },
    { 'Sec-Fetch-Site': 'same-site' },
    { Origin: 'https://game.invalid:8443' },
    { Origin: 'null' },
    { 'Content-Type': 'application/jsonp' },
  ]) {
    assert.equal((await request('{}', headers)).status, 403);
  }
  assert.equal(
    (
      await request('[', {
        Origin: 'https://game.invalid',
        'Content-Type': 'Application/JSON; charset=utf-8',
      })
    ).status,
    400,
  );
  const answer = await (await request('{"t":"join","name":"tester"}')).json();
  assert.equal(answer.room.players.length, 1);
});

test('the room boundary rejects unreadable bodies without forwarding partial input or diagnostics', async () => {
  const db = database();
  const post = (body: ReadableStream<Uint8Array>) => {
    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      duplex: 'half',
      body,
    };
    return worker.fetch(new Request('https://game.invalid/api/room', init), { DB: db });
  };
  const bytes = new TextEncoder().encode('{"t":"join","name":"Guest","note":"?"}');
  bytes[bytes.indexOf(63)] = 255;
  const check = async (source: UnderlyingSource<Uint8Array>, status: number) => {
    const res = await post(new ReadableStream(source));
    assert.equal(res.status, status);
    assert.equal(res.body, null);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  };
  await check(
    {
      start(c) {
        c.enqueue(bytes);
        c.close();
      },
    },
    400,
  );
  await check(
    {
      start(c) {
        c.error(new Error('internal read'));
      },
    },
    400,
  );
  await check(
    {
      start(c) {
        c.enqueue(new Uint8Array(2201));
      },
      cancel() {
        throw new Error('internal cancel');
      },
    },
    413,
  );
  assert.deepEqual(db.prepare('SELECT * FROM bay_players').bind().all().results, []);
});

test('the Worker limits browser capabilities on static files and errors', async () => {
  for (const path of ['/robots.txt', '/favicon.ico', '/missing']) {
    const res = await worker.fetch(new Request('https://game.invalid' + path), { DB: database() });
    assert.equal(res.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
    assert.equal(
      res.headers.get('content-security-policy'),
      "base-uri 'none'; object-src 'none'; form-action 'none'",
    );
  }
});

test('Delayed motion cannot overwrite a newer position or resurrect an expired player', async () => {
  const db = database();
  const { joined } = await handle(db, { t: 'join', name: '街坊' }, 1200);
  const post = (t: number) => handle(db, { ...joined, t: 'sync', p: sample(4, t / 1000) }, t);
  await post(2200);
  const older = await post(1800);
  assert.equal(older.room!.players[0]!.state!.z, 2.2);
  assert.equal(older.room!.players[0]!.sampledAt, 2200);
  assert.equal((await post(26201)).expired, true);
});

test('Six cloud drivers on staggered packets keep their own final time and four gates', async () => {
  const { host, guest, send, wait, join, code } = await create();
  const list = [host, guest];
  for (let i = 0; i < 4; i++) list.push(await join(code));
  for (const user of list.slice(1)) await send(user, 'ready', { value: true });
  const race = (await send(host, 'start')).room!.race;
  wait(4180);
  let board;
  for (let i = 0; i < 62; i++) {
    wait(235);
    for (const [j, user] of list.entries()) {
      const p = sample(race!.rows[j]!.x, 45 - i * (9 - j * 0.41));
      const { room } = await send(user, 'sync', { p });
      board = room!.race;
    }
  }
  assert.ok(board?.ended);
  assert.equal(board.rows.length, 6);
  assert.ok(board.rows.every((r) => !r.dnf && r.ms! > 9000 && r.cp === 4));
  assert.ok(board.rows[5]!.ms! > board.rows[0]!.ms!);
});

test('the 5.0 Worker ignores older position and city updates that arrive late', async () => {
  const { host, guest, send } = await create();
  const city = 'C'.repeat(160);
  await send(host, 'sync', { p: { ...sample(-1500, 691), stamp: 2017.5 }, city });
  await send(host, 'sync', { p: { ...sample(0, 25), stamp: 155 }, city: 'D'.repeat(160) });
  const { room } = await send(guest);
  assert.equal(room!.players[0]!.state!.x, -1500);
  assert.equal(room!.players[0]!.state!.stamp, 2017.5);
  assert.equal(room!.city, city);
});

test('a delayed Ready click cannot rewind a fresher movement sample', async () => {
  const { guest, send } = await create();
  await send(guest, 'sync', { p: { ...sample(4, 40), stamp: 2100 } });
  const { room } = await send(guest, 'ready', { value: true, p: { ...sample(4, 45), stamp: 1500 } });
  const me = room!.players.find((p) => p.id === guest.id);
  assert.equal(me!.ready, true);
  assert.equal(me!.state!.stamp, 2100);
  assert.equal(me!.state!.z, 40);
});

test('a lost Ready acknowledgement cannot turn a lobby pose into a race forfeit', async () => {
  const { host, guest, send, wait } = await create();
  const before = { value: true, p: { ...sample(-180, 45), stamp: 1500 } };
  await send(guest, 'ready', before);
  const race = (await send(host, 'start')).room!.race;
  const lane = race!.rows.find((r) => r.id === guest.id)!.x;
  wait(4400);
  await send(guest, 'sync', { p: { ...sample(lane, 43), stamp: 6000 } });
  // The lobby command was retried after its original reply was lost.
  const { room } = await send(guest, 'ready', before);
  assert.equal(room!.race!.rows.find((r) => r.id === guest.id)!.dnf, false);
  const me = room!.players.find((p) => p.id === guest.id);
  assert.equal(me!.state!.stamp, 6000);
  assert.equal(me!.ready, false);
});

test('city sync continues during races and a concurrent position update preserves a forfeit', async () => {
  const { host, guest, send, wait } = await create();
  await send(guest, 'ready', { value: true });
  await send(host, 'start');
  wait(4300);
  const packet = 'X'.repeat(120);
  await send(host, 'sync', { p: { ...sample(4, 44), stamp: 933 }, city: packet });
  assert.equal((await send(guest)).room!.city, packet);
  wait(130);
  await Promise.all([send(host, 'sync', { p: { ...sample(4, 43), stamp: 1063 } }), send(host, 'forfeit')]);
  const race = (await send(guest)).room!.race;
  assert.equal(race!.rows[0]!.dnf, true);
  assert.equal(race!.rows[1]!.dnf, false);
});

test('batched samples 375 ms apart can finish at speed without giving teleports extra distance', async () => {
  const { host, guest, send, wait } = await create();
  await send(guest, 'ready', { value: true });
  await send(host, 'start');
  wait(4200);
  const move = (user: Session, x: number, z: number, stamp: number) =>
    send(user, 'sync', { p: { ...sample(x, z), stamp, speed: 60 } });
  await move(host, 4, 45, 1000);
  wait(1);
  assert.equal((await move(guest, 1, -90, 999999)).room!.race!.rows[1]!.dnf, true);
  let r;
  for (let i = 1; i <= 9; i++) {
    // One update is delayed and followed by its successor 1 ms later.
    wait(748);
    r = (await move(host, 4, 45 - (i * 2 - 1) * 22.5, 1000 + (2 * i - 1) * 375)).room!.race;
    assert(r);
    if (r.rows[0]!.ms !== null) break;
    r = (await move(host, 4, 45 - i * 45, 1000 + i * 750)).room!.race;
    assert(r);
    assert.equal(r.rows[0]!.dnf, false);
  }
  assert(r);
  assert.equal(r.rows[0]!.cp, 4);
  assert.ok(r.rows[0]!.ms! >= 6400);
  assert.ok(r.ended);
});

test('a presence pulse can only renew its own live seat, never a pose, race or ready state', async () => {
  const { host, guest, send, wait, call } = await create();
  const state = sample(4, 45);
  await send(guest, 'sync', { p: state });
  await send(guest, 'ready', { value: true });
  const pulse = (p: Session) => send(p, 'sync', { presence: true, p: sample(20, 50), value: false });
  wait(5000);
  await send(host);
  assert.deepEqual(await pulse(guest), { alive: true });
  wait(3400);
  const player = (await send(host)).room!.players.find((p) => p.id === guest.id);
  assert.ok(player!.online && player!.ready);
  assert.equal(player!.state!.x, 4);
  assert.equal(
    (await call({ t: 'sync', code: host.code, token: 'C'.repeat(28), presence: true })).alive,
    false,
  );
  const { room } = await send(host, 'start');
  wait(4500);
  assert.deepEqual(await pulse(guest), { alive: true });
  assert.equal((await send(host)).room!.race!.rows[1]!.cp, room!.race!.rows[1]!.cp);
  await send(guest, 'leave');
  assert.deepEqual(await pulse(guest), { alive: false });
  assert.equal((await send(host)).room!.players.length, 1);
  wait(24001);
  assert.deepEqual(await pulse(host), { alive: false });
});

test('a simultaneous presence write must not swallow a Ready click', async () => {
  const { host, guest, send } = await create();
  // Both calls begin in the same turn. The pulse writes between the
  // roster read and the conditional update of the pending Ready command.
  const [answer, pulse] = await Promise.all([
    send(guest, 'ready', { value: true }),
    send(guest, 'sync', { presence: true }),
  ]);
  assert.equal(pulse.alive, true);
  assert.equal(answer.room!.players[1]!.ready, true);
  const current = (await send(host)).room!.players[1];
  assert.equal(current!.ready, true);
  assert.ok(current!.sampledAt > answer.room!.time, 'a late command must not rewind presence');
});

test('the elected successor keeps control on every return path, including concurrent renewals', async () => {
  for (const mode of ['sync', 'presence', 'ready', 'join', 'overlap']) {
    const { host, guest, send, wait, join, code } = await create();
    const third = await join(code);
    wait(4600);
    await send(guest);
    await send(third);
    wait(3600);
    const before = (await send(guest)).room;
    assert.equal(before!.host, guest.id);
    assert.equal(before!.players[0]!.online, false);
    const pulse = () => send(host, 'sync', { presence: true });
    if (mode === 'overlap') await Promise.all([pulse(), send(host, 'join'), send(host)]);
    else if (mode === 'presence') assert.ok((await pulse()).alive);
    else await send(host, mode, { value: true });
    const after = (await send(guest)).room;
    assert.ok(
      after!.players.every((p) => p.online),
      mode,
    );
    assert.deepEqual(
      after!.players.map((p) => p.id),
      [guest.id, third.id, host.id],
      mode,
    );
    assert.equal(after!.host, guest.id, mode);
    await send(guest, 'leave');
    assert.equal((await send(host)).room!.host, third.id, mode);
  }
});

test('a short gap before the online timeout preserves the current host', async () => {
  const { host, guest, send, wait } = await create();
  wait(7795);
  await send(guest);
  assert.equal((await send(host, 'join')).room!.host, host.id);
});

test('an isolated main-thread stall protects only its seat and never invents a sample', async () => {
  const { host, guest, send, wait, join, code } = await create();
  const third = await join(code);
  await send(third, 'sync', { mainThread: 'true', fallbackUntil: 999999 });
  await send(guest, 'ready', { value: true, mainThread: true });
  const state = sample(4, 45);
  const before = (await send(host, 'sync', { p: state, mainThread: true })).room!;
  wait(8999);
  const seen = (await send(guest, 'sync', { mainThread: true })).room!;
  assert.deepEqual(
    seen.players.map((p) => p.online),
    [true, true, false],
  );
  assert.deepEqual(seen.players[0], before.players[0]);
  assert.equal(seen.host, host.id);
  assert.equal(seen.players[1]!.ready, true);
  assert.doesNotMatch(JSON.stringify(seen), /mainThread|fallback/i);
  const resumed = (await send(host)).room!;
  assert.equal(resumed.host, host.id);
  assert.deepEqual(
    resumed.players.map((p) => p.id),
    before.players.map((p) => p.id),
  );
  wait(7799);
  assert.equal((await send(guest)).room!.host, guest.id, 'a healthy sync restores the normal deadline');
});

test('all six seats must agree on the elected host before the driving check and keep it throughout', async () => {
  const { host, guest, send, wait, join, code } = await create();
  const seats = [host, guest];
  for (let i = 2; i < 6; i++) seats.push(await join(code, 'Driver' + i));
  const ids = seats.map((s) => s.id);
  const poll = async (seat: Session) => (await send(seat, 'sync', { mainThread: true })).room!;
  const before = await Promise.all(seats.map(poll));
  const original = pinHost(ids, before);
  assert.equal(original.index, 0);
  wait(7000);
  await Promise.all(seats.slice(1).map(poll));
  wait(6500);
  const partial = await poll(guest);
  assert.ok(!original.matches(partial));
  const after = await Promise.all(seats.map(poll));
  assert.throws(() => pinHost(ids, [before[0]!, ...after.slice(1)]));
  assert.throws(() => pinHost(ids, [partial, ...after.slice(1)]));
  assert.throws(() =>
    pinHost(
      ids.map(() => host.id),
      after,
    ),
  );
  const elected = pinHost(ids, after);
  assert.equal(elected.index, 1, 'the room creator is now a passenger');
  assert.ok(!original.matches(after[0]!) && !elected.matches(before[0]!));
  const room = after[0]!;
  assert.ok(elected.matches({ ...room, players: room.players.toReversed() }));
  assert.ok(!elected.matches({ ...room, players: room.players.slice(1) }));
  assert.ok(
    !elected.matches({ ...room, players: room.players.map((p, i) => (i ? p : { ...p, id: 'replacement' })) }),
  );
  assert.ok(
    !elected.matches({ ...room, players: room.players.map((p, i) => (i ? p : { ...p, online: false })) }),
  );
});

test('the same fallback boundary governs the roster and every atomic reentry path', async () => {
  for (const mode of ['sync', 'presence', 'ready', 'join', 'overlap']) {
    for (const gap of [9999, 10000, 11053, 12999, 13000]) {
      const { host, guest, send, wait } = await create();
      const hint = { mainThread: true };
      await send(host, 'sync', hint);
      wait(6500);
      await send(guest);
      wait(gap - 6502);
      const pulse = () => send(host, 'sync', { presence: true });
      if (mode === 'overlap') await Promise.all([pulse(), send(host, 'join'), send(host)]);
      else if (mode === 'presence') await pulse();
      else await send(host, mode, { value: true });
      const after = (await send(guest)).room!;
      assert.ok(after.players.every((p) => p.online));
      assert.equal(after.host, gap < 13000 ? host.id : guest.id, mode + ' at ' + gap);
    }
  }
});

test('a client cannot pick its own timeout, extend a stalled seat by observing it or revive it', async () => {
  const { host, guest, send, wait } = await create();
  const hint = { mainThread: true, fallbackUntil: 999999 };
  await send(host, 'sync', hint);
  wait(6599);
  await send(guest);
  wait(6398);
  assert.equal((await send(guest)).room!.host, host.id);
  assert.equal((await send(guest)).room!.host, guest.id);
  wait(10999);
  assert.ok((await send(host, 'join', hint)).expired);
  await send(guest, 'leave');
  assert.ok((await send(guest, 'sync', hint)).expired);
});

test('a stale mode update cannot replace a newer presence deadline or reorder the host', async () => {
  const db = database();
  const host = (await handle(db, { t: 'join', name: 'Host' }, 10)).joined!;
  const guest = (await handle(db, { t: 'join', name: 'Guest', code: host.code }, 11)).joined!;
  await handle(db, { ...host, t: 'sync', mainThread: true }, 1000);
  await handle(db, { ...host, t: 'sync' }, 750);
  await handle(db, { ...host, t: 'ready', value: true }, 800);
  await handle(db, { ...guest, t: 'sync' }, 6000);
  assert.equal((await handle(db, { ...guest, t: 'sync' }, 10000)).room!.host, host.id);
  await handle(db, { ...host, t: 'sync' }, 10010);
  await handle(db, { ...host, t: 'sync', mainThread: true }, 9999);
  assert.equal((await handle(db, { ...guest, t: 'sync' }, 17810)).room!.host, guest.id);
});
