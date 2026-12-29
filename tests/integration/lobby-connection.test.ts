import type { TestContext } from 'vitest';
import { namedMesh } from '../fixtures/graphics.ts';
import { sampleState } from '../fixtures/network.ts';
import { gameFixture } from '../fixtures/game.ts';
import type { HubPacket } from '../../modules/room/hub.ts';
import type { Game } from '../../apps/game/state.ts';
import { vehicle, fresh } from '../../modules/simulation/sim.ts';
import * as T from 'three';

import type { Room } from '../../apps/game/network/packets.ts';

import { createHub } from '../../modules/room/hub.ts';
import { stalledClock } from '../fixtures/stalled-clock.ts';
import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { makeNetwork } from '../../apps/game/network/network.ts';
import { cityLink } from '../../apps/game/network/cityLink.ts';
import { packCity } from '../../modules/protocol/streampack.ts';
import { graceMs } from '../../modules/protocol/protocol.ts';

// The server clock keeps running while the browser queues socket events.
// Deliver them separately from the client's timer and animation frames.
function lobby(ctx: TestContext) {
  let now = 1000,
    room!: Room;
  const resume = stalledClock(ctx);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const hub = createHub(() => now);
  const host = hub.connect((msg) => {
    if (msg.t === 'room') room = structuredClone(msg);
  });
  host.receive({ t: 'join', code: '', name: '岚' });
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1;
    readyState = 0;
    bufferedAmount = 0;
    inbox: string[] = [];
    onopen!: () => void;
    onclose!: () => void;
    onmessage!: (e: { data: string }) => void;
    link = hub.connect((msg) => this.inbox.push(JSON.stringify(msg)));
    constructor() {
      sockets.push(this);
    }
    send(data: string) {
      this.link.receive(JSON.parse(data));
    }
    open() {
      this.readyState = Socket.OPEN;
      this.onopen();
    }
    deliver() {
      this.onmessage({ data: this.inbox.shift()! });
    }
    flush() {
      while (this.inbox.length) this.deliver();
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.link.drop();
      this.onclose();
    }
  }

  const { client, find, g, scene } = mountLobby(ctx, room.code, Socket);
  const socket = sockets[0]!;
  socket.open();
  socket.flush();
  const ready = () => find('#netStart');
  assert.equal(ready().disabled, false);
  return {
    client,
    g,
    socket,
    sockets,
    ready,
    scene,
    host,
    hub,
    guest: () => room.players.find((p) => p.id === client.playerId),
    pause() {
      now += 8800;
      hub.tick();
    },
    frame(ms: number) {
      now += ms;
      client.update(0, new T.Camera());
    },
    timers(ms: number) {
      now += ms;
      resume(ms);
    },
  };
}

