// Six independent lobby clients and the packaged Worker. No external network.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { parseArgs } from 'node:util';
import { makeNetwork } from '../../apps/game/network/network.ts';
import { cityLink } from '../../apps/game/network/cityLink.ts';
import { episodes, evidence } from '../../modules/simulation/plot.ts';
import { Scene } from 'three';
import { fresh, vehicle } from '../../modules/simulation/sim.ts';
import type { Game } from '../../apps/game/state.ts';
import type { Team } from '../../modules/room/team.ts';
import { gameFixture } from '../fixtures/game.ts';
import { agreedStory } from '../fixtures/story-progress.ts';
import type { Reply } from '../../apps/worker/worker.ts';
const {
  default: worker,
}: { default: { fetch(request: Request, env: { DB: ReturnType<typeof database> }): Promise<Response> } } =
  await import(new URL('../../dist/server/index.js', import.meta.url).href);
interface Control {
  disabled: boolean;
  onclick(): void;
  oninput(event: { target: { value: string } }): void;
}
interface Client {
  i: number;
  g: Game;
  seed: number;
  requests: number;
  lost: number;
  dropNext: number;
  lostUp: number;
  blocked: number;
  resumes: number;
  frames: number;
  peak: number;
  pending: number;
  nextSync: number;
  maxQueue: number;
  rtt: Map<number, number>;
  id?: string;
  source?: string | null;
  skippedEntryFor?: string;
  client: ReturnType<typeof makeNetwork>;
  get: (id: string) => Control;
}
import { database } from '../fixtures/room-db.ts';

const { values } = parseArgs({
  options: {
    realtime: { type: 'boolean', default: false },
    seconds: { type: 'string', default: '540' },
    seed: { type: 'string', default: '903' },
    profile: { type: 'string', default: 'default' },
  },
});
const real = values.realtime,
  seconds = Number(values.seconds),
  seed = Number(values.seed);
assert.ok(
  Number.isInteger(seconds) && seconds >= 75 && seconds <= 86400,
  'duration must be 75 to 86400 seconds',
);
assert.ok(Number.isSafeInteger(seed));
assert.ok(['default', 'interconnect', 'serialized'].includes(values.profile), 'unknown network profile');
const interconnect = values.profile === 'interconnect';
const serialized = values.profile === 'serialized';
const serviceMs = 1250;
const epoch = Date.now();
if (!real) {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: epoch });
  // A mock spy retains every call and stack for the entire run. Override
  // this clock directly in the test process to keep long runs bounded.
  Object.defineProperty(performance, 'now', { configurable: true, value: () => Date.now() - epoch });
}
const clock = () => Date.now() - epoch;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function step() {
  if (real) await sleep(50);
  else {
    mock.timers.tick(25);
    await new Promise((resolve) => setImmediate(resolve));
  }
  if (fatal) throw fatal;
  for (const c of clients) c.g.time = clock() / 1000;
  if (blackout && clock() >= healAt) blackout = null;
}
const log = (message: unknown) => console.log(Math.round(clock() / 1000) + 's', message);
// Round-trip ms, jitter range per direction, percent of syncs lost in either direction.
// Synthetic paths, from metro fibre through mobile interconnect to distant roaming.
const profiles = [
  [42, 8, 0],
  [92, 23, 1],
  [165, 45, 2],
  [275, 105, 4],
  [460, 170, 7],
  [790, 330, 10],
] as const;
// Synthetic cross-network routes, not measurements of carriers or regions.
// Each seat alternates between two [uplink, downlink, jitter per leg] paths
// in ms. Loss here is a burst of application requests or replies, not TCP loss.
const routes = [
  [
    [16, 34, 8],
    [76, 28, 12],
  ],
  [
    [62, 31, 13],
    [33, 145, 15],
  ],
  [
    [55, 126, 24],
    [205, 60, 30],
  ],
  [
    [185, 70, 36],
    [76, 296, 42],
  ],
  [
    [98, 285, 50],
    [389, 134, 68],
  ],
  [
    [514, 170, 92],
    [171, 603, 116],
  ],
] as const;
const burst = 2;
let route = 0,
  slowestSwitch = 0;
const names = ['岚', 'Riley', '晓', 'Sam', '川', 'Alex'];
const env = { DB: database() };
const tickets = new Map<string, Client>();
const clients: Client[] = [];
let heldPolls: { seat: Client; untilStart: Promise<void> } | undefined;
let skippedStarts = 0;
let closing = false,
  started = false,
  blackout: Client | null = null,
  healAt = 0,
  fatal: unknown,
  loseAck = false,
  droppedClaims = 0,
  retiredClaims = 0,
  missingAcks = 0;
