import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Room } from '../../apps/game/network/packets.ts';
import { decideTeam, type Team } from '../../modules/room/team.ts';
import { assertChaseLaunch } from '../fixtures/story-progress.ts';
import { observeDrive } from '../fixtures/observe-drive.ts';
import { test } from './fixtures.ts';

declare global {
  interface Window {
    launchFrames: {
      hold(): Promise<void>;
      resume(): number;
    };
  }
}

// Withhold actual animation callbacks, leaving timers, input, fetch and the
// simulation clock untouched. Resolve only once a frame really is waiting.
function deferFrames() {
  Object.defineProperty(globalThis, 'Worker', { value: undefined });
  const frame = window.requestAnimationFrame.bind(window);
  const pending: FrameRequestCallback[] = [];
  let held: (() => void) | undefined;
  window.requestAnimationFrame = (draw) =>
    frame((now) => {
      if (!held) return draw(now);
      pending.push(draw);
      held();
    });
  window.launchFrames = {
    hold: () =>
      new Promise<void>((resolve) => {
        held = resolve;
      }),
    resume() {
      held = undefined;
      for (const draw of pending.splice(0)) frame(draw);
      return Math.round(performance.timeOrigin + performance.now());
    },
  };
}

// One real browser and a six-seat fixture. Use the shared referee to accept
// the browser's objective rather than inventing a successful start reply.
for (const parkedFirst of [false, true]) {
  const title = parkedFirst
    ? 'a parked chapter five frame cannot consume the first moving draw'
    : 'chapter five accepts real throttle without waiting for the next software frame';
  test(title, async ({ newPlayer }) => {
    const page = await newPlayer({
      locale: 'en-US',
      viewport: { width: 880, height: 540 },
      deviceScaleFactor: 0.4,
    });
    await checkLaunch(page, parkedFirst);
  });
}