function mountLobby(ctx: TestContext, code: string, Socket?: new () => unknown) {
  // Only the inputs, button callbacks and enabled state matter here.
  const controls = new Map();
  function element() {
    return {
      isConnected: true,
      disabled: false,
      html: '',
      append() {},
      replaceChildren() {},
      set innerHTML(html: string) {
        this.html = html;
        controls.clear();
      },
      querySelector: find,
      querySelectorAll: () => [],
    };
  }
  function find(key: string) {
    if (!controls.has(key)) controls.set(key, element());
    return controls.get(key);
  }
  const events = new EventTarget();
  const globals = {
    WebSocket: Socket,
    window: events,
    location: { hash: '', protocol: 'http:', host: 'localhost' },
    document: {
      createElement: element,
      getElementById: find,
      querySelector: (selector: string) => (!Socket && selector === 'meta[name="bay-live"]' ? {} : null),
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    ctx.onTestFinished(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const car = vehicle();
  const g = gameFixture({
    car,
    p: car,
    foot: false,
    paused: true,
    save: { ...fresh(), selected: 0, colors: [0], weather: 0 },
  });
  g.life = { traffic: [], crowd: [], police: [] } as unknown as Game['life'];
  g.city = cityLink(g);
  const scene = new T.Scene();
  const client = makeNetwork({
    g,
    scene,
    toast() {},
    recover() {},
    teamChange: (team) => (g.team = team),
  });
  client.panel({ replaceChildren() {} } as HTMLElement);
  find('#netName').oninput({ target: { value: 'Riley' } });
  find('#netCode').oninput({ target: { value: code } });
  find('#netJoin').onclick();
  return { client, find, events, g, scene };
}

for (const first of ['heartbeat', 'click']) {
  test('queued snapshot after a long pause keeps ready when ' + first + ' runs first', (ctx) => {
    const l = lobby(ctx);
    l.pause();
    if (first === 'heartbeat') l.timers(86);
    assert.equal(l.ready().disabled, false);
    l.ready().onclick();
    if (first === 'click') l.frame(0);
    l.socket.flush();
    l.timers(1600);
    assert.equal(l.guest()!.ready, true, 'the host must see the guest as ready');
    assert.equal(l.sockets.length, 1, 'a healthy connection must survive the pause');
  });
}

test('a full movement buffer does not drop a ready command', (ctx) => {
  const l = lobby(ctx);
  l.socket.bufferedAmount = 32768;
  l.ready().onclick();
  assert.equal(l.guest()!.ready, true);
});

test('continuous missing packets still time out after 8500 ms', (ctx) => {
  const l = lobby(ctx);
  for (let i = 0; i < 85; i++) l.frame(100);
  assert.equal(l.socket.readyState, 1);
  l.frame(1);
  assert.equal(l.socket.readyState, 3);
});

test('a paused client gets at most one 1500 ms window to confirm silence', (ctx) => {
  const l = lobby(ctx);
  l.pause();
  l.frame(0);
  l.frame(1499);
  assert.equal(l.socket.readyState, 1);
  l.frame(2);
  assert.equal(l.socket.readyState, 3);
});

test('ready is disabled from disconnect until the first fresh roster', (ctx) => {
  const l = lobby(ctx);
  const id = l.guest()!.id;
  l.socket.close();
  assert.equal(l.ready().disabled, true, 'the socket is down');
  l.timers(500);
  const resumed = l.sockets[1];
  resumed!.open();
  resumed!.deliver(); // joined, but the roster is still queued
  assert.equal(l.ready().disabled, true, 'joined is not a roster');
  const pending: Room = JSON.parse(resumed!.inbox[0]!);
  pending.players = pending.players.filter((player) => player.id !== id);
  resumed!.onmessage({ data: JSON.stringify(pending) });
  assert.equal(l.ready().disabled, true, 'the current player must be online in the new roster');
  resumed!.flush();
  assert.equal(l.guest()!.id, id);
  assert.equal(l.ready().disabled, false);
  l.ready().onclick();
  assert.equal(l.guest()!.ready, true);
});

test('a half-open LAN connection keeps its seat until a silent socket can be replaced', (ctx) => {
  const l = lobby(ctx);
  const id = l.client.playerId;
  // Downstream went silent. The server still received the last heartbeat
  // and has not seen a close, even though this browser has disconnected.
  l.socket.readyState = 3;
  l.socket.onclose();
  for (const ms of [500, 1000, 1500, 2000, 2000, 2000]) {
    l.timers(ms);
    const next = l.sockets.at(-1);
    assert.equal(next!.readyState, 0);
    next!.open();
    next!.flush();
    assert.equal(l.client.playerId, id);
    if (!l.ready().disabled) break;
  }
  assert.equal(l.ready().disabled, false);
  assert.equal(l.client.members.length, 2);
  l.socket.link.receive({ t: 'leave' });
  l.socket.onclose();
  l.socket.onmessage({ data: JSON.stringify({ t: 'error', text: 'stale' }) });
  l.ready().onclick();
  assert.equal(l.guest()!.ready, true);
  assert.equal(l.guest()!.id, id);
});

test('an expired LAN ticket does not retry or take another seat', (ctx) => {
  const l = lobby(ctx);
  l.socket.close();
  l.timers(15001);
  const resumed = l.sockets[1];
  resumed!.open();
  resumed!.flush();
  l.timers(20000);
  assert.equal(l.client.playerId, undefined);
  assert.equal(l.sockets.length, 2);
});

test('a joined acknowledgement without a roster still times out and cannot unlock the next attempt', (ctx) => {
  const l = lobby(ctx);
  const id = l.client.playerId;
  l.socket.close();
  l.timers(500);
  const silent = l.sockets[1];
  silent!.open();
  silent!.deliver();
  for (let i = 0; i < 86; i++) l.frame(100);
  assert.equal(silent!.readyState, 3);
  silent!.flush();
  assert.equal(l.ready().disabled, true);
  l.timers(1000);
  const current = l.sockets[2];
  current!.open();
  current!.flush();
  assert.equal(l.client.playerId, id);
  assert.equal(l.ready().disabled, false);
});

test('a reconnect waits for current city ownership and co-op before publishing movement', (ctx) => {
  const l = lobby(ctx);
  const old = l.socket;
  const before = JSON.stringify({
    t: 'room',
    time: 1000,
    code: l.client.code,
    players: [l.guest()],
    host: l.client.playerId,
    team: null,
  });
  const roles: [string | null, boolean][] = [];
  l.g.city.role = (id: string | null, leader: boolean) => roles.push([id, leader]);
  l.g.city.sample = () => {
    assert.ok(roles.length, 'must confirm the new host before sending a city');
    assert.equal(l.g.team?.chapter, 1);
    return undefined;
  };
  old.close();
  l.timers(500);
  const resumed = l.sockets[1];
  resumed!.open();
  resumed!.deliver();
  l.frame(90);
  assert.equal(l.ready().disabled, true);
  const room = JSON.parse(resumed!.inbox.shift()!);
  room.team = { id: 'trip', chapter: 1, rev: 2, gate: 0 };
  resumed!.onmessage({ data: JSON.stringify(room) });
  old.onmessage({ data: before });
  old.onclose();
  l.frame(90);
  assert.deepEqual(roles, [[room.host, false]]);
  assert.equal(l.g.team!.rev, 2);
  assert.equal(l.client.host, false);
  assert.equal(l.ready().disabled, false);
});

test('six LAN seats survive host migration, co-op progress and a late socket close', () => {
  let time = 1000;
  const hub = createHub(() => time);
  const life = {
    traffic: Array.from({ length: 3 }, () => ({ x: 4, z: 40, yaw: 0, v: 3 })),
    crowd: [],
    police: [],
  };
  const city = cityLink({ life, save: { weather: 0, night: false } } as unknown as Game);
  const p = {
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    foot: true,
    inside: 0,
    model: 0,
    paint: 0,
    car: { x: 4, z: 45, yaw: 0 },
  };
  function join(name: string, code = '', token?: string) {
    const client = {} as {
      room: Room;
      error: Extract<HubPacket, { t: 'error' }>;
      joined: Extract<HubPacket, { t: 'joined' }>;
      send: (packet: unknown) => void;
      drop: () => void;
    };
    const link = hub.connect((msg) => {
      Object.assign(client, { [msg.t]: structuredClone(msg) });
      if (name === 'Observer' && msg.t === 'room') {
        city.role(msg.host, false);
        city.accept(msg.city!, 0.05);
      }
    });
    client.drop = link.drop;
    client.send = link.receive;
    client.send({ t: 'join', name, code, token });
    return client;
  }
  const host = join('Host');
  const { code, id, token } = host.joined;
  const crew = ['Deputy', 'Observer', 'North', 'West', 'South'].map((name) => join(name, code));
  const [deputy, observer] = crew;
  for (const c of crew) c.send({ t: 'ready', value: true });
  host.send({ t: 'team', op: 'start' });
  const run = host.room.team!.id;
  const stream = (n: number) => ({
    t: 'move',
    p,
    city: packCity(life, { weather: 1, night: false }, time / 1000, n),
  });
  host.send(stream(90));
  hub.tick();
  assert.equal(city.version, 90);
  host.drop();
  assert.equal(observer!.room.host, deputy!.joined.id);
  assert.equal(observer!.room.players.length, 6);
  assert.equal(observer!.room.players[0]!.online, false);
  assert.equal(city.version, 0);
  assert.match(join('Extra', code).error.text, /已满/);
  deputy!.send(stream(1));
  observer!.send(stream(900));
  deputy!.send({ t: 'team', op: 'scene', run, rev: 1, p });
  assert.equal(city.version, 1);
  assert.equal(observer!.room.team!.chapter, 1);
  const activeCity = observer!.room.city;
  time += 7000;
  const back = join('Host', code, token);
  assert.equal(back.joined.id, id);
  assert.equal(back.room.host, deputy!.joined.id);
  assert.equal(back.room.team!.rev, 2);
  assert.equal(back.room.city, activeCity);
  assert.equal(city.version, 1);
  assert.deepEqual(
    back.room.players.map((m) => m.id),
    [id, ...crew.map((c) => c.joined.id)],
  );
  host.send({ t: 'team', op: 'stop', run });
  host.drop();
  back.send({ t: 'team', op: 'stop', run });
  assert.match(back.error.text, /房主/);
  back.send(stream(91));
  hub.tick();
  assert.equal(observer!.room.city, activeCity);
  deputy!.send(stream(2));
  hub.tick();
  assert.equal(city.version, 2);
  assert.equal(observer!.room.team!.id, run);
  back.drop();
  time += graceMs - 1;
  assert.match(join('Extra', code).error.text, /已满/);
  time++;
  // A new join may arrive just before the next 80 ms server tick.
  assert.ok(join('Extra', code).joined);
  assert.match(join('Host', code, token).error.text, /过期/);
  assert.equal(observer!.room.players.length, 6);
  assert.equal(observer!.room.host, deputy!.joined.id);
  assert.equal(observer!.room.team!.rev, 2);
});

test('a reserved offline cloud seat blocks the race but not co-op for two ready players', async (ctx) => {
  let now = 1000;
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearTimeout', 'clearInterval'] });
  ctx.onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const code = 'ABCDEF';
  const host = { id: 'host', name: 'Riley', online: true };
  const guest = { id: 'guest', name: '岚', online: true, ready: true };
  const away = { id: 'away', name: 'Lin', online: false, ready: true };
  const players = [host, guest, away];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, { body } = {}) => {
    const joining = JSON.parse(String(body)).t === 'join';
    return Response.json({
      joined: joining ? { t: 'joined', code, id: host.id, token: 'A'.repeat(28) } : undefined,
      room: { t: 'room', time: now, code, host: host.id, players },
    });
  });
  const { client, find } = mountLobby(ctx, code);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(client.playerId, host.id);
  assert.equal(find('#netTeam').disabled, false, 'online players can still start co-op');
  assert.equal(find('#netStart').disabled, true, 'the Worker requires all reserved seats online');

  players.pop(); // The absent player's reservation expires.
  now += 500;
  vi.advanceTimersByTime(500);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(find('#netStart').disabled, false, 'remaining players can now race');
  assert.equal(find('#netTeam').disabled, false);
});

test('leaving during cloud reconnect backoff releases the original seat once', async (ctx) => {
  let now = 1000;
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearTimeout', 'clearInterval'] });
  ctx.onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const identity = { code: 'ABCDEF', token: 'A'.repeat(28) };
  const requests: { packet: Record<string, unknown>; options: RequestInit; url: unknown }[] = [];
  const ack = Promise.withResolvers<Response>();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options = {}) => {
    const packet = JSON.parse(String(options.body));
    requests.push({ url, options, packet });
    if (packet.t === 'leave') return ack.promise;
    if (packet.t !== 'join') throw new Error('Temporary network failure');
    return Response.json({
      joined: { t: 'joined', ...identity, id: 'guest' },
      room: {
        t: 'room',
        time: now,
        code: identity.code,
        host: 'host',
        players: [
          { id: 'host', name: '岚', online: true },
          { id: 'guest', name: 'Riley', online: true },
        ],
      },
    });
  });
  const tick = async (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
  const { client, find, events } = mountLobby(ctx, identity.code);
  await tick(0);
  assert.equal(client.playerId, 'guest');
  assert.equal(find('#netStart').disabled, false);
  // Three failed polls close the transport. The first rejoin is due 500 ms later.
  for (let i = 0; i < 3; i++) await tick(450);
  const types = () => requests.map(({ packet }) => packet.t);
  assert.deepEqual(types(), ['join', 'sync', 'sync', 'sync']);
  assert.equal(find('#netStart').disabled, true);
  find('#netLeave').onclick();
  assert.equal(types().at(-1), 'leave', 'exit must send before the scheduled reconnect');
  assert.equal(client.playerId, undefined);
  const { url, options, packet } = requests.at(-1)!;
  assert.equal(new URL(String(url), 'https://game.invalid').pathname, '/api/room');
  assert.equal(options.method, 'POST');
  assert.equal(options.keepalive, true);
  if (options.signal) {
    assert.ok(requests.slice(0, -1).every((request) => request.options.signal !== options.signal));
  }
  assert.deepEqual(packet, { ...identity, t: 'leave' });

  // Closing the page before the acknowledgement must neither duplicate nor cancel the exit.
  events.dispatchEvent(new Event('pagehide'));
  await tick(2000);
  assert.ok(!options.signal?.aborted);
  ack.resolve(Response.json({ left: true }));
  await tick(25000);
  assert.deepEqual(types(), ['join', 'sync', 'sync', 'sync', 'leave']);
  assert.equal(client.playerId, undefined);
});