const context = new Proxy(
  { measureText: () => ({ width: 45 }) },
  { get: (o, k) => Reflect.get(o, k) ?? (() => {}) },
);
function element() {
  const children = new Map();
  return {
    isConnected: true,
    append() {},
    replaceChildren() {},
    getContext: () => context,
    querySelectorAll: () => [],
    querySelector(k: string) {
      if (!children.has(k)) children.set(k, element());
      return children.get(k);
    },
  };
}
Object.assign(globalThis, {
  window: new EventTarget(),
  document: { querySelector: () => ({}), createElement: element, getElementById: element },
  location: { hash: '', protocol: 'https:' },
});
function mount(i: number) {
  const actors = (length: number) =>
    Array.from({ length }, (_, n) => ({
      x: 50 - n * 5,
      z: (n % 23) * 25 - 200,
      yaw: 0,
      v: 5,
      speed: 5,
      body: { visible: true },
    }));
  const car = { ...vehicle(), x: -i, z: 45, yaw: 0, speed: 6 };
  const g = gameFixture({
    car,
    p: car,
    foot: false,
    paused: false,
    time: 0,
    save: { ...fresh(), selected: 0, colors: [0], weather: 1 },
    life: { traffic: actors(270), crowd: actors(320), police: actors(2) } as unknown as Game['life'],
  });
  g.city = cityLink(g);
  const c = {
    i,
    g,
    seed: seed + i,
    requests: 0,
    lost: 0,
    dropNext: 0,
    lostUp: 0,
    blocked: 0,
    resumes: 0,
    frames: 0,
    peak: 0,
    pending: 0,
    nextSync: 0,
    maxQueue: 0,
    rtt: new Map<number, number>(),
  } as Client;
  const role = g.city.role;
  g.city.role = (source, isLeader) => {
    c.source = source;
    role(source, isLeader);
  };
  c.client = makeNetwork({
    scene: new Scene(),
    recover() {},
    g,
    toast() {},
    teamChange(team) {
      if (g.team && !closing && (!team || (team.id === g.team.id && team.rev < g.team.rev)))
        fatal = new Error('story disappeared or regressed, seat ' + i);
      if (g.team?.chapter === 3 && team?.chapter === 4 && team.id === g.team.id && team.start !== null)
        c.skippedEntryFor = team.id;
      g.team = team;
    },
  });
  c.client.panel({
    replaceChildren(node: { querySelector: (selector: string) => Control }) {
      c.get = (id) => node.querySelector('#' + id);
    },
  } as unknown as HTMLElement);
  const input = (id: string, value: string) => c.get(id).oninput({ target: { value } });
  input('netName', names[i]!);
  if (i) input('netCode', clients[0]!.client.code);
  clients.push(c);
  c.get(i ? 'netJoin' : 'netCreate').onclick();
}
function random(c: Client) {
  c.seed = (Math.imul(c.seed, 1664525) + 1013904223) >>> 0;
  return c.seed / 4294967296;
}
function link(c: Client, msg: { t: string }) {
  const sync = started && !closing && msg.t === 'sync';
  if (serialized) {
    // Each uplink serves one movement request at a time. Aborting a fetch
    // cannot reclaim bandwidth already assigned to it. Commands bypass it.
    const now = clock();
    const wait = sync ? Math.max(0, c.nextSync - now) : 0;
    if (sync) {
      c.nextSync = now + wait + serviceMs;
      c.maxQueue = Math.max(c.maxQueue, wait);
    }
    return { up: wait + 100, down: 100 + 45 * Math.floor(4 * random(c)), lost: false, upstream: false };
  }
  const leg = (base: number, jitter: number) => Math.round(base + (2 * random(c) - 1) * jitter);
  if (interconnect) {
    const [tx, rx, jitter] = routes[c.i]![route]!;
    const lost = sync && c.dropNext > 0;
    if (lost) c.dropNext--;
    return { up: leg(tx, jitter), down: leg(rx, jitter), lost, upstream: lost && tx > rx };
  }
  const [rtt, jitter, loss] = profiles[c.i]!;
  const up = leg(rtt / 2, jitter),
    down = leg(rtt / 2, jitter);
  const lost = sync && random(c) * 100 < loss;
  return { up, down, lost, upstream: lost && random(c) < 0.5 };
}
// A transport deliberately catches fetch errors. Preserve genuine harness failures
// outside that catch, separate from injected failures and client cancellation.
const outage = new Error('simulated network loss');
globalThis.fetch = async (url, options = {}) => {
  try {
    return await intercept(url, options);
  } catch (e) {
    if (e !== outage && !options.signal?.aborted) fatal = e;
    throw e;
  }
};
async function intercept(url: Parameters<typeof fetch>[0], options: RequestInit) {
  const begin = clock();
  assert.equal(url, '/api/room');
  const msg = JSON.parse(String(options.body));
  const c = msg.t === 'join' ? clients[names.indexOf(msg.name)] : tickets.get(msg.token);
  assert(c);
  const { up, down, lost, upstream } = link(c, msg);
  const offline = () => blackout === c;
  const fail = () => {
    if (offline()) c.blocked++;
    else {
      c.lost++;
      if (upstream) c.lostUp++;
    }
    throw outage;
  };
  c.requests++;
  c.peak = Math.max(c.peak, ++c.pending);
  try {
    await sleep(up);
    if (heldPolls?.seat === c && msg.t === 'sync') await heldPolls.untilStart;
    if (options.signal?.aborted) throw options.signal.reason;
    if (offline() || upstream) return fail();
    // Delay a checkpoint until the last permitted attempt. Ordinary room
    // polls must still deliver the result when its response never arrives.
    const checkpoint = loseAck && msg.t === 'team' && msg.op === 'gate';
    if (interconnect && checkpoint && droppedClaims < (cycles + 1) * 2) {
      droppedClaims++;
      throw outage;
    }
    const reply = await worker.fetch(new Request('https://local.invalid/api/room', options), env);
    const answer: Reply = await reply.json();
    assert.ok(reply.ok, 'unexpected server status ' + reply.status);
    if (answer.joined) {
      tickets.set(answer.joined.token, c);
      if (c.id) assert.ok(c.id === answer.joined.id, 'identity changed');
      c.id = answer.joined.id;
    }
    const dropAck = checkpoint && answer.room?.team?.rev === msg.rev + 1;
    if (dropAck) {
      loseAck = false;
      missingAcks++;
      if (interconnect) {
        const signal = options.signal;
        assert(signal);
        if (!signal.aborted)
          await new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), { once: true }),
          );
        if (clock() - begin < 5300) retiredClaims++;
        throw signal.reason;
      }
    }
    await sleep(down);
    if (options.signal?.aborted) throw options.signal.reason;
    if (offline() || lost) return fail();
    if (answer.joined && msg.token) c.resumes++;
    if (dropAck) throw outage;
    if (answer.room) {
      c.frames++;
      const ms = clock() - begin;
      c.rtt.set(ms, (c.rtt.get(ms) ?? 0) + 1);
    }
    return Response.json(answer, { status: reply.status });
  } finally {
    c.pending--;
  }
}
const full = () =>
  clients.length === 6 &&
  clients.every(
    (c) =>
      c.id &&
      c.client.playerId === c.id &&
      c.client.members.length === 6 &&
      clients.every((p) => c.client.members.includes(p.id!)),
  );
