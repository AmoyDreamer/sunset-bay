import type { TestContext } from 'vitest';
import { sampleState, expectMessage } from '../fixtures/network.ts';

import type { Incoming } from '../../apps/game/network/packets.ts';

type Pending = {
  packet: { t: string; value?: boolean; p?: Record<string, unknown>; [field: string]: unknown };
  signal: AbortSignal;
  resolve: (response: { ok: boolean; json?: () => Promise<unknown> }) => void;
};
import { stalledClock } from '../fixtures/stalled-clock.ts';
import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { cloudRoom, leaveCloud } from '../../apps/game/network/internet.ts';
import { handle } from '../../apps/worker/worker.ts';
import { database } from '../fixtures/room-db.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));

// Only the clock and fetch are simulated. A large tick runs all overdue
// callbacks at the same wall time, before queued replies reach the client.
async function room(ctx: TestContext) {
  let now = 0,
    lost = 0;
  const sent: Pending[] = [],
    received: Incoming[] = [];
  const resume = stalledClock(ctx);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(globalThis, 'fetch').mockImplementation((_, { body, signal } = {}) => {
    const packet = JSON.parse(String(body));
    const { promise, resolve, reject } = Promise.withResolvers<Response>();
    signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
    sent.push({ packet, signal: signal!, resolve: (response) => resolve(response as Response) });
    return promise;
  });
  const transport = cloudRoom(
    { t: 'join', name: 'Test', code: '' },
    (msg) => received.push(msg),
    () => lost++,
  );
  ctx.onTestFinished(() => transport.close());
  async function tick(ms: number) {
    now += ms;
    resume(ms);
    await settle();
  }
  async function reply(request: Pending, snapshot = {}) {
    const { packet, resolve } = request;
    const response = {
      room: {
        t: 'room',
        time: now,
        players: [{ id: 'a' }, { id: 'b', ready: packet.value === true }],
        ...snapshot,
      },
      joined: packet.t === 'join' ? { t: 'joined', code: 'ABCDEF', id: 'a', token: 'guest' } : undefined,
    };
    resolve({ ok: true, json: async () => response });
    await settle();
  }
  // A 540 ms round trip and two idle drivers open three polling slots.
  await tick(540);
  await reply(sent[0]!);
  await tick(280);
  await tick(280);
  assert.deepEqual(
    sent.map((r) => r.packet.t),
    ['join', 'sync', 'sync', 'sync'],
  );
  return { tick, reply, transport, sent, received, losses: () => lost };
}

test('join, sync and leave stay on the original endpoint without ambient credentials', async (ctx) => {
  const { transport } = await room(ctx);
  transport.close();
  const calls = vi.mocked(fetch).mock.calls;
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ left: true }));
  await leaveCloud({ code: 'ABCDEF', token: 'guest' });
  assert.deepEqual(
    calls.map(([, options]) => JSON.parse(String(options?.body)).t),
    ['join', 'sync', 'sync', 'sync', 'leave'],
  );
  for (const [path, options] of calls) {
    assert.equal(path, '/api/room');
    assert.equal(options?.method, 'POST');
    assert.equal(options?.mode, 'same-origin');
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.referrerPolicy, 'origin');
    assert.equal(options?.cache, 'no-store');
  }
  assert.equal(calls.at(-1)?.[1]?.keepalive, true);
});

test('six racing clients pace overlapping requests and send only the latest position', async (ctx) => {
  let now = 0;
  const players = Array.from({ length: 6 }, (_, i) => ({ id: String(i) }));
  const counts = players.map(() => ({ sent: [] as { at: number; stamp: number }[], busy: 0, peak: 0 }));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  ctx.onTestFinished(() => {
    vi.useRealTimers();
  });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, { body } = {}) => {
    const { t, token, name, p } = JSON.parse(String(body));
    const id = token ?? name;
    const stats = counts[id];
    if (t === 'sync') stats!.sent.push({ at: now, stamp: p.stamp });
    stats!.peak = Math.max(stats!.peak, ++stats!.busy);
    const time = now;
    await new Promise((resolve) => setTimeout(resolve, 340));
    stats!.busy--;
    return Response.json({
      joined: t === 'join' ? { t: 'joined', code: 'ABCDEF', id, token: id } : undefined,
      room: {
        t: 'room',
        players,
        time,
        race: { ended: false, rows: players.map(({ id }) => ({ id, cp: 0, x: 4 })) },
      },
    });
  });
  const clients = players.map(({ id }) =>
    cloudRoom({ t: 'join', code: '', name: id }, () => {}, assert.fail),
  );
  ctx.onTestFinished(() => clients.forEach((c) => c.close()));
  for (now = 5; now < 5340; now += 5) {
    for (const c of clients) c.send({ t: 'move', follower: false, p: sampleState({ stamp: now }) });
    vi.advanceTimersByTime(5);
    await settle();
  }
  for (const { sent, peak } of counts) {
    assert.ok(peak > 1 && peak <= 5);
    assert.equal(sent.length, 40, 'five seconds of racing at eight polls per second');
    assert.ok(sent.every(({ at, stamp }, i) => at === stamp && (!i || at - sent[i - 1]!.at >= 125)));
  }
});

