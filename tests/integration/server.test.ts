import type { AddressInfo } from 'node:net';
import { sampleState } from '../fixtures/network.ts';

import type { Room } from '../../apps/game/network/packets.ts';

import type { HubPacket } from '../../modules/room/hub.ts';
import { createHub } from '../../modules/room/hub.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { WebSocket } from 'ws';
import { roomServer } from '../../apps/lan/server.ts';
import { browserRoom } from '../../apps/game/network/network.ts';
import { cars, drive, vehicle } from '../../modules/simulation/sim.ts';

test('LAN startup errors use the terminal locale with an English default', () => {
  for (const [env, message] of [
    [{}, /PORT must be an integer/],
    [{ LANG: 'zh_CN.UTF-8' }, /PORT 必须/],
    [{ LANG: 'zh_CN.UTF-8', LC_MESSAGES: 'en_US.UTF-8' }, /PORT must be an integer/],
    [{ LC_ALL: 'zh-TW', LC_MESSAGES: 'C' }, /PORT 必须/],
  ] as const) {
    const result = spawnSync(process.execPath, ['apps/lan/server.ts'], {
      cwd: new URL('../../', import.meta.url),
      env: { ...process.env, LANG: '', LC_MESSAGES: '', LC_ALL: '', ...env, PORT: '65536' },
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
});

function rig() {
  let time = 0;
  const hub = createHub(() => time);
  const advance = (ms: number) => {
    time += ms;
    hub.tick();
  };
  function join(code = '', name = '海鸥', token?: string) {
    const client = { closed: false } as {
      closed: boolean;
      joined: Extract<HubPacket, { t: 'joined' }>;
      error: Extract<HubPacket, { t: 'error' }>;
      room: Room;
      send: (packet: unknown) => void;
      drop: () => void;
    };
    const link = hub.connect(
      (msg) => {
        Object.assign(client, { [msg.t]: structuredClone(msg) });
      },
      () => {
        client.closed = true;
      },
    );
    client.send = link.receive;
    client.drop = link.drop;
    client.send({ t: 'join', name, code, token });
    return client;
  }
  const two = () => {
    const a = join(),
      b = join(a.joined.code, 'A-2');
    b.send({ t: 'ready', value: true });
    a.send({ t: 'start' });
    return { a, b };
  };
  return { advance, join, two };
}
const move = (x: number, z: number, foot = false, inside: number | null = null) => ({
  t: 'move',
  p: { x, z, yaw: 0, speed: 0, foot, inside, model: 0, paint: 2, car: { x, z, yaw: 0 } },
});

test('room admission, data validation, name filtering, isolation and capacity', () => {
  const { join, advance } = rig();
  const a = join(),
    code = a.joined.code;
  assert.match(join('', '<svg>').error.text, /昵称/);
  assert.match(join('12').error.text, /六位/);
  const other = join(),
    b = join(code);
  b.send(move(-12, 8, true, 0));
  advance(100);
  assert.equal(a.room.players[1]!.state!.inside, 0);
  assert.equal(other.room.players.length, 1);
  assert(!JSON.stringify(a.room).includes(b.joined.token));
  b.send(move(999, 0));
  b.send(move(0, NaN));
  b.send(move(0, 2, true, 9));
  advance(100);
  assert.equal(a.room.players[1]!.state!.x, -12);
  for (let i = 0; i < 4; i++) join(code);
  assert.equal(a.room.players.length, 6);
  assert.match(join(code).error.text, /已满/);
  b.send({ t: 'leave' });
  assert(join(code).joined);
});

test('grace-period reconnect keeps the seat and successor, rate limit closes spammers', () => {
  const { join, advance } = rig();
  const a = join(),
    { code, id, token } = a.joined,
    b = join(code);
  a.drop();
  assert(!b.room.players[0]!.online);
  assert.equal(b.room.host, b.joined.id);
  advance(2000);
  const reconnected = join(code, 'X', token);
  assert.equal(reconnected.joined.id, id);
  assert.equal(b.room.players[0]!.id, id);
  assert.equal(b.room.host, b.joined.id);
  reconnected.drop();
  advance(15500);
  assert.equal(b.room.host, b.joined.id);
  assert.match(join(code, 'X', token).error.text, /过期/);
  for (let i = 0; i < 50; i++) b.send(move(4, 45));
  assert(b.closed);
});

test('only host starts with ready participants, countdown is enforced and race uses server progress', () => {
  const { join, advance } = rig();
  const a = join(),
    b = join(a.joined.code, '另一个车手');
  a.send({ t: 'start' });
  assert.match(a.error.text, /准备/);
  b.send({ t: 'start' });
  assert.match(b.error.text, /房主/);
  advance(300);
  b.send({ t: 'ready', value: true });
  a.send({ t: 'start' });
  const c = join(a.joined.code, '观众');
  assert.equal(c.room.race!.rows.length, 2);
  assert.notEqual(a.room.race!.rows[0]!.x, a.room.race!.rows[1]!.x);
  a.send(move(4, -345));
  advance(2900);
  assert.equal(a.room.race!.rows[0]!.cp, 0);
  advance(100);
  a.send(move(4, 45));
  b.send(move(1, 45));
  for (let i = 1; i <= 80; i++) {
    advance(125);
    a.send(move(4, 45 - 5 * i));
    b.send(move(1, 45 - 5.5 * i));
  }
  advance(100);
  assert.equal(a.room.race!.ended, true);
  assert.deepEqual(a.room.race, b.room.race);
  assert.equal(a.room.race!.rows[0]!.cp, 4);
  assert.equal(a.room.race!.rows[0]!.ms, 9750);
  assert.equal(a.room.race!.rows[1]!.ms, 8864);
});

test('teleports, on-foot shortcuts, missed gates and stalled racers cannot win', () => {
  const { two, advance } = rig();
  const { a, b } = two();
  advance(3100);
  a.send(move(4, -345));
  b.send(move(1, 44, true));
  advance(100);
  assert(a.room.race!.ended && a.room.race!.rows.every((r) => r.dnf));
  const { a: x, b: y } = two();
  advance(3000);
  for (let i = 1; i <= 5; i++) {
    advance(1000);
    x.send(move(12, 45 - 30 * i));
    y.send(move(1, 45));
  }
  advance(50);
  assert(x.room.race!.rows[0]!.dnf);
  for (let i = 0; i < 5; i++) {
    advance(8500);
    y.send(move(1, 45));
  }
  assert(y.room.race!.ended && y.room.race!.rows[1]!.dnf);
});

test('full grid, all car types and nitro complete the same four gates in rain', () => {
  const { join, advance } = rig();
  const a = join();
  const drivers = [a];
  for (let i = 1; i < 6; i++) {
    const b = join(a.joined.code);
    b.send({ t: 'ready', value: true });
    drivers.push(b);
  }
  a.send({ t: 'start' });
  const row = a.room.race!.rows;
  const fleet = row.map(({ x }) => vehicle(x));
  const input = [new Set(['KeyW']), new Set(['KeyW', 'ShiftLeft'])];
  advance(3000);
  for (let i = 0; i < 240 && !a.room.race!.ended; i++) {
    advance(1000 / 15);
    for (let j = 0; j < 6; j++) {
      if (a.room.race!.rows[j]!.ms != null) continue;
      const p = fleet[j];
      drive(p!, input[j % 2]!, 1 / 15, cars[j % cars.length]!, 1);
      const m = move(p!.x, p!.z);
      m.p.speed = p!.speed;
      drivers[j]!.send(m);
    }
  }
  assert(a.room.race!.ended);
  assert(a.room.race!.rows.every((r) => r.cp === 4 && r.ms! > 5600 && r.ms! < 16000));
});

test(
  'same-browser fallback carries position snapshots and signals when its host leaves',
  { timeout: 3000 },
  async (t) => {
    let host: ReturnType<typeof browserRoom> | null = null,
      guest: ReturnType<typeof browserRoom>,
      code = '';
    const { promise: joined, resolve: resolveJoined } = Promise.withResolvers<void>();
    const { promise: snapshot, resolve: resolveSnapshot } = Promise.withResolvers<void>();
    const { promise: closed, resolve: resolveClose } = Promise.withResolvers<void>();
    t.onTestFinished(() => {
      guest?.close();
      if (host) host.close();
    });
    host = browserRoom(
      { t: 'join', code: '', name: '房主' },
      (msg) => {
        if (msg.t === 'joined') {
          code = msg.code;
          resolveJoined();
        }
        if (msg.t === 'room' && msg.players?.[1]?.state?.inside === 2) resolveSnapshot();
      },
      () => {},
    );
    await joined;
    guest = browserRoom(
      { t: 'join', code, name: '访客' },
      (msg) => {
        if (msg.t === 'joined')
          guest.send({ t: 'move', p: sampleState(move(2, -6, true, 2).p), follower: false });
      },
      resolveClose,
    );
    await snapshot;
    host.close();
    host = null;
    await closed;
  },
);

test('HTTP only serves the game, WebSocket /ws validates origin and shares live state', async (t) => {
  const { server, close } = roomServer({ page: new URL('../../apps/game/index.html', import.meta.url) });
  t.onTestFinished(close);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = '127.0.0.1:' + (server.address() as AddressInfo).port;
  const origin = 'http://' + host,
    endpoint = 'ws://' + host + '/ws';
  const page = await fetch(origin + '/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(page.headers.get('permissions-policy') ?? '', /microphone=\(\)/);
  assert.equal((await fetch(origin + '/SunsetBay.html', { method: 'HEAD' })).status, 200);
  assert.equal((await fetch(origin + '/server.mjs')).status, 404);
  assert.equal((await fetch(origin + '/', { method: 'POST' })).status, 405);
  const stranger = new WebSocket(endpoint, { origin: 'http://example.invalid' });
  assert.match((await once(stranger, 'error'))[0].message, /403/);
  // The standalone file targets the literal loopback URL. Opaque origins
  // must not be accepted for other hosts, even with a loopback peer.
  for (const headers of [
    { Origin: 'null', Host: 'game.test' },
    { Origin: '' },
    { Origin: origin, 'Content-Length': '1' },
  ]) {
    const denied = new WebSocket(endpoint, { headers });
    assert.match((await once(denied, 'error'))[0].message, /403/);
  }
  const localFile = new WebSocket(endpoint, { origin: 'null' });
  await once(localFile, 'open');
  const binaryClose = once(localFile, 'close');
  localFile.send(Buffer.from('text only'));
  assert.equal((await binaryClose)[0], 1003);
  const oversized = new WebSocket(endpoint, { origin });
  await once(oversized, 'open');
  const sizeClose = once(oversized, 'close');
  oversized.send('x'.repeat(10241));
  assert.equal((await sizeClose)[0], 1009);
  const a = new WebSocket(endpoint, { origin });
  await once(a, 'open');
  const joined = once(a, 'message');
  a.send(JSON.stringify({ t: 'join', code: '', name: '小石' }));
  const { code } = JSON.parse((await joined)[0]);
  const b = new WebSocket(endpoint, { origin });
  await once(b, 'open');
  const seen = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('missing state snapshot')), 3000);
    a.on('message', (raw) => {
      const packet = JSON.parse(raw.toString());
      if (packet.players?.[1]?.state?.x === -77) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  b.send(JSON.stringify({ t: 'join', code, name: '波光' }));
  b.send(JSON.stringify(move(-77, 88)));
  await seen;
  const closed = once(b, 'close');
  b.send('bad json');
  assert.equal((await closed)[0], 1007);
});

test('a silent seat resists early takeover and a late close cannot evict its replacement', () => {
  const { join, advance } = rig(),
    a = join(),
    { code, id, token } = a.joined;
  const b = join(code, '归舟');
  assert.ok(join(code, '车手', token).error);
  advance(8700);
  assert.ok(join(code, '车手', 'bogus').error);
  const c = join(code, '车手', token);
  assert.equal(c.joined.id, id);
  assert.ok(a.closed);
  assert.equal(c.room.host, id);
  c.send(move(4, 9));
  a.send(move(2, 3));
  a.drop();
  advance(65);
  assert.equal(b.room.players.length, 2);
  assert.equal(b.room.players[0]!.state!.z, 9);
});