const ledBy = (host: Client, players = clients) =>
  players.every((c) => c.source === host.id && c.client.host === (c === host));
function p95(c: Client) {
  let remaining = Math.ceil(c.frames * 0.95);
  for (const ms of [...c.rtt.keys()].sort((a, b) => a - b)) if ((remaining -= c.rtt.get(ms)!) <= 0) return ms;
}
async function until(fn: () => unknown, ms: number, label: string) {
  const end = clock() + ms;
  while (!fn()) {
    assert.ok(clock() < end, 'timeout: ' + label);
    await step();
  }
}

// Change paths while a story is live. Packets already in flight keep their
// old delays. Drop consecutive syncs on the slower leg of each new path.
async function switchRoutes() {
  route = 1 - route;
  const began = clock();
  for (const c of clients) c.dropNext = burst;
  const stable = () => assert.ok(full() && ledBy(host), 'lost a seat or host during path change');
  await until(
    () => {
      stable();
      return clients.every((c) => c.lost === (cycles + 1) * burst);
    },
    5000,
    'consecutive sync losses',
  );
  // A late pre-switch reply must not count as recovery. Require all five
  // followers to apply city data generated after the last loss, not just
  // keep displaying the old roster. The host also needs a fresh reply.
  const version = host.g.city.version,
    frames = host.frames;
  await until(
    () => {
      stable();
      return (
        host.frames > frames &&
        clients.every((c) => c === host || (c.g.city.following && c.g.city.version > version))
      );
    },
    5000,
    'fresh six-seat city after path change',
  );
  const switchMs = clock() - began;
  slowestSwitch = Math.max(slowestSwitch, switchMs);
  log({ route, switchMs, followers: clients.filter((c) => c.g.city.following).length });
}