for (const outage of ['11.5 seconds', 'permanent', 'expired']) {
  test('cloud reconnect with six seats: ' + outage, async (ctx) => {
    let now = 1000;
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearTimeout', 'clearInterval'] });
    ctx.onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const code = 'ABCDEF';
    const players = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'Driver ' + i, online: true }));
    const joined = { t: 'joined', code, token: 'A'.repeat(28), id: 'p0' };
    const attempts: number[] = [];
    let reusedTicket = true;
    let outageStart: number | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, { body } = {}) => {
      const packet = JSON.parse(String(body));
      const joining = packet.t === 'join';
      if (outageStart !== null) {
        if (joining) attempts.push(now - outageStart);
        if (packet.token !== joined.token) reusedTicket = false;
        if (outage === 'expired') return Response.json({ error: 'Expired', expired: true });
        if (outage === 'permanent' || now - outageStart < 11500) throw new TypeError('offline');
      }
      const rev = outageStart === null ? 1 : 2;
      return Response.json({
        joined: joining ? joined : undefined,
        room: {
          t: 'room',
          time: now,
          code,
          host: rev === 1 ? 'p0' : 'p1',
          players,
          team: { id: 'trip', chapter: rev - 1, rev, gate: 0 },
        },
      });
    });
    const { client, find, g } = mountLobby(ctx, code);
    const advance = async (ms: number) => {
      for (let left = ms; left > 0; left -= 250) {
        now += 250;
        vi.advanceTimersByTime(250);
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(client.host, true);
    assert.equal(g.team!.rev, 1);
    outageStart = now;
    await advance(11500);
    if (outage === '11.5 seconds') {
      assert.equal(client.playerId, joined.id);
      assert.equal(find('#netTeam').disabled, true);
      await advance(2500);
      assert.equal(client.host, false);
      assert.equal(client.members.length, 6);
      assert.equal(g.team!.rev, 2);
      assert.equal(find('#netTeam').disabled, false);
      // The next independent outage gets its own deadline.
      const previous = attempts.length;
      outageStart = now;
      await advance(14000);
      assert.ok(attempts.length > previous);
      assert.equal(client.playerId, joined.id);
      assert.equal(find('#netTeam').disabled, false);
    } else {
      await advance(15000);
      assert.equal(client.playerId, undefined);
      assert.equal(g.team, null);
      if (outage === 'expired') assert.equal(attempts.length, 0);
      else {
        assert.ok(attempts.length > 5 && attempts.length < 15);
        assert.ok(attempts.at(-1)! >= 20000 && attempts.at(-1)! < 24000);
        assert.ok(attempts.slice(1).every((ms, i) => ms - attempts[i]! >= 500));
      }
      const count = attempts.length;
      await advance(5000);
      assert.equal(attempts.length, count);
    }
    assert.equal(reusedTicket, true);
  });
}