test('a delayed poll cannot roll back a command at the same server millisecond', async (ctx) => {
  const { reply, transport, sent, received } = await room(ctx);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  await reply(sent.at(-1)!, { team: { chapter: 0, gate: 0, rev: 1 } });
  await reply(sent[2]!);
  await reply(sent[1]!, { time: 900 });
  assert.equal(expectMessage(received.at(-1), 'room').team?.rev, 1);
});

test('a newer chapter supersedes old positions but cannot hide their delivery delay', async (ctx) => {
  const { tick, reply, transport, sent, received } = await room(ctx);
  await tick(1600);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  await tick(80);
  await reply(sent.at(-1)!, { team: { id: 'run', chapter: 0, gate: 0, rev: 1 } });
  await reply(sent[1]!, { time: 2000 });
  await tick(500);
  assert.equal(expectMessage(received.at(-1), 'room').team?.id, 'run');
  assert.equal(sent.length, 5, 'the remaining two slow polls must drain first');
});

test('a fast story command bypasses a movement backlog without reopening it', async (ctx) => {
  const { tick, reply, transport, sent, losses } = await room(ctx);
  const polls = () => sent.filter((r) => r.packet.t === 'sync');
  const [first, second, third] = polls();
  await tick(1600);
  await reply(first!);
  const team = { id: 'run', chapter: 2, gate: 0, rev: 5 };
  transport.send({ t: 'team', p: sampleState(), op: 'gate', run: 'run', rev: 4, index: 2 });
  const command = sent.at(-1)!;
  assert.equal(command.packet.t, 'team');
  await tick(100);
  await reply(command, { team });
  await tick(400);
  await reply(second!, { time: 2000 });
  await tick(400);
  assert.equal(polls().length, 3, 'drain existing movement requests even after a fast command');
  for (const stamp of [3500, 3550, 3600]) {
    transport.send({ t: 'move', follower: false, p: sampleState({ stamp }) });
  }
  await reply(third!, { time: 2100 });
  assert.equal(polls().length, 4);
  assert.equal(polls().at(-1)!.packet.p?.stamp, 3600);
  await tick(500);
  assert.equal(polls().length, 4, 'old responses must not refill the pipeline');
  assert.equal(losses(), 0);
});

test('a movement timeout drains the backlog even if a subsequent command succeeds', async (ctx) => {
  const { tick, transport, reply, sent, losses } = await room(ctx);
  await tick(4740);
  assert.ok(sent[1]!.signal.aborted);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  await tick(50);
  await reply(sent.at(-1)!, { team: { id: 'run', chapter: 0, gate: 0, rev: 1 } });
  await tick(220);
  assert.equal(sent.length, 5);
  await reply(sent[2]!, { time: 5000 });
  await reply(sent[3]!, { time: 5100 });
  assert.equal(sent.length, 6);
  assert.equal(losses(), 0);
});

test('a failed movement poll breaks a run of fast replies during recovery', async (ctx) => {
  const { tick, reply, sent, losses } = await room(ctx);
  await tick(1600);
  for (const poll of sent.slice(1)) await reply(poll);
  for (const ok of [true, false, true]) {
    const request = sent.at(-1)!;
    await tick(100);
    if (ok) await reply(request);
    else {
      request.resolve({ ok: false });
      await settle();
    }
    await tick(500);
    assert.notEqual(sent.at(-1), request);
  }
  const count = sent.length;
  await tick(600);
  assert.equal(sent.length, count, 'one good reply after a loss cannot restore parallel polls');
  assert.equal(losses(), 0);
});

