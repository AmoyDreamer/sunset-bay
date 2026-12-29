import type { AddressInfo } from 'node:net';
import type { Team } from '../../modules/room/team.ts';
import type { Incoming, Room } from '../../apps/game/network/packets.ts';

import { operationHint } from '../../apps/game/ui/operationHint.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { WebSocket } from 'ws';
import { roomServer } from '../../apps/lan/server.ts';
import { crewDescription, teamCaption } from '../../apps/game/network/network.ts';
import { operations } from '../../modules/room/operations.ts';
import { packMotion, unpackMotion } from '../../modules/protocol/datagram.ts';
import { preference, setLocale, t, translate } from '../../apps/game/ui/locale.ts';
import { episodes } from '../../modules/simulation/plot.ts';
import { database } from '../fixtures/room-db.ts';
import { handle } from '../../apps/worker/worker.ts';

const state = {
  x: 0,
  z: 0,
  yaw: 0,
  speed: 0,
  model: 0,
  paint: 1,
  foot: true,
  inside: 0,
  car: { x: 4, z: 45, yaw: 0 },
  chapter: 0,
  line: 0,
  cue: 0,
};

// Use two independent sockets. Subscribe before the first join because the
// identity and the first snapshot can arrive in a single socket read.
test(
  'LAN co-op keeps names, line IDs and cues across languages and reconnects',
  { timeout: 6000 },
  async (ctx) => {
    const original = preference();
    setLocale('en');
    const { server, close } = roomServer();
    const clients: WebSocket[] = [];
    ctx.onTestFinished(async () => {
      setLocale(original);
      for (const ws of clients) ws.terminate();
      await close();
    });
    const signal = AbortSignal.timeout(4800);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    async function join(name: string, language: 'en' | 'zh-CN', code = '', token?: string) {
      const ws = new WebSocket('ws://127.0.0.1:' + (server.address() as AddressInfo).port + '/ws');
      clients.push(ws);
      const packets = on(ws, 'message', { signal, close: ['close'] });
      async function until<T extends 'joined' | 'error' | 'room' = 'room'>(
        matches: (packet: Extract<Incoming, { t: T }>) => unknown,
        kind: T = 'room' as T,
      ): Promise<Extract<Incoming, { t: T }>> {
        for (;;) {
          const { done, value } = await packets.next();
          assert.ok(!done, 'Connection closed');
          const message = JSON.parse(value[0].toString());
          if (message.t === kind && matches(message)) return message;
          if (message.t === 'error') assert.fail(message.text);
        }
      }
      const send = (msg: object) => ws.send(JSON.stringify(msg));
      await once(ws, 'open', { signal });
      send({ t: 'join', name, code, token });
      const joined = await until(() => true, 'joined');
      // Reconstruct the display state used by the client from the wire.
      const caption = (room: Room, id: string) => {
        const peer = room.players.find((p) => p.id === id);
        assert(peer?.state);
        return teamCaption(
          room.team,
          [{ ...peer, state: peer.state, cue: peer.state.cue, cueUntil: 100 }],
          50,
          language,
        );
      };
      return { ws, send, joined, until, caption };
    }
    const host = await join('Zoë', 'en');
    const guest = await join('跟我走', 'zh-CN', host.joined.code);
    assert.notEqual(guest.joined.id, host.joined.id);
    guest.send({ t: 'ready', value: true });
    await host.until((m) => m.players?.some((p) => p.ready));
    host.send({ t: 'team', op: 'start' });
    const { team } = await guest.until((m) => m.team?.chapter === 0);
    assert(team);
    assert.match(crewDescription(team), /For Tomorrow/);
    guest.send({ t: 'team', op: 'stop', run: team.id });
    const error = await guest.until(() => true, 'error');
    assert.equal(error.text, '只有房主可以结束合作。');
    assert.equal(t(error.text), 'Only the host can end co-op.');
    guest.send({ t: 'move', p: state });
    const hasLine = (m: Room) => m.players?.find((p) => p.id === guest.joined.id)?.state?.line === 0;
    const en = await host.until(hasLine),
      zh = await guest.until(hasLine);
    assert.match(host.caption(en, guest.joined.id), /^跟我走 .*Auntie Pan.*Zhou/);
    assert.match(guest.caption(zh, guest.joined.id), /^跟我走 .*潘姨.*小舟/);
    assert.deepEqual(en.players[1]!.state, zh.players[1]!.state);
    assert.ok(!JSON.stringify(en).includes('Auntie Pan'));
    assert.ok(!JSON.stringify(en).includes('潘姨'));
    guest.ws.close();
    await host.until((m) => m.players?.some((p) => p.id === guest.joined.id && !p.online));
    const resumed = await join('跟我走', 'zh-CN', guest.joined.code, guest.joined.token);
    assert.equal(resumed.joined.id, guest.joined.id);
    const back = await resumed.until((m) => m.team?.id === team.id);
    assert.equal(back.team!.rev, team.rev);
    host.send({ t: 'move', p: { ...state, line: -1, cue: 3 } });
    const heard = (m: Room) => m.players?.find((p) => p.id === host.joined.id)?.state?.cue === 3;
    assert.match(resumed.caption(await resumed.until(heard), host.joined.id), /^Zoë.*我来接棒$/);
    assert.match(host.caption(await host.until(heard), host.joined.id), /^Zoë.*I’m next$/);
    resumed.send({ t: 'team', op: 'scene', run: team.id, rev: team.rev, p: state });
    const advanced = await host.until((m) => m.team?.chapter === 1);
    assert.equal(advanced.team!.driver, '跟我走');
    setLocale('zh-CN');
    assert.match(crewDescription(advanced.team), /九十八点六/);
    setLocale('en');
    assert.doesNotMatch(crewDescription(advanced.team), /\p{Script=Han}/u);
    assert.deepEqual((await resumed.until((m) => m.team?.chapter === 1)).team, advanced.team);
  },
);