function renderedLobby(ctx: TestContext) {
  const l = lobby(ctx);
  const canvas = new Proxy(
    { measureText: () => ({ width: 60 }), createRadialGradient: () => ({ addColorStop() {} }) },
    {
      get: (obj, key) => Reflect.get(obj, key) ?? (() => {}),
    },
  );
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((name) =>
    name === 'canvas' ? ({ getContext: () => canvas } as unknown as HTMLCanvasElement) : create(name),
  );
  return l;
}

test('an out-of-range name tag is available to lobby compilation before the first visible frame', (ctx) => {
  const { client, host, hub, socket, scene, g, frame } = renderedLobby(ctx);
  const car = { x: 0, z: -269, yaw: 0 };
  host.receive({ t: 'move', p: { ...car, foot: false, car, inside: null, model: 0, paint: 0, speed: 0 } });
  hub.tick();
  socket.flush();
  frame(16);
  assert.equal(client.peers.size, 1);
  const tag = scene.children.find((o): o is T.Sprite => o instanceof T.Sprite);
  assert.ok(tag, 'The first peer must be reachable by scene.traverse even while out of range');
  assert.equal(tag.visible, false);
  g.p.z = car.z + 8;
  frame(16);
  assert.equal(tag.visible, true);
  g.inside = 1;
  frame(16);
  assert.equal(tag.visible, false);
  const dispose = vi.spyOn(tag.material.map!, 'dispose');
  client.leave('');
  assert.equal(tag.parent, null);
  assert.equal(dispose.mock.calls.length, 1);
});