test('a pre-command poll cannot confirm a later launch, even if its response arrives last', async (ctx) => {
  const { tick, reply, transport, sent } = await room(ctx);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  const first = sent.at(-1);
  const snapshot = {
    host: 'a',
    players: [
      { id: 'a', online: true },
      { id: 'b', online: true },
    ],
  };
  await reply(sent[2]!, { ...snapshot, team: { id: 'old', chapter: 0, gate: 0, rev: 1 } });
  assert.equal(first!.signal.aborted, false);
  first!.resolve({ ok: false });
  await settle();
  await tick(400);
  assert.equal(sent.filter((r) => r.packet.t === 'team').length, 2);
});

test('a previous finish or a race without this seat cannot consume a pending Ready', async (ctx) => {
  const { tick, reply, transport, sent } = await room(ctx);
  for (const pending of sent.slice(1, 4)) await reply(pending);
  transport.send({ t: 'ready', value: true });
  const command = sent.at(-1);
  assert.equal(command!.packet.t, 'ready');
  for (const race of [
    { id: 'old', ended: true, rows: [{ id: 'a', cp: 0, x: 4 }] },
    { id: 'other', ended: false, rows: [{ id: 'b', cp: 0, x: 4 }] },
  ]) {
    await tick(2400);
    assert.equal(sent.at(-1)!.packet.t, 'sync');
    await reply(sent.at(-1)!, {
      players: [
        { id: 'a', online: true, ready: false },
        { id: 'b', online: true },
      ],
      team: { chapter: 6, ending: 0 },
      race,
    });
    assert.equal(command!.signal.aborted, false);
  }
  await reply(command!);
});

test('a late command error cannot undo a newer launch receipt', async (ctx) => {
  const { tick, reply, transport, sent, received } = await room(ctx);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  const command = sent.at(-1);
  // The response arrived but parsing was delayed beyond the confirming poll.
  const late = Promise.withResolvers<{ error: string }>();
  command!.resolve({ ok: true, json: () => late.promise });
  for (const pending of sent.slice(1, 4)) await reply(pending);
  await tick(2400);
  await reply(sent.at(-1)!, {
    host: 'a',
    players: [
      { id: 'a', online: true },
      { id: 'b', online: true },
    ],
    team: { id: 'current', chapter: 0, gate: 0, rev: 1 },
  });
  assert.equal(command!.signal.aborted, true);
  late.resolve({ error: 'already running' });
  await settle();
  assert.equal(expectMessage(received.at(-1), 'room').team?.id, 'current');
  assert.equal(sent.filter((r) => r.packet.t === 'team').length, 1);
});

test('three unconfirmed command failures still require reconnect despite healthy polls', async (ctx) => {
  const { tick, reply, transport, sent, losses } = await room(ctx);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  for (const pending of sent.slice(1, 4)) await reply(pending);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const command = sent.at(-1);
    assert.equal(command!.packet.t, 'team');
    await tick(2400);
    assert.equal(sent.at(-1)!.packet.t, 'sync');
    await reply(sent.at(-1)!);
    command!.resolve({ ok: false });
    await settle();
    assert.equal(losses(), attempt === 3 ? 1 : 0);
    await tick(400);
  }
  assert.equal(sent.filter((r) => r.packet.t === 'team').length, 3);
});

test('late failures from overtaken polls do not disconnect a healthy room', async (ctx) => {
  const { tick, reply, transport, sent, losses } = await room(ctx);
  transport.send({ t: 'team', p: sampleState(), op: 'start' });
  await reply(sent.at(-1)!);
  for (const request of sent.slice(1, 4)) request.resolve({ ok: false });
  await settle();
  assert.equal(losses(), 0);
  await tick(300);
  assert.equal(sent.at(-1)!.packet.t, 'sync');
});

test('repeated team claims during a failed attempt share one bounded retry', async (ctx) => {
  const { tick, reply, transport, sent, losses } = await room(ctx);
  const cmd = { t: 'team' as const, p: sampleState(), op: 'gate', run: 'drive', rev: 4, index: 2 };
  const claims = () => sent.filter((r) => r.packet.t === 'team');
  transport.send(cmd);
  transport.send({ ...cmd });
  claims()[0]!.resolve({ ok: false });
  await settle();
  await tick(390);
  assert.equal(claims().length, 1);
  await tick(10);
  assert.equal(claims().length, 2);
  await reply(claims()[1]!);
  await tick(500);
  assert.equal(claims().length, 2);
  assert.equal(losses(), 0);
});

