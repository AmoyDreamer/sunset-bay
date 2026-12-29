import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, test, type Browser, type Page } from '@playwright/test';
import type { Room } from '../../apps/game/network/packets.ts';
import type { Team } from '../../modules/room/team.ts';
import { database } from '../fixtures/room-db.ts';
import { observeDrive } from '../fixtures/observe-drive.ts';
import { pinHost, roomProgress, median, summarize, throughput } from '../fixtures/performance.ts';
import { assertChaseLaunch } from '../fixtures/story-progress.ts';

const origin = 'https://drive.invalid';
const viewports = [
  { width: 1120, height: 650 },
  { width: 975, height: 585 },
  { width: 880, height: 540 },
];
const worker = (await import(new URL('../../dist/server/index.js', import.meta.url).href)).default;

// In the progress test a previous frame can occupy the only slot longer
// than the car coasts. Maintain a slow roll only during that wait. Never
// restart a stopped car, repeat the launch or move the measurement origin.
async function keepRolling(host: Page) {
  let taps = 0;
  for (;;) {
    const speed = await host.evaluate(() => {
      const { key, dial, stopped, waiting, draws } = window.driveTrace;
      // Stay short of the first checkpoint, even with a very slow renderer.
      if (!dial || stopped || !waiting || Date.now() - key >= 12000) return 0;
      if (draws.some((d) => d.start >= key && d.speed > 0)) return 0;
      return Number(document.getElementById('speed')!.textContent);
    });
    if (!speed) return taps;
    if (speed <= 10) {
      await host.keyboard.press('ArrowUp', { delay: 200 });
      taps++;
    } else await delay(100);
  }
}