function visiblePeer(ctx: TestContext) {
  const l = renderedLobby(ctx);
  const show = (model: number, paint = 0) => {
    l.host.receive({
      t: 'move',
      p: sampleState({ x: 4, z: 36, foot: true, model, paint, stamp: performance.now() }),
    });
    l.hub.tick();
    l.socket.flush();
    l.frame(80);
  };
  show(0);
  return { ...l, show };
}

for (const by of ['host', 'guest']) {
  test('leaving as ' + by + ' frees per-avatar buffers without disposing shared skins', (ctx) => {
    const { host, client, socket, scene } = visiblePeer(ctx);
    const group = scene.children.find((o) => o.children[0] instanceof T.SkinnedMesh);
    assert.ok(group?.visible);
    const [skin, shadow] = group.children;
    assert(skin instanceof T.SkinnedMesh && shadow instanceof T.Mesh);
    skin.skeleton.computeBoneTexture();
    const contact = vi.spyOn(shadow.geometry, 'dispose');
    const bones = vi.spyOn(skin.skeleton.boneTexture!, 'dispose');
    const fabric = vi.spyOn(skin.material, 'dispose');
    const body = vi.spyOn(skin.geometry, 'dispose');
    const shade = vi.spyOn(shadow.material, 'dispose');
    const trim = vi.spyOn(namedMesh(scene, 'trim').material, 'dispose');
    if (by === 'host') {
      host.receive({ t: 'leave' });
      socket.flush();
    } else client.leave('');
    assert.equal(client.peers.size, 0);
    assert.equal(group.parent, null);
    client.leave('');
    assert.equal(bones.mock.calls.length, 1);
    assert.equal(contact.mock.calls.length, 1);
    assert.equal(trim.mock.calls.length, 1);
    assert.equal(body.mock.calls.length + fabric.mock.calls.length + shade.mock.calls.length, 0);
  });
}

test('changing peer paint and model releases only replaced wheel materials', (ctx) => {
  const { scene, show, client } = visiblePeer(ctx);
  const trim = namedMesh(scene, 'trim');
  const wheel = vi.spyOn(trim.material, 'dispose');
  const shared = vi.spyOn(trim.geometry, 'dispose');
  const paint = vi.spyOn(namedMesh(scene, 'bodywork').material, 'dispose');
  show(0);
  assert.equal(wheel.mock.calls.length, 0);
  show(0, 1);
  const replacement = namedMesh(scene, 'trim');
  assert.notEqual(replacement, trim);
  assert.equal(replacement.geometry, trim.geometry);
  assert.equal(wheel.mock.calls.length, 1);
  const next = vi.spyOn(replacement.material, 'dispose');
  show(1, 1);
  assert.equal(next.mock.calls.length, 1);
  client.leave('');
  assert.equal(shared.mock.calls.length + paint.mock.calls.length, 0);
});