async function checkLaunch(page: Page, parkedFirst: boolean) {
  const origin = 'https://story.invalid';
  const html = readFileSync(new URL('../../SunsetBay.html', import.meta.url), 'utf8').replace(
    '<head>',
    '<head><meta name="bay-live" content="1">',
  );
  const fourth: Team = {
    id: 'story',
    rev: 8,
    chapter: 3,
    gate: 0,
    start: null,
    changed: Date.now(),
    driver: 'Finn',
    fail: 0,
    ending: null,
  };
  const code = 'ABCDEF';
  const room: Room = {
    t: 'room',
    code,
    time: Date.now(),
    host: 'Ava',
    city: null,
    race: null,
    team: fourth,
    players: ['Ava', 'Finn', 'Leo', 'Mia', 'Jay', 'Jin'].map((name) => ({
      name,
      id: name,
      online: true,
      ready: false,
      state: null,
    })),
  };
  let joins = 0;
  const decisions: { op: unknown; team: Team }[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  await page.addInitScript(deferFrames);
  await page.context().route('**/*', async (route) => {
    const request = route.request();
    if (request.url() === origin + '/' && request.method() === 'GET')
      return route.fulfill({ contentType: 'text/html', body: html });
    if (request.url() !== origin + '/api/room' || request.method() !== 'POST') {
      errors.push('unexpected destination');
      return route.abort();
    }
    const msg = request.postDataJSON();
    if (msg.t === 'leave') return route.fulfill({ json: { left: true } });
    if (msg.t === 'join') joins++;
    if (msg.t === 'sync' && (!msg.mainThread || msg.presence)) errors.push('unexpected presence mode');
    room.time = Date.now();
    if (msg.t === 'team') {
      const decision = decideTeam(room, { id: 'Ava', name: 'Ava', state: msg.p }, msg, room.time);
      if (!decision.team || decision.stale) errors.push('rejected claim');
      else {
        room.team = decision.team;
        decisions.push({ op: msg.op, team: decision.team });
      }
    }
    const joined = msg.t === 'join' ? { t: 'joined', id: 'Ava', code, token: 'fixture' } : undefined;
    return route.fulfill({ json: { room, joined } });
  });

  await page.goto(origin + '/#online', { waitUntil: 'domcontentloaded' });
  await page.locator('#netName').fill('Ava', { timeout: 120_000 });
  page.setDefaultTimeout(20_000);
  await page.locator('#netCode').fill(code);
  await page.locator('#netJoin').click();
  await page.locator('#name').filter({ hasText: 'A Name on the List' }).waitFor();
  await page.keyboard.press('l');
  await page.locator('.crewPanel p').filter({ hasText: 'A Name on the List' }).waitFor();
  assert.ok(
    await page.evaluate(() => {
      const gl = document.querySelector<HTMLCanvasElement>('#world')!.getContext('webgl2')!;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return (
        typeof Worker === 'undefined' &&
        !!ext &&
        /swiftshader/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      );
    }),
    'Expected SwiftShader with no Worker',
  );

  // Count distinct live position samples rather than timing the GPU or
  // counting duplicate polls of a cached position. A command wins immediately.
  function nextCommandOrSamples(count: number) {
    const stamps = new Set<number>();
    return page.waitForRequest((req) => {
      if (req.url() !== origin + '/api/room' || req.method() !== 'POST') return false;
      const msg = req.postDataJSON();
      if (msg.t === 'team') return true;
      if (msg.t === 'sync' && msg.p?.chapter === 4 && Number.isFinite(msg.p.stamp)) stamps.add(msg.p.stamp);
      return stamps.size >= count;
    });
  }

  // Collect twenty consecutive intervals, excluding the first draw's
  // launch latency. Include the slowest interval in the report.
  const count = 21;
  const entered: Team = { ...fourth, rev: 9, chapter: 4, changed: Date.now() };
  let resumed: number;
  let parkedCount = 0;
  await page.evaluate(() => window.launchFrames.hold());
  await page.evaluate(observeDrive);
  try {
    room.team = entered;
    const parked = (await nextCommandOrSamples(2)).postDataJSON();
    assert.equal(parked.t, 'sync');
    assert.equal(parked.p.speed, 0);
    assert.equal(parked.p.foot, false);
    assert.equal(Number(await page.locator('#speed').textContent()), 0);
    assert.equal(decisions.length, 0, 'A chapter change must not start the drive');
    assert.equal(await page.evaluate(() => window.driveTrace.draws.length), 0);
    if (parkedFirst) {
      // Let the real renderer spend its stationary grace period. Then
      // withhold callbacks again, leaving the last parked fence intact.
      await page.evaluate(() => window.launchFrames.resume());
      await page.waitForFunction(() => window.driveTrace.draws.length > 0, undefined, { polling: 25 });
      await page.evaluate(() => window.launchFrames.hold());
      const views = await page.evaluate(() => window.driveTrace.draws);
      assert.ok(views.length && views.every((d) => d.speed === 0));
      assert.equal(views.at(-1)!.done, null);
      parkedCount = views.length;
    }
    const response = nextCommandOrSamples(8);
    await page.keyboard.down('w');
    const packet = (await response).postDataJSON();
    assert.equal(packet.t, 'team', 'Eight fresh positions passed without a start while frames were delayed');
    assert.equal(packet.op, 'roll');
    assert.equal(packet.run, fourth.id);
    assert.equal(packet.rev, 9);
    assert.ok(packet.p.speed > 1 && packet.p.z > parked.p.z, 'Expected actual driving before the claim');
    // Read once while animation callbacks are still held. Waiting for the
    // next frame would mask the lag between the first roll and the dial.
    const indicated = await page.evaluate(() => {
      const speed = document.getElementById('speed')!;
      return speed.checkVisibility() ? Number(speed.textContent) : 0;
    });
    assert.ok(indicated > 0, 'The driver should see speed when the room receives the first roll');
    await page.waitForFunction((n) => window.driveTrace.draws.length > n, parkedCount, {
      polling: 25,
      timeout: 5000,
    });
    const launch = await page.evaluate(() => window.driveTrace);
    assert.equal(
      launch.draws.length,
      parkedCount + 1,
      'Only one launch draw may run while animation callbacks are held',
    );
    const moving = launch.draws[parkedCount]!;
    assert.ok(moving.start >= launch.key && moving.speed > 0, 'A held compositor should get a moving frame');
    if (parkedFirst) {
      const parkedDone = launch.draws[parkedCount - 1]!.done;
      assert.ok(parkedDone !== null && parkedDone <= moving.start);
    }
    assert.ok(
      launch.dialBeforeDraw,
      'The input task must yield with a live speedometer before submitting the moving frame',
    );
    assert.equal(
      launch.queries.filter((q) => q.call.endsWith('InfoLog')).length,
      0,
      'The first moving frame must not wait for shader diagnostics',
    );
    assert.equal(
      launch.links.length,
      0,
      'Entering the street with no peer poses must not link new programs during launch',
    );
  } finally {
    await page.keyboard.up('w');
    resumed = await page.evaluate(() => window.launchFrames.resume());
  }
  // Exclude the stationary views and the timer submission from the interval sample.
  await page.waitForFunction((n) => window.driveTrace.draws[n]?.done != null, parkedCount + count, {
    polling: 100,
    timeout: 60000,
  });
  const trace = await page.evaluate(() => window.driveTrace);
  const launch = trace.draws[parkedCount]!;
  const frames = trace.draws.slice(parkedCount + 1, parkedCount + count + 1);
  assert.ok(launch.done != null && launch.done <= frames[0]!.start);
  const draws = frames.map((d) => d.triangles);
  const started = frames.map((d) => d.start - resumed);
  const completed = frames.map((d) => d.done! - resumed);
  // Keep synchronous WebGL queries outside the measured interval.
  assert.deepEqual(
    await page.evaluate(() => {
      const gl = document.querySelector<HTMLCanvasElement>('#world')!.getContext('webgl2')!;
      return {
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
        antialias: gl.getContextAttributes()?.antialias,
        error: gl.getError(),
      };
    }),
    { width: 352, height: 216, antialias: true, error: 0 },
  );
  assert.equal(trace.fault, false, 'A world draw blocked, failed or overtook an unfinished frame');
  // The untrimmed chapter start submits about 620k triangles at this size.
  // Use a work budget, not the variable wall time of a shared runner.
  assert.equal(draws.length, count);
  for (const triangles of draws.slice(0, 3))
    assert.ok(triangles > 40000 && triangles < 120000, 'Unexpected chapter five draw: ' + triangles);
  // These spans include CPU submission and time until the next successful
  // fence poll. Do not treat them as isolated GPU times on shared runners.
  assert.equal(started.length, count);
  const workMs = completed.map((end, i) => {
    const start = started[i]!;
    assert.ok(start >= (completed[i - 1] ?? 0) && end >= start, 'Overlapping world draw');
    return end - start;
  });
  const gaps = completed.slice(1).map((end, i) => end - completed[i]!);
  assert.ok(
    gaps.every((gap) => gap > 0),
    'Every interval must end in a distinct completed world draw',
  );
  const sorted = gaps.toSorted((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]!;
  console.log('Chapter five world frames after resume', {
    triangles: draws.slice(0, 3),
    firstMs: completed[0],
    workMs,
    gapsMs: gaps,
    p50: percentile(0.5),
    p95: percentile(0.95),
    worst: sorted.at(-1),
  });
  await page.locator('#name').filter({ hasText: 'Radio Silence' }).waitFor();
  await page.keyboard.press('l');
  await page.locator('.crewPanel p').filter({ hasText: 'Radio Silence' }).waitFor();
  assert.equal(await page.locator('#netRoster .net-entry').count(), 6);
  assertChaseLaunch(entered, decisions);
  assert.equal(decisions[0]!.team.driver, 'Ava');
  assert.deepEqual(room.team, decisions.at(-1)!.team);
  console.log(
    'Chapter five referee decisions',
    decisions.map(({ op, team }) => [op, team.rev]),
  );
  assert.equal(joins, 1);
  assert.deepEqual(errors, []);
  await page.locator('#netLeave').click();
  await page.locator('#netCreate').waitFor();
}