for (const [label, claim, progress, attempts, backoff] of [
  [
    'gate before the third attempt times out',
    { op: 'gate', rev: 4, index: 0 },
    { chapter: 2, gate: 0, rev: 5 },
    3,
    false,
  ],
  [
    'final scene during retry backoff',
    { op: 'scene', rev: 15, choice: 0 },
    { chapter: 6, ending: 0, rev: 16 },
    1,
    true,
  ],
] as const) {
  test(`shared progress supersedes a guest's ${label}`, async (ctx) => {
    const { tick, reply, transport, sent, received, losses } = await room(ctx);
    transport.send({ t: 'team', p: sampleState(), run: 'drive', ...claim });
    for (const pending of sent.slice(1, 4)) await reply(pending);
    for (let i = 1; i < attempts; i++) {
      sent.at(-1)!.resolve({ ok: false });
      await settle();
      await tick(400);
    }
    const command = sent.at(-1)!;
    assert.equal(command.packet.t, 'team');
    await tick(2400);
    const poll = sent.at(-1)!;
    assert.equal(poll.packet.t, 'sync');
    if (backoff) {
      command.resolve({ ok: false });
      await settle();
    }
    await reply(poll, {
      host: 'b',
      players: [
        { id: 'a', online: true },
        { id: 'b', online: true },
      ],
      team: { id: 'drive', ...progress },
    });
    await tick(2900);
    await tick(400);
    assert.equal(expectMessage(received.at(-1), 'room').team?.rev, progress.rev);
    assert.equal(
      sent.filter((r) => r.packet.t === 'team').length,
      attempts,
      'do not retry an obsolete claim',
    );
    assert.equal(losses(), 0, 'do not reconnect after receiving newer progress');
  });
}

test('a co-op update drops only superseded actions from the active request and queue', async (ctx) => {
  const { tick, reply, transport, sent, losses } = await room(ctx);
  const action = { t: 'team' as const, p: sampleState(), run: 'drive', rev: 4 };
  transport.send({ ...action, op: 'roll' });
  const pending = sent.at(-1)!;
  transport.send({ ...action, op: 'gate', index: 0 });
  transport.send({ ...action, op: 'retry', rev: 5 });
  // A movement request initiated earlier can reach the database after a
  // teammate advances the run. The old revision can no longer be claimed.
  await reply(sent[3]!, {
    host: 'b',
    players: [
      { id: 'a', online: true },
      { id: 'b', online: true },
    ],
    team: { id: 'drive', chapter: 2, gate: 0, rev: 5 },
  });
  assert.ok(pending.signal.aborted);
  await tick(10);
  assert.deepEqual(
    sent.filter((r) => r.packet.t === 'team').map((r) => r.packet.op),
    ['roll', 'retry'],
  );
  assert.equal(losses(), 0);
});

test('unchanged progress and a higher revision from another run cannot confirm a guest claim', async (ctx) => {
  const { tick, reply, transport, sent, losses } = await room(ctx);
  transport.send({ t: 'team', p: sampleState(), op: 'gate', run: 'drive', rev: 4, index: 0 });
  const command = sent.at(-1)!;
  for (const pending of sent.slice(1, 4)) await reply(pending);
  for (const team of [
    { id: 'drive', chapter: 2, gate: 0, rev: 4 },
    { id: 'other', chapter: 2, gate: 0, rev: 5 },
  ]) {
    await tick(2400);
    assert.equal(sent.at(-1)!.packet.t, 'sync');
    await reply(sent.at(-1)!, {
      host: 'b',
      players: [
        { id: 'a', online: true },
        { id: 'b', online: true },
      ],
      team,
    });
    assert.equal(command.signal.aborted, false);
  }
  command.resolve({ ok: false });
  await settle();
  await tick(400);
  assert.deepEqual(sent.at(-1)!.packet, command.packet);
  assert.equal(losses(), 0);
});