test('direct and JSON updates resolve the same subtitles and all four radio IDs', () => {
  for (const [chapter, episode] of episodes.entries()) {
    for (const [line, [speaker, words]] of (episode.lines || []).entries()) {
      const sample = { ...state, chapter, line };
      const peer = { name: 'Al', state: unpackMotion(packMotion(1, sample))!.p };
      const en = teamCaption({ chapter }, [peer], 0, 'en');
      assert.ok(en.includes(translate('en', words!)));
      assert.doesNotMatch(en, /\p{Script=Han}/u);
      const zh = teamCaption({ chapter }, [peer], 0, 'zh-CN');
      assert.ok(zh.includes(speaker!) && zh.includes(words!));
      assert.equal(teamCaption({ chapter }, [{ ...peer, state: sample }], 0, 'en'), en);
      assert.equal(teamCaption({ chapter: chapter + 1 }, [peer], 0, 'en'), '');
    }
  }
  for (let cue = 1; cue <= 4; cue++) {
    const data = unpackMotion(packMotion(2, { ...state, line: -1, cue }))!.p;
    const peers = [{ name: 'Lin', state: data, cue: data.cue, cueUntil: 120 }];
    assert.match(teamCaption(null, peers, 90, 'zh-CN'), /\p{Script=Han}/u);
    assert.match(teamCaption(null, peers, 90, 'en'), /^Lin.*[a-z]$/);
    assert.equal(teamCaption(null, peers, 120, 'en'), '');
  }
});

test('online room snapshots, shared mission hints and legacy errors follow the reader’s locale', async (ctx) => {
  const original = preference();
  ctx.onTestFinished(() => {
    setLocale(original);
  });
  const db = database();
  let now = 5000;
  const call = (msg: object) => handle(db, msg, ++now);
  const { joined: a } = await call({ t: 'join', code: '', name: 'A' });
  const { joined: b } = await call({ t: 'join', code: a!.code, name: '东站' });
  setLocale('en');
  const denied = await call({ ...b, t: 'team', op: 'start', kind: 'grid' });
  assert.match(denied.error!, /房主/);
  assert.match(t(denied.error!), /host/);
  await call({ ...b, t: 'ready', value: true });
  const { room } = await call({ ...a, t: 'team', op: 'start', kind: 'grid' });
  const team = room!.team;
  const saved = structuredClone(team);
  const hint = (id: string, seat: number, hold: number) =>
    operationHint(team!, id, seat, hold, [a!.id, b!.id]);
  assert.match(hint(a!.id, 0, 0), /West substation/);
  assert.match(hint(b!.id, 1, 0), /East substation/);
  assert.match(hint(a!.id, 0, 0.55), /55%/);
  assert.match(crewDescription(team), /wind farm/);
  setLocale('zh-CN');
  assert.match(hint(a!.id, 0, 0), /西站/);
  assert.equal(crewDescription(team), operations.grid.description);
  const other = await call({ ...b, t: 'sync' });
  assert.equal(other.room!.players[1]!.name, '东站');
  assert.deepEqual(team, saved);
  assert.deepEqual(other.room!.team, saved);
});

test('completed co-op stories and both missions can switch language without changing the result', (ctx) => {
  const original = preference();
  ctx.onTestFinished(() => {
    setLocale(original);
  });
  for (const result of [
    { kind: 'relay', elapsed: 42123 },
    { kind: 'grid', elapsed: 95655 },
    { ending: 0 },
    { ending: 1 },
  ] as const) {
    const team: Team = Object.freeze({
      id: 'trial',
      rev: 1,
      gate: 0,
      changed: 0,
      driver: '',
      start: null,
      fail: 0,
      ending: null,
      chapter: 6,
      ...result,
    });
    setLocale('zh-CN');
    const chinese = crewDescription(team);
    assert.match(chinese, /\p{Script=Han}/u);
    setLocale('en');
    const english = crewDescription(team);
    assert.doesNotMatch(english, /\p{Script=Han}|\{\w+\}/u);
    if (team.kind) assert.ok(english.includes((result.elapsed! / 1000).toFixed(2)));
    else assert.match(english, /Co-op ending/);
    setLocale('zh-CN');
    assert.equal(crewDescription(team), chinese);
  }
});

test(
  'missing LAN game page can explain recovery before the language menu loads',
  { timeout: 3000 },
  async (ctx) => {
    const { server, close } = roomServer({ page: new URL('missing-game.html', import.meta.url) });
    ctx.onTestFinished(close);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    for (const [preference, language, match] of [
      ['en-US,en;q=0.9', 'en', /same folder/],
      ['zh-CN,en;q=0.8', 'zh-CN', /同一个文件夹/],
      ['fr-FR, en-GB;q=0.9, zh-CN;q=0.5', 'en', /same folder/],
      ['zh;q=0.3, en;q=0.9', 'en', /same folder/],
      ['en;q=0, zh-Hant', 'zh-CN', /同一个文件夹/],
      ['de-DE', 'zh-CN', /同一个文件夹/],
    ] as const) {
      const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/', {
        headers: { 'Accept-Language': preference },
        signal: AbortSignal.timeout(2000),
      });
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('content-language'), language);
      assert.equal(response.headers.get('vary'), 'Accept-Language');
      assert.match(await response.text(), match);
    }
  },
);