async function measure(
  path: string,
  count: number,
  args: string[],
  hostLast: boolean,
  processes: number,
  windowMs: number | 'progress',
  lobbyMs: number,
) {
  const html = (await readFile(path, 'utf8')).replace('<head>', '<head><meta name="bay-live" content="1">');
  const env = { DB: database() };
  const browsers: Browser[] = [];
  const pages: Page[] = [];
  const errors: string[] = [];
  const roster: Room[] = [];
  const commands: { op: unknown; team: Team }[] = [];
  const joins = Array<number>(count).fill(0);
  const title = (i: number) => (i % 2 ? 'Radio Silence' : '静默区');
  const ids = Array<string>(count).fill('');
  let pinned: ReturnType<typeof pinHost> | undefined;
  let roll = 0;
  try {
    // A fresh set for each build. The default full room shares each
    // browser between two contexts. Keep the isolated control separate.
    for (let i = 0; i < processes; i++) browsers.push(await chromium.launch({ args }));
    // Swap context creation order halfway through a comparison. Both builds
    // see the same order, language, viewport and room roles in each pair.
    for (let index = 0; index < count; index++) {
      const i = hostLast ? (index + count / 2) % count : index;
      const page = await browsers[i % browsers.length]!.newPage({
        locale: i % 2 ? 'en-US' : 'zh-CN',
        viewport: viewports[count === 1 ? 2 : i % 3]!,
        deviceScaleFactor: 0.4,
        serviceWorkers: 'block',
      });
      pages[i] = page;
      page.setDefaultTimeout(180000);
      page.on('pageerror', (e) => errors.push(e.name));
      await page.addInitScript(() => {
        Object.defineProperty(globalThis, 'Worker', { value: undefined });
        let seed = 516;
        Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      });
      await page.route('**/*', async (route) => {
        const req = route.request();
        if (req.url() === origin + '/' && req.method() === 'GET')
          return route.fulfill({ contentType: 'text/html', body: html });
        if (req.url() !== origin + '/api/room' || req.method() !== 'POST') {
          errors.push('unexpected destination');
          return route.abort();
        }
        const msg = req.postDataJSON();
        if (msg.t === 'team' && i !== pinned?.index) errors.push('non-host command');
        if (msg.t === 'team' && msg.op === 'roll') {
          if (msg.rev !== 9 || !(msg.p?.speed > 1) || msg.p.foot || roll) errors.push('unexpected launch');
          roll = Date.now();
        }
        if (msg.t === 'join') joins[i]!++;
        if (msg.t === 'sync' && (!msg.mainThread || msg.presence)) errors.push('presence mode');
        await delay(120);
        const response = await worker.fetch(
          new Request(req.url(), { method: 'POST', headers: req.headers(), body: req.postData()! }),
          env,
        );
        const reply = await response.json();
        if (!response.ok || reply.error) errors.push('room error');
        if (reply.joined && !ids[i]) ids[i] = reply.joined.id;
        if (reply.room) {
          const room: Room = reply.room;
          if (pinned && !pinned.matches(room)) errors.push('room continuity');
          roster[i] = room;
          if (msg.t === 'team' && room.team) commands.push({ op: msg.op, team: room.team });
        }
        await route.fulfill({ json: reply });
      });
    }
    // Include cold navigation and lobby interaction to detect work shifted
    // out of the driving window. Browser startup is outside this interval.
    const navigation = Date.now();
    await Promise.all(
      pages.map(async (page, i) => {
        await page.goto(origin + '/#online', { waitUntil: 'domcontentloaded' });
        await page.locator('#netName').fill('Driver' + (i + 1));
        assert.equal(await page.locator('html').getAttribute('lang'), i % 2 ? 'en' : 'zh-CN');
      }),
    );
    const lobbyMsFromNavigation = Date.now() - navigation;
    const creator = pages[0]!;
    await creator.locator('#netCreate').click();
    const code = await creator.locator('#netRoomCode').innerText();
    await Promise.all(
      pages.slice(1).map(async (page) => {
        await page.locator('#netCode').fill(code);
        await page.locator('#netJoin').click();
        await page.locator('#netRoomCode').waitFor();
      }),
    );
    // Seed just the checkpoint in local SQLite. The actual room service
    // handles joins, polls, city state and every subsequent driving command.
    const checkpoint: Team = {
      id: 'drive',
      chapter: 3,
      rev: 8,
      gate: 0,
      changed: Date.now(),
      driver: 'Driver1',
      start: null,
      fail: 0,
      ending: null,
    };
    function stage(team: Team) {
      const write = env.DB.prepare('UPDATE bay_players SET crew=? WHERE code=?')
        .bind(JSON.stringify(team), code)
        .run();
      assert.equal(write.meta.changes, count);
    }
    // Observe before chapter four can draw. Installing the probe after the
    // lobby reopens loses a previous world fence that can still block launch.
    await Promise.all(pages.map((page) => page.evaluate(observeDrive)));
    stage(checkpoint);
    await Promise.all(
      pages.map(async (page, i) => {
        await page
          .locator('#name')
          .filter({ hasText: i % 2 ? 'A Name on the List' : '名单上的人' })
          .waitFor();
        await page.keyboard.press('l');
        await page
          .locator('.crewPanel p')
          .filter({ hasText: i % 2 ? 'A Name on the List' : '名单上的人' })
          .waitFor();
        // Re-arm only the menu-close timestamp. Keep the previous draw and
        // its fence, even when it has not completed before the next chapter.
        await page.evaluate(() => {
          window.driveTrace.entry = 0;
        });
      }),
    );
    if (lobbyMs) await delay(lobbyMs);
    pinned = pinHost(ids, roster);
    const seat = pinned.index;
    // Fixed-window A/B runs must also keep the same language and viewport.
    if (windowMs !== 'progress') assert.equal(seat, 0, 'Benchmark host changed during setup');
    const host = pages[seat]!;
    const entered = { ...checkpoint, chapter: 4, rev: 9, changed: Date.now() };
    stage(entered);
    // Playwright's visibility checks may wait for the next compositor
    // frame and inadvertently give a parked car a full draw head start.
    await host.waitForFunction(() => window.driveTrace.entry !== 0, undefined, {
      polling: 5,
      timeout: 15000,
    });
    await host.keyboard.down('w');
    await delay(750);
    await host.keyboard.up('w');
    // The benchmark always samples the original fixed interval. In CI
    // observe actual fence completions, with one shared deadline for all seats.
    const initial = windowMs === 'progress' ? 24000 : windowMs;
    let duration = initial;
    const sampleAt = Date.now() + initial - 750 + 100;
    const started = commands[0]?.op === 'roll' && commands[0].team.start !== null;
    const taps = windowMs === 'progress' && started ? await keepRolling(host) : 0;
    await delay(Math.max(0, sampleAt - Date.now()));
    const snapshot = () => Promise.all(pages.map((p) => p.evaluate(() => window.driveTrace)));
    let traces = await snapshot();
    const { key, dial, entry, up } = traces[seat]!;
    assert.ok(key, 'Missing throttle input');
    assert.ok(entry > 0 && entry <= key && up > key, 'Invalid throttle sequence');
    assert.ok(dial >= key && dial < key + initial, 'No speedometer response');
    assert.ok(roll >= key && roll < key + initial, 'Missing launch command');
    if (windowMs === 'progress') {
      const limit = 90000;
      for (;;) {
        const seats = traces.map((t) => summarize(t.draws, key, duration));
        const progress = roomProgress(seats, duration, seat);
        const driver = seats[seat]!;
        const { stopped } = traces[seat]!;
        if (duration === initial || progress.ready || duration === limit) {
          console.log('Software progress (ms)', duration, JSON.stringify(progress));
          console.log(
            'Host launch (ms)',
            JSON.stringify({
              seat: seat + 1,
              input: key - entry,
              held: up - key,
              dial: dial - key,
              roll: roll - key,
              stopped: stopped ? stopped - key : null,
              taps,
              inFlight: driver.inFlightAtKey,
              opening: driver.opening,
              movingSubmit: driver.submitMs,
              movingDone: driver.firstMs,
            }),
          );
        }
        if (stopped && driver.submitMs !== null)
          assert.ok(key + driver.submitMs <= stopped, 'Host stopped before the first moving submission');
        if (progress.ready) break;
        if (duration === limit) {
          assert.notEqual(driver.submitMs, null, 'Host did not submit a moving frame');
          assert.notEqual(driver.firstMs, null, 'Host moving frame did not complete');
          assert.fail('Missing continued drawing on one or more seats');
        }
        await delay(1000);
        duration = Math.min(limit, Date.now() - key);
        traces = await snapshot();
      }
    }
    const seats = traces.map(({ draws, fault, links, queries, entry: arrival }, i) => {
      assert.ok(!fault, 'Blocking or overlapping world draw');
      assert.ok(arrival > 0 && arrival < key + initial, 'Missing chapter transition');
      const summary = summarize(draws, key, duration);
      const frames = draws
        .filter((d) => d.start >= key && d.start < key + duration)
        .map((d) => ({
          ...d,
          start: d.start - key,
          submit: d.submit - key,
          busy: d.busy === null ? null : d.busy - key,
          done: d.done === null ? null : d.done - key,
        }));
      return {
        seat: i + 1,
        entryMs: arrival - key,
        queries: queries
          .filter((q) => q.start + q.ms >= key && q.start < key + duration)
          .map((q) => ({ ...q, start: q.start - key })),
        linksMs: links.filter((t) => t >= arrival && t < key + duration).map((t) => t - key),
        ...summary,
        frames,
      };
    });
    const renderers = await Promise.all(
      pages.map(async (page, i) => {
        await page
          .locator('#name')
          .filter({ hasText: title(i) })
          .waitFor();
        const result = await page.evaluate(() => {
          const gl = document.querySelector<HTMLCanvasElement>('#world')!.getContext('webgl2')!;
          const info = gl.getExtension('WEBGL_debug_renderer_info')!;
          return {
            name: String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)),
            width: gl.drawingBufferWidth,
            height: gl.drawingBufferHeight,
            ok:
              typeof Worker === 'undefined' &&
              !gl.isContextLost() &&
              gl.getError() === 0 &&
              gl.getContextAttributes()?.antialias,
          };
        });
        const viewport = page.viewportSize()!;
        assert.ok(result.ok && /swiftshader/i.test(result.name));
        assert.equal(result.width, Math.floor(viewport.width * 0.4));
        assert.equal(result.height, Math.floor(viewport.height * 0.4));
        return result;
      }),
    );
    assert.deepEqual(errors, []);
    assert.ok(
      joins.every((n) => n === 1),
      'Unexpected reconnect',
    );
    assertChaseLaunch(entered, commands);
    assert.equal(commands[0]!.team.driver, 'Driver' + (seat + 1));
    // Never print a roster or room credentials on failure.
    assert.ok(
      roster.length === count && roster.every((room) => isDeepStrictEqual(room.team, commands.at(-1)!.team)),
      'Co-op failed to converge',
    );
    return {
      hostLast,
      chrome: browsers[0]!.version(),
      renderers,
      lobbyMsFromNavigation,
      keyMsFromNavigation: key - navigation,
      rollMs: roll - key,
      inputMs: key - entry,
      heldMs: up - key,
      dialMs: dial - key,
      revision: commands.at(-1)!.team.rev,
      fps: seats.reduce((sum, seat) => sum + seat.fps, 0) / count,
      worstMs: seats.some((s) => s.worstMs === null) ? null : Math.max(...seats.map((s) => s.worstMs!)),
      silenceMs: Math.max(...seats.map((s) => s.silenceMs)),
      seats,
    };
  } finally {
    pinned = undefined;
    await Promise.all(browsers.map((b) => b.close()));
  }
}