test('sustained command failures stop at three attempts and allow a fresh ticket resume', async (ctx) => {
  const { tick, reply, transport, sent, received, losses } = await room(ctx);
  const { code, token } = expectMessage(received[0], 'joined');
  assert(token);
  transport.send({ t: 'ready', value: true });
  for (const poll of sent.slice(1)) await reply(poll);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const request = sent.at(-1);
    assert.equal(request!.packet.t, 'ready');
    assert.equal(request!.packet.value, true);
    request!.resolve({ ok: false });
    await settle();
    assert.equal(losses(), attempt === 3 ? 1 : 0);
    await tick(400);
  }
  await tick(6000);
  assert.equal(sent.length, 7, 'join, three polls, three command attempts');
  const resumed: string[] = [];
  const fresh = cloudRoom(
    { t: 'join', code, token, name: 'Test' },
    (msg) => resumed.push(msg.t),
    assert.fail,
  );
  ctx.onTestFinished(() => fresh.close());
  assert.equal(sent.at(-1)!.packet.token, token);
  await tick(540);
  await reply(sent.at(-1)!);
  assert.deepEqual(resumed, ['joined', 'room']);
  assert.equal(sent.at(-1)!.packet.t, 'sync');
  assert.equal(losses(), 1);
});

test('an expired ticket cancels outstanding polls and reports loss just once', async (ctx) => {
  const { tick, transport, sent, received, losses } = await room(ctx);
  transport.send({ t: 'ready', value: true });
  sent[1]!.resolve(Response.json({ error: 'expired', expired: true }));
  await settle();
  assert.equal(expectMessage(received.at(-1), 'error').text, 'expired');
  assert.equal(expectMessage(received.at(-1), 'error').expired, true);
  assert.ok(sent.slice(2).every((r) => r.signal.aborted));
  await tick(12000);
  assert.equal(losses(), 1);
  assert.equal(sent.length, 4);
});

test('queued replies survive overdue deadlines and release a single ready command', async (ctx) => {
  const { tick, reply, transport, sent, received, losses } = await room(ctx);
  const waiting = sent.slice(1);
  transport.send({ t: 'ready', value: true });
  await tick(8800);
  assert.equal(losses(), 0, 'one stalled frame is not three separate outages');
  assert.ok(waiting.every((r) => !r.signal.aborted));
  for (const request of waiting) await reply(request);
  assert.equal(sent.at(-1)!.packet.t, 'ready');
  await reply(sent.at(-1)!);
  assert.equal(expectMessage(received.at(-1), 'room').players[1]!.ready, true);
  await tick(1000);
  assert.equal(sent.filter((r) => r.packet.t === 'ready').length, 1);
  assert.equal(losses(), 0);
});

test('one batch that never answers expires together and polling recovers', async (ctx) => {
  const { tick, reply, sent, received, losses } = await room(ctx);
  const waiting = sent.slice(1);
  await tick(8800);
  await tick(500);
  assert.ok(
    waiting.every((r) => r.signal.aborted),
    'the grace period must expire',
  );
  assert.equal(losses(), 0);
  await tick(450);
  const retry = sent.at(-1);
  assert.ok(!waiting.includes(retry!) && !retry!.signal.aborted);
  const before = received.length;
  await reply(retry!);
  assert.equal(received.length, before + 1);
});

test('ordinary independent HTTP timeouts still report a lost connection once', async (ctx) => {
  const { tick, losses } = await room(ctx);
  for (let i = 0; i < 52; i++) await tick(100);
  assert.equal(losses(), 0);
  await tick(100);
  assert.equal(losses(), 1);
  await tick(12000);
  assert.equal(losses(), 1);
});

test('explicit HTTP failures remain distinct even during the drain window', async (ctx) => {
  const { tick, sent, losses } = await room(ctx);
  await tick(8800);
  for (const request of sent.slice(1)) request.resolve({ ok: false });
  await settle();
  assert.equal(losses(), 1);
});

test('deadlines after the pause keep their original timeout', async (ctx) => {
  const { tick, reply, sent, losses } = await room(ctx);
  const [first, second, third] = sent.slice(1);
  // At recovery the first request is 270 ms overdue, the next is due in 10 ms.
  await tick(5010);
  await tick(10);
  assert.equal(second!.signal.aborted, true);
  await tick(280);
  assert.equal(third!.signal.aborted, true);
  assert.equal(first!.signal.aborted, false);
  await reply(first!);
  assert.equal(losses(), 0);
});

test('a prolonged outage is bounded even when every deadline arrives late', async (ctx) => {
  const { tick, losses } = await room(ctx);
  for (let i = 1; i <= 3; i++) {
    await tick(8800);
    await tick(500);
    assert.equal(losses(), i === 3 ? 1 : 0);
    await tick(450);
  }
});