// Each cycle is a fresh story. Advance once while the original host is
// partitioned, then require that player's first new roster to catch up.
let cycles = 0,
  host: Client,
  slowestRecovery = 0,
  slowestElection = 0;
async function story() {
  const old = host;
  const others = clients.filter((c) => c !== old);
  const successor = clients.find((c) => c.id === old.client.members[1]);
  assert(successor);
  const previous = old.g.team?.id;
  const ending = (cycles + 1) % 2;
  const agreed = () =>
    clients.every((c) => c.g.team?.id === old.g.team?.id && c.g.team?.rev === old.g.team?.rev);
  for (const c of others) c.get('netStart').onclick();
  await until(() => !old.get('netTeam').disabled, 10000, 'ready');
  old.get('netTeam').onclick();
  await until(() => old.g.team?.rev === 1 && old.g.team.id !== previous && agreed(), 8000, 'co-op start');
  if (interconnect) await switchRoutes();
  assert(old.g.team);
  const run = old.g.team.id;
  let rev = 1;
  // Let the driver start while one follower's polls are still on the
  // uplink. That follower must go straight from the scene to driving.
  async function quickStart(driver: Client, delayed: Client) {
    const barrier = Promise.withResolvers<void>();
    heldPolls = { seat: delayed, untilStart: barrier.promise };
    const deadline = clock() + 9000;
    let entry: Team;
    try {
      driver.client.sendTeam({ run, rev, op: 'scene' });
      await until(() => driver.g.team?.rev === rev + 1, deadline - clock(), 'enter chapter five');
      entry = driver.g.team!;
      assert.ok(entry.id === run && entry.chapter === 4 && entry.start === null);
      driver.g.foot = false;
      driver.g.inside = null;
      Object.assign(driver.g.p, episodes[entry.chapter]!.start);
      driver.client.sendTeam({ run, rev: entry.rev, op: 'roll' });
      await until(() => driver.g.team?.rev === rev + 2, deadline - clock(), 'start driving');
    } finally {
      heldPolls = undefined;
      barrier.resolve();
    }
    await until(
      () =>
        agreedStory(
          entry,
          clients.map((p) => p.g.team),
        ),
      deadline - clock(),
      'six players driving in chapter five',
    );
    assert.ok(delayed.skippedEntryFor === run, 'the delayed seat must skip chapter entry');
    assert.ok(full() && ledBy(host), 'seat or host changed at chapter five');
    skippedStarts++;
    rev = driver.g.team!.rev;
  }
  async function claim(players: Client[]) {
    const c = players[rev % players.length]!;
    const team = c.g.team!,
      e = episodes[team.chapter]!;
    assert.equal(team.id, run);
    assert.equal(team.rev, rev);
    c.g.foot = !e.path;
    c.g.inside = e.venue ?? null;
    const roll = e.path && team.start === null;
    Object.assign(c.g.p, e.path ? (roll ? e.start : e.path[team.gate]) : e.point ? evidence : { x: 0, z: 0 });
    if (interconnect && team.chapter === 3) return quickStart(c, players[(rev + 1) % players.length]!);
    const action = !e.path
      ? { op: 'scene', choice: ending }
      : roll
        ? { op: 'roll' }
        : { op: 'gate', index: team.gate };
    c.client.sendTeam({ run, rev, ...action });
    rev++;
    await until(
      () => players.every((p) => p.g.team?.id === run && p.g.team.rev === rev),
      9000,
      'revision ' + rev,
    );
    for (const p of players) assert.deepEqual(p.g.team, c.g.team);
  }
  for (let n = 0; n < 3; n++) await claim(clients);
  loseAck = true;
  await claim(clients);
  // A concurrent poll may already expose the committed gate while its
  // original response is still travelling down the impaired link.
  await until(() => !loseAck, 3000, 'lost gate acknowledgement');
  if (interconnect) {
    await until(() => retiredClaims === cycles + 1, 5500, 'superseded checkpoint before timeout');
    assert.ok(full() && ledBy(host), 'checkpoint loss changed membership or host');
  }
  const began = clock();
  const resumes = old.resumes;
  blackout = old;
  // This simulation has no background Worker. Keep the link down through
  // the 13 s deadline and allow for a final in-flight request and replies.
  healAt = began + 14500;
  await until(
    () => ledBy(successor, others) && others.every((c) => c.client.members.length === 5),
    14500,
    'successor',
  );
  const election = clock() - began;
  assert.ok(blackout, 'online players must elect before the old host returns');
  slowestElection = Math.max(slowestElection, election);
  await claim(others);
  await until(
    () => !blackout && old.resumes > resumes && full() && ledBy(successor) && agreed(),
    14000,
    'recover and catch up',
  );
  const recovery = clock() - healAt;
  slowestRecovery = Math.max(slowestRecovery, recovery);
  host = successor;
  await until(() => clients.every((c) => c === host || c.g.city.following), 10000, 'new host city');
  while (rev < 16) await claim(clients);
  assert.ok(
    clients.every((c) => c.g.team?.chapter === 6 && c.g.team.ending === ending),
    'unexpected ending',
  );
  assert.ok(ledBy(host) && full(), 'host changed again or seat lost');
  cycles++;
  log({ cycles, host: host.i, election, recovery, ending });
}
try {
  mount(0);
  await until(() => clients[0]!.client.code, 4000, 'create');
  for (let i = 1; i < 6; i++) mount(i);
  await until(full, 9000, 'six seats');
  host = clients[0]!;
  assert.ok(ledBy(host));
  const order = host.client.members;
  const start = clock(),
    end = start + seconds * 1000;
  log({ real, seconds, seed });
  if (interconnect) log({ profile: values.profile, synthetic: true, burst });
  if (serialized) log({ profile: values.profile, synthetic: true, serviceMs });
  started = true;
  do {
    const next = clock() + 90000;
    await story();
    // Keep the room and traffic running between story cycles.
    const deadline = next + 75000 <= end ? next : end;
    while (clock() < deadline) {
      await step();
      assert.ok(full() && ledBy(host), 'unexpected offline seat or host change between cycles');
    }
  } while (clock() < end);
  assert.equal(missingAcks, cycles);
  assert.ok(full() && ledBy(host));
  const summary = clients.map((c) => ({
    seat: c.i,
    sent: c.requests,
    lost: c.lost,
    ...(interconnect && { lostUp: c.lostUp, lostDown: c.lost - c.lostUp }),
    ...(serialized && { maxQueue: c.maxQueue }),
    blocked: c.blocked,
    frames: c.frames,
    p95: p95(c),
    peak: c.peak,
    resumes: c.resumes,
    chapter: c.g.team?.chapter,
    online: c.client.members.length,
  }));
  const reconnects = summary.reduce((total, c) => total + c.resumes, 0);
  log({
    elapsed: clock() - start,
    cycles,
    missingAcks,
    slowestElection,
    slowestRecovery,
    ...(interconnect && { slowestSwitch, droppedClaims, retiredClaims, skippedStarts }),
    reconnects,
    summary,
  });
  assert.equal(reconnects, cycles, 'unexpected reconnect outside planned host outages');
  if (serialized) {
    for (const c of clients) {
      assert.ok(c.maxQueue > 0, 'movement requests never queued');
      assert.ok(c.maxQueue + 335 < 5300, 'queued movement risks exceeding its deadline');
    }
  }
  if (interconnect) {
    assert.equal(droppedClaims, cycles * 2);
    assert.equal(retiredClaims, cycles);
    assert.equal(skippedStarts, cycles);
    // Admission order depends on uplink delay, not the local seat number.
    const laps = Math.floor(cycles / order.length),
      extra = order.slice(0, cycles % order.length);
    for (const c of clients) {
      assert.equal(c.lost, cycles * burst, 'missing burst');
      assert.equal(c.resumes, laps + Number(extra.includes(c.id!)), 'wrong host rotation');
    }
    assert.equal(
      clients.reduce((sum, c) => sum + c.lostUp, 0),
      cycles * 3 * burst,
      'wrong loss direction',
    );
  }
} finally {
  closing = true;
  blackout = null;
  for (const c of clients) c.client.leave();
  await until(() => clients.every((c) => !c.pending), 6000, 'drain');
  const [count] = env.DB.prepare('SELECT COUNT(*) AS n FROM bay_players').bind().all().results;
  assert(count && 'n' in count);
  const seats = count.n;
  log({ remainingSeats: seats });
  assert.equal(seats, 0);
  if (!real) {
    Reflect.deleteProperty(performance, 'now');
    mock.timers.reset();
  }
}