test('chapter five driving with natural animation callbacks', async ({ launchOptions }, info) => {
  const args = launchOptions.args!;
  if (info.project.name === 'software-check') {
    // Use the quick transition without an artificial pause in the lobby.
    // Keep this longer, one-shot window separate from timing comparisons.
    const room = await measure(resolve('SunsetBay.html'), 6, args, false, 3, 'progress', 0);
    console.log(
      'Six seats online, co-op revision',
      room.revision,
      'completed draws',
      room.seats.map((s) => s.completed),
    );
    return;
  }
  const duration = 8000;
  const lobbyMs = process.env.BAY_QUICK_START === '1' ? 0 : 1400;
  const rounds = Number(process.env.BAY_ROUNDS ?? 3);
  assert.ok(Number.isInteger(rounds) && rounds > 0 && rounds <= 10);
  const count = info.project.name === 'six' ? 6 : 1;
  const isolated = count === 6 && process.env.BAY_ISOLATED === '1';
  const processes = count === 1 || isolated ? count : 3;
  const output = resolve(
    'artifacts',
    info.project.name + (isolated ? '-isolated' : '') + (lobbyMs ? '' : '-quick'),
  );
  await mkdir(output, { recursive: true });
  const builds: Record<string, string> = { candidate: resolve('SunsetBay.html') };
  if (process.env.BAY_BASELINE) builds.baseline = resolve(process.env.BAY_BASELINE);
  const results: (Awaited<ReturnType<typeof measure>> & { label: string; round: number })[] = [];
  for (let round = 1; round <= rounds; round++) {
    const order = Object.keys(builds);
    if (round % 2) order.reverse();
    for (const label of order) {
      const hostLast = count === 6 && round > Math.ceil(rounds / 2);
      const run = await measure(builds[label]!, count, args, hostLast, processes, duration, lobbyMs);
      results.push({ label, round, ...run });
      await writeFile(
        resolve(output, 'results.json'),
        JSON.stringify({ duration, lobbyMs, processes, results }, null, 2),
      );
      const driver = run.seats[0]!;
      console.log(label, round, {
        fps: run.fps,
        dialMs: run.dialMs,
        submit: driver.submitMs,
        first: driver.firstMs,
        p95: driver.p95Ms,
        worst: run.worstMs,
        maxDraw: Math.max(...run.seats.map((s) => s.maxDrawMs ?? 0)),
        shaderWait: Math.max(0, ...run.seats.flatMap((s) => s.queries.map((q) => q.ms))),
        links: run.seats.reduce((n, s) => n + s.linksMs.length, 0),
        silence: run.silenceMs,
      });
      assert.ok(
        run.seats.every((s) => s.completed >= 2) && driver.firstMs !== null,
        'Insufficient completed frames',
      );
      assert.deepEqual(run.renderers, results[0]!.renderers);
      assert.equal(run.chrome, results[0]!.chrome);
    }
  }
  const summary = (label: string) => {
    const runs = results.filter((r) => r.label === label);
    const seats = runs.flatMap((r) => r.seats);
    const total = seats.reduce((sum, seat) => sum + seat.completed, 0);
    // Use all seat-seconds, including slow runs with very few finishes.
    const perFrame = (value: (seat: (typeof seats)[number]) => number) =>
      Math.round(seats.reduce((sum, seat) => sum + value(seat), 0) / total);
    console.log(label, 'window ms per confirmed frame', {
      before: perFrame((s) => s.phases.beforeMs),
      draw: perFrame((s) => s.phases.drawMs),
      pending: perFrame((s) => s.phases.pendingMs),
      pollGap: perFrame((s) => s.phases.pollGapMs),
      tail: perFrame((s) => s.tailMs),
    });
    const medians = {
      ...throughput(
        runs.map((r) => r.seats.map((s) => s.completed)),
        duration,
      ),
      maxDrawMs: Math.max(...seats.map((s) => s.maxDrawMs ?? 0)),
      maxProgramReadMs: Math.max(
        0,
        ...seats.flatMap((s) => s.queries.filter((q) => q.parameter !== undefined).map((q) => q.ms)),
      ),
      lobbyMsFromNavigation: median(runs.map((r) => r.lobbyMsFromNavigation)),
      firstMovingMsFromNavigation: median(runs.map((r) => r.keyMsFromNavigation + r.seats[0]!.firstMs!)),
      openingWaitMs: median(seats.map((s) => s.opening!.waitMs)),
      seatSilenceMs: median(seats.map((s) => s.silenceMs)),
      firstMs: median(runs.map((r) => r.seats[0]!.firstMs!)),
      dialMs: median(runs.map((r) => r.dialMs)),
      driverP95Ms: median(runs.map((r) => r.seats[0]!.p95Ms!)),
      worstMs: median(runs.map((r) => r.worstMs!)),
    };
    console.log(label, 'throughput, slowest submission and timing medians', medians);
    return medians;
  };
  const current = summary('candidate');
  if (builds.baseline) {
    const base = summary('baseline');
    // Only gate elapsed times on a dedicated single-client comparison.
    // Six clients contend for host resources. Require progress on every seat.
    if (count === 1 && rounds >= 5) {
      for (const key of ['meanFps', 'medianFps'] as const)
        assert.ok(current[key] >= base[key] * 0.9, key + ' fell by more than 10%');
      for (const key of ['firstMs', 'driverP95Ms'] as const)
        assert.ok(current[key] <= base[key] * 1.1, key + ' increased by more than 10%');
    }
  }
});