test('cancelling an initial join releases a seat even when the ticket arrives late', async () => {
  const pending = Promise.withResolvers<Response>();
  const requests: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, options) => {
    const packet = JSON.parse(String(options!.body));
    requests.push(packet.t);
    if (packet.t !== 'join') return Response.json({ left: true });
    options!.signal!.addEventListener('abort', () => pending.reject(options!.signal!.reason), { once: true });
    return pending.promise;
  });
  const received: (Incoming | 'lost')[] = [];
  const transport = cloudRoom(
    { t: 'join', name: 'Test', code: '' },
    (msg) => received.push(msg),
    () => received.push('lost'),
  );
  transport.close();
  pending.resolve(Response.json({ joined: { t: 'joined', code: 'ABCDEF', token: 'guest' } }));
  await settle();
  assert.deepEqual(received, []);
  assert.deepEqual(requests, ['join', 'leave']);
});

test('a burst of parallel losses inside a slow round trip keeps the current ticket', async (ctx) => {
  const { tick, sent, losses, reply, received } = await room(ctx);
  const batch = sent.slice(1);
  for (const poll of batch) poll.resolve({ ok: false });
  await settle();
  assert.equal(losses(), 0);
  await tick(400);
  assert.equal(sent.length, 5);
  assert.equal(sent.at(-1)!.packet.t, 'sync');
  await reply(sent.at(-1)!, { team: { chapter: 0, gate: 0, rev: 6 } });
  assert.equal(expectMessage(received.at(-1), 'room').team!.rev, 6);
  assert.equal(losses(), 0);
});

test('two lost movement polls cannot consume a chapter command retry', async (ctx) => {
  const { tick, reply, sent, losses, transport } = await room(ctx);
  for (const poll of sent.slice(1, 3)) poll.resolve({ ok: false });
  await settle();
  transport.send({ t: 'team', p: sampleState(), op: 'gate', run: 'drive', rev: 4, index: 2 });
  const claim = sent.at(-1);
  claim!.resolve({ ok: false });
  await settle();
  assert.equal(losses(), 0);
  await tick(400);
  const retry = sent.at(-1);
  assert.notEqual(retry, claim);
  assert.deepEqual(retry!.packet, claim!.packet);
  await reply(retry!, { team: { chapter: 0, gate: 0, rev: 5 } });
  assert.equal(losses(), 0);
});

for (const [label, command, applied, delay = 0, launch] of [
  ['co-op acknowledgement', { t: 'team', op: 'start' }, true],
  ['pair of co-op requests', { t: 'team', op: 'start' }, false],
  ['race acknowledgement', { t: 'start' }, true],
  ['ready acknowledgement', { t: 'ready', value: true }, true],
  ['ready reply followed by a race', { t: 'ready', value: true }, true, 0, { t: 'start' }],
  ['ready reply followed by co-op', { t: 'ready', value: true }, true, 0, { t: 'team', op: 'start' }],
  ['race acknowledgement past countdown', { t: 'start' }, true, 2100],
  ['co-op acknowledgement entering retry backoff', { t: 'team', op: 'start' }, true, 3000],
] as const) {
  test('six seats stay online through a lost ' + label, async (ctx) => {
    let now = 1000;
    const db = database();
    const call = (msg: object) => handle(db, msg, now);
    const { joined: host } = await call({ t: 'join', code: '', name: 'Host' });
    const guests = [];
    for (let i = 1; i < 6; i++) {
      const { joined } = await call({ t: 'join', code: host!.code, name: 'Guest ' + i });
      guests.push(joined);
      if (command.t !== 'ready' || i !== 1) await call({ ...joined, t: 'ready', value: true });
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    ctx.onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    let attempts = 0,
      polls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, { body, signal } = {}) => {
      const msg = JSON.parse(String(body));
      if (msg.t === 'sync') polls++;
      if (msg.t === command.t && ++attempts <= 2) {
        if (applied) await call(msg);
        // Only the command path stalls. Ordinary room polls can still succeed.
        return new Promise((_, reject) =>
          signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }),
        );
      }
      const result = await call(msg);
      if (delay && msg.t === 'sync' && polls === 1) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      return Response.json(result);
    });
    const messages: Incoming[] = [];
    const actor = command.t === 'ready' ? guests[0] : host;
    const client = cloudRoom(
      { ...actor!, name: 'Rejoining', t: 'join' },
      (msg) => messages.push(msg),
      assert.fail,
    );
    ctx.onTestFinished(() => client.close());
    await settle();
    const car = { x: -180, z: 45, yaw: 0 };
    const pose = { ...car, car, model: 0, paint: 0, inside: null, foot: false, speed: 0 };
    client.send({ t: 'move', follower: false, p: sampleState({ ...pose, stamp: now }) });
    client.send(command.t === 'team' ? { ...command, p: sampleState(pose) } : command);
    await settle();
    for (let step = 1; step <= 120; step++) {
      now += 100;
      // Starting a session consumes every Ready flag before the next poll.
      if (launch && step === 1) {
        const result = await call({ ...host, ...launch });
        assert.ok(result.room?.race || result.room?.team);
      }
      vi.advanceTimersByTime(100);
      await settle();
      if (expectMessage(messages.at(-1), 'room').race) {
        const lane = {
          ...car,
          x: expectMessage(messages.at(-1), 'room').race!.rows.find((row) => row.id === actor!.id)!.x!,
        };
        client.send({
          t: 'move',
          follower: false,
          p: sampleState({ ...pose, ...lane, car: lane, stamp: now }),
        });
      }
      if (launch && step === 40) {
        // Before the 4.2 s countdown ends the guest must send fresh gameplay
        // positions, rather than waiting through three Ready timeouts.
        const { room } = await call({ ...host, t: 'sync' });
        const self = room!.players.find((p) => p.id === actor!.id);
        assert.equal(self!.ready, false);
        assert.ok((self!.state?.stamp ?? 0) > 3400, 'position stream suspended after launch');
      }
      if (launch?.t === 'team')
        client.send({ t: 'move', follower: false, p: sampleState({ ...pose, stamp: now }) });
      if (step % 30) continue;
      for (const other of [host, ...guests]) {
        if (other !== actor) await call({ ...other, t: 'sync', presence: true });
      }
      const { room } = await call({ ...guests[1], t: 'sync' });
      assert.equal(room!.players.filter((p) => p.online).length, 6);
      assert.equal(room!.host, host!.id);
      assert.equal(expectMessage(messages.at(-1), 'room').host, host!.id);
      if (!applied && step <= 90) assert.ok(polls <= 5, 'bound the fallback polls');
    }
    const final = expectMessage(messages.at(-1), 'room');
    if (command.t === 'ready' && !launch) assert.ok(final.players.find((p) => p.id === actor!.id)!.ready);
    else if ((launch ?? command).t === 'start') {
      assert.equal(final.race!.rows.length, 6);
      assert.equal(final.race!.rows.find((r) => r.id === actor!.id)!.dnf, false);
    } else assert.equal(final.team!.rev, 1);
    assert.equal(attempts, applied ? 1 : 3);
    assert.ok(!messages.some((msg) => msg.t === 'error'));
  });
}

test('a blocked page starts the recovery timer at resume, not the original deadline', (ctx) => {
  const resume = stalledClock(ctx);
  const events: string[] = [];
  const later = setTimeout(() => events.push('cancelled'), 30);
  setTimeout(() => {
    clearTimeout(later);
    events.push('resume');
    setTimeout(() => events.push('retry'), 400);
  }, 20);
  resume(8800);
  resume(399);
  assert.deepEqual(events, ['resume']);
  resume(1);
  assert.deepEqual(events, ['resume', 'retry']);
});

test('workerless resume immediately refreshes a full pipeline once without a stale driving sample', async (ctx) => {
  const { tick, transport, sent, losses, reply } = await room(ctx);
  const move = { t: 'move', follower: false, p: sampleState({ stamp: 1 }), city: 'old' } as const;
  transport.send(move);
  assert.ok(sent.slice(1).every((r) => r.packet.mainThread === true));
  await tick(9000);
  transport.send(move);
  transport.send(move);
  assert.equal(sent.length, 5, 'one roster probe may pass the stalled movement queue');
  const probe = sent[4]!;
  assert.equal(probe.packet.t, 'sync');
  for (const key of ['city', 'p', 'presence']) assert.ok(!(key in probe.packet));
  await reply(probe);
  await tick(401);
  assert.equal(losses(), 0);
  assert.ok(sent.slice(1, 4).every((req) => req.signal.aborted));
  assert.ok(!probe.signal.aborted);
});

for (const failure of ['constructor', 'async', 'post', 'none']) {
  test('background presence capability follows Worker lifecycle: ' + failure, async (ctx) => {
    let stopped = 0;
    let fail!: () => void;
    class Heartbeat {
      onerror?: (event: { preventDefault(): void }) => void;
      constructor() {
        if (failure === 'constructor') throw new Error('Worker blocked');
        fail = () => this.onerror?.({ preventDefault() {} });
      }
      postMessage(msg: unknown) {
        if (msg === null && failure === 'post') throw new Error('Worker stopped');
      }
      terminate() {
        stopped++;
      }
    }
    vi.stubGlobal('Worker', Heartbeat);
    vi.stubGlobal('location', { origin: 'https://game.test' });
    vi.stubGlobal('BAY_PRESENCE_WORKER', '/* local worker stub */');
    const { sent, tick, reply, transport } = await room(ctx);
    const hasHint = () => sent.at(-1)!.packet.mainThread;
    assert.equal(hasHint(), failure === 'constructor' ? true : undefined);
    if (failure === 'async') fail();
    await tick(100);
    transport.send({ t: 'move', p: sampleState(), follower: true });
    await reply(sent[1]!);
    await tick(250);
    assert.ok(sent.length > 4);
    assert.equal(hasHint(), failure === 'none' ? undefined : true);
    transport.close();
    assert.equal(stopped, failure === 'constructor' ? 0 : 1);
  });
}

test('a timer-first wake never resends a stale city or blocks later movement behind a lost probe', async (ctx) => {
  const { tick, transport, sent, reply, losses } = await room(ctx);
  for (const r of sent.slice(1)) await reply(r);
  transport.send({ t: 'move', p: sampleState({ stamp: 12 }), follower: false, city: 'before' });
  await tick(9000);
  const probe = sent.at(-1)!;
  assert.equal(sent.length, 5);
  assert.equal(probe.packet.t, 'sync');
  assert.ok(!('p' in probe.packet || 'city' in probe.packet));
  transport.send({ t: 'move', p: sampleState({ stamp: 28 }), follower: true });
  await tick(300);
  assert.equal(sent.length, 6);
  assert.equal(sent[5]!.packet.p?.stamp, 28);
  assert.ok(!('city' in sent[5]!.packet));
  await reply(sent[5]!);
  probe.resolve({ ok: false });
  await tick(200);
  assert.equal(losses(), 0);
});

test('consecutive stalls recover on the first overdue timer even when the last move is recent', async (ctx) => {
  const { tick, transport, sent, reply, losses } = await room(ctx);
  // The three requests are still waiting for a reply. The first brief
  // wake advances the simulation but cannot put a sample on the wire.
  await tick(2053);
  transport.send({ t: 'move', follower: false, p: sampleState({ stamp: 8 }), city: 'buffered' });
  await tick(6500);
  assert.equal(sent.length, 5, 'the first deadline can wake a saturated pipeline before another frame');
  const probe = sent[4]!;
  assert.equal(probe.packet.t, 'sync');
  assert.ok(!('p' in probe.packet || 'city' in probe.packet || 'presence' in probe.packet));
  transport.send({ t: 'move', follower: true, p: sampleState({ stamp: 9 }) });
  assert.equal(sent.length, 5, 'timers and movement share one recovery probe');
  await reply(probe);
  await tick(401);
  assert.equal(losses(), 0);
  assert.ok(sent.slice(1, 4).every((r) => r.signal.aborted));
  await tick(300);
  assert.equal(sent.at(-1)!.packet.p?.stamp, 9);
});

test('a second blockage across the drain deadline wakes the room without resetting the drain', async (ctx) => {
  const { tick, sent, losses, reply } = await room(ctx);
  const stale = sent.slice(1);
  await tick(5600);
  assert.ok(stale.every((poll) => !poll.signal.aborted));
  await tick(5453);
  assert.ok(stale.every((poll) => poll.signal.aborted));
  assert.equal(sent.length, 5, 'send one fresh poll before another animation callback or retry');
  const restored = sent[4]!;
  assert.equal(restored.packet.t, 'sync');
  assert.ok(!restored.signal.aborted);
  await reply(restored);
  assert.equal(losses(), 0);
});

test('replies delayed by an overdue UI timer do not turn a stall into network jitter', async (ctx) => {
  const { tick, sent, transport, reply, received } = await room(ctx);
  const { tripMs, jitter } = transport.stats;
  const before = received.length;
  await tick(11053);
  await reply(sent[3]!);
  assert.equal(received.length, before + 1, 'still apply the authoritative roster');
  assert.equal(transport.stats.jitter, jitter);
  assert.equal(transport.stats.tripMs, tripMs);
  await tick(600);
  await reply(sent[4]!);
  assert.ok(transport.stats.tripMs > tripMs, 'measure the fresh round trip');
});
