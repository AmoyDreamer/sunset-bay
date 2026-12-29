import assert from 'node:assert/strict';
import { test } from 'vitest';
import { roomProgress, summarize, median, throughput, type Draw } from '../fixtures/performance.ts';

function draw(submit: number, done: number | null, speed = 1): Draw {
  return { start: submit - 1, submit, done, speed, triangles: 100000, busy: null };
}

test('only count completed draws in the window, separating a parked frame from actual motion', () => {
  const report = summarize(
    [
      draw(50, 90),
      draw(95, 140, 0),
      { ...draw(150, 350), busy: 330 },
      draw(420, 780),
      draw(900, 1100),
      draw(1120, null),
    ],
    100,
    1000,
  );
  assert.equal(report.fps, 2);
  assert.equal(report.submitMs, 50);
  assert.equal(report.firstMs, 250);
  assert.equal(report.waitMs, 200);
  assert.equal(report.lastBusyMs, 180);
  assert.equal(report.maxDrawMs, 1);
  assert.equal(report.maxWaitMs, 360);
  assert.deepEqual(report.gapsMs, [430]);
  assert.equal(report.tailMs, 320);
  assert.equal(report.worstMs, 430);
  assert.equal(report.p95Ms, 430);
});

test('a late first frame, starvation and a censored tail cannot look like smooth driving', () => {
  const report = summarize([draw(110, 760), draw(770, 790), draw(791, null)], 100, 1000);
  assert.equal(report.worstMs, 30);
  assert.equal(report.silenceMs, 660);
  assert.equal(summarize([draw(110, 140), draw(180, 190)], 100, 1000).silenceMs, 910);
  const starved = summarize([draw(110, 1300)], 100, 1000);
  assert.equal(starved.fps, 0);
  assert.equal(starved.silenceMs, 1000);
  assert.equal(starved.firstMs, null);
  assert.equal(starved.p95Ms, null);
  assert.equal(starved.worstMs, null);
});

test('measure each seat separately and reject overlapping or reversed fences', () => {
  const seq = Array.from({ length: 21 }, (_, i) => draw(5 + 10 * i, 9 + 10 * i + (i === 20 ? 39 : 0)));
  const report = summarize(seq, 0, 250);
  assert.equal(report.p95Ms, 10);
  assert.equal(report.worstMs, 49);
  assert.equal(report.fps, 84);
  assert.throws(() => summarize([draw(20, 50), draw(40, 60)], 0, 250));
  assert.throws(() => summarize([draw(20, 10)], 0, 250));
  assert.throws(() => summarize([draw(15, null), draw(20, 30)], 0, 250));
  assert.equal(median([6, 31, 1, 9]), 7.5);
});

test('the 2937 ms submission and the longest interval can belong to different frames', () => {
  const s = summarize(
    [
      { ...draw(3595, 3786), start: 658 },
      { ...draw(3900, 6510), busy: 6220 },
      { ...draw(7000, null), start: 6890 },
    ],
    0,
    8000,
  );
  assert.deepEqual(s.slowestSubmission, { startMs: 658, drawMs: 2937, waitMs: 191 });
  assert.deepEqual(s.slowestGap, { beforeMs: 113, drawMs: 1, waitMs: 2610 });
  assert.equal(s.worstMs, 2724);
  assert.equal(s.silenceMs, 3786);
  const late = summarize([{ ...draw(4000, 8160), start: 110 }], 0, 8000);
  assert.equal(late.slowestSubmission?.waitMs, null);
  assert.equal(late.slowestGap, null);
  const crossing = summarize([{ ...draw(9500, null), start: 7100 }], 0, 8000);
  assert.equal(crossing.completed, 0);
  assert.equal(crossing.maxDrawMs, 2400);
  assert.equal(crossing.submitMs, null);
});

test('account for the entire fixed exposure without turning pending draws into completions', () => {
  const rows = [
    { ...draw(90, 110), start: 80 },
    { ...draw(150, 300), start: 130, busy: 250 },
    { ...draw(440, 600), start: 400 },
    { ...draw(775, 1100), start: 755, busy: 1050 },
  ];
  const { phases, completed, tailMs } = summarize(rows, 100, 1000);
  assert.equal(completed, 2);
  assert.deepEqual(phases, { beforeMs: 130, drawMs: 60, pendingMs: 100, pollGapMs: 210 });
  assert.equal(
    Object.values(phases).reduce((a, b) => a + b, tailMs),
    1000,
  );
  assert.deepEqual(summarize([], 0, 8000).phases, { beforeMs: 0, drawMs: 0, pendingMs: 0, pollGapMs: 0 });
});

test('a higher median must not conceal fewer completed frames in equal measurement windows', () => {
  const normal = throughput(
    [
      [8, 8],
      [8, 8],
      [8, 8],
    ],
    8000,
  );
  const stutter = throughput(
    [
      [9, 9],
      [9, 9],
      [2, 1],
    ],
    8000,
  );
  assert.equal(normal.meanFps, 1);
  assert.equal(stutter.medianFps, 1.125);
  assert.equal(stutter.meanFps, 39 / 48);
  assert.equal(stutter.total, 39);
  assert.equal(stutter.minimum, 1);
  assert.throws(() => throughput([[4], [4, 4]], 8000));
  assert.throws(() => throughput([[2, -1]], 8000));
  assert.throws(() => throughput([[4, 4]], 0));
});

test('report first completed frames for passengers and bound the wait between fence checks', () => {
  const first = { start: 107, submit: 110, busy: 380, done: 1610, speed: 0, triangles: 1024 };
  const report = summarize([first, draw(1750, 2160, 0)], 100, 8000);
  assert.equal(report.firstMs, null, 'the passenger did not drive');
  assert.deepEqual(report.opening, {
    beforeMs: 7,
    drawMs: 3,
    waitMs: 1500,
    lastBusyMs: 270,
    pollGapMs: 1230,
  });
  assert.equal(summarize([{ ...first, done: 8100 }], 100, 8000).opening, null);
  assert.equal(summarize([{ ...first, done: null }], 100, 8000).opening, null);
  const immediate = summarize([draw(110, 112)], 100, 8000);
  assert.equal(immediate.opening?.lastBusyMs, null);
  assert.equal(immediate.opening?.pollGapMs, 2);
});

test('a passenger draw crossing the host keydown explains a late opening without increasing throughput', () => {
  const early = { ...draw(96, 1491, 0), start: 94 };
  const report = summarize([early, draw(1499, 3032, 0)], 100, 8000);
  assert.deepEqual(report.inFlightAtKey, { startMs: -6, submitMs: -4, doneMs: 1391 });
  assert.equal(report.opening?.beforeMs, 1398);
  assert.equal(report.silenceMs, 5068);
  assert.equal(report.completed, 1);
  assert.equal(report.firstMs, null);
  assert.equal(summarize([draw(95, 99)], 100, 8000).inFlightAtKey, null);
  assert.equal(summarize([draw(101, 110)], 100, 8000).inFlightAtKey, null);
  assert.equal(summarize([draw(95, null)], 100, 8000).inFlightAtKey?.doneMs, null);
});

test('a 9.71 s launch can show progress but cannot pass the fixed eight-second benchmark', () => {
  const draws = [draw(-700, 2850, 0), { ...draw(2863, 9711), busy: 7898 }, draw(9730, 11800)];
  const fixed = summarize(draws, 0, 8000);
  assert.equal(fixed.inFlightAtKey?.doneMs, 2850);
  assert.equal(fixed.firstMs, null);
  assert.equal(fixed.completed, 0);
  assert.equal(fixed.fps, 0);
  const progress = summarize(draws, 0, 24000);
  assert.equal(progress.completed, 2);
  assert.equal(progress.firstMs, 9711);
  assert.deepEqual(progress.opening, {
    beforeMs: 2862,
    drawMs: 1,
    waitMs: 6848,
    lastBusyMs: 5035,
    pollGapMs: 1813,
  });
});

test('slow software seats must all advance again after the last opening frame', () => {
  const driver = [draw(1, 16000, 2), draw(17000, 30100, 4)];
  const passenger = [draw(1, 4500, 0), draw(6000, 18000, 0), draw(19000, 28000, 0)];
  const late = [draw(1, 22000, 0), draw(23000, 32000, 0)];
  const sample = (duration: number, guest = late, host = driver) =>
    roomProgress(
      [host, passenger, passenger, passenger, passenger, guest].map((seq) => summarize(seq, 0, duration)),
      duration,
    );
  const early = sample(24000);
  assert.equal(early.ready, false);
  assert.deepEqual(early.completed, [1, 2, 2, 2, 2, 1]);
  assert.deepEqual(early.lastMs, [16000, 18000, 18000, 18000, 18000, 22000]);
  assert.equal(sample(31000).ready, false);
  assert.equal(sample(33000).ready, true);
  assert.equal(sample(33000, late, passenger).ready, false, 'host never moved');
  assert.equal(
    sample(33000, late, [draw(1, 1000, 0), draw(2000, 30000, 1)]).ready,
    false,
    'only one moving frame and no more progress',
  );
  assert.throws(() => roomProgress([], 24000), /six/);
});

test.each([15, 16])('%i parked completions cannot replace a host driving frame', (count) => {
  const key = 1000;
  const duration = 90000;
  const parked = Array.from({ length: count }, (_, i) =>
    draw(key + 100 + i * 5500, key + 5000 + i * 5500, 0),
  );
  const guest = summarize(parked, key, duration);
  const check = (host: Draw[]) =>
    roomProgress([summarize(host, key, duration), ...Array(5).fill(guest)], duration);
  const before = draw(key - 100, key + 10);
  const pending = draw(key + 89000, null);
  for (const host of [parked, [before, ...parked], [...parked, pending]]) {
    const progress = check(host);
    assert.ok(progress.completed.every((n) => n === count));
    assert.equal(progress.firstMs[0], null);
    assert.equal(progress.ready, false);
  }
  assert.ok(check([{ ...parked[0]!, speed: 1 }, ...parked.slice(1)]).ready);
});

test('only the host pinned before chapter entry can satisfy the moving-frame requirement', () => {
  const stopped = summarize([draw(1, 500, 0), draw(600, 20000, 0)], 0, 24000);
  const moving = summarize([draw(1, 500, 1), draw(600, 20000, 0)], 0, 24000);
  const seats = [moving, stopped, stopped, stopped, stopped, stopped];
  assert.equal(roomProgress(seats, 24000, 1).ready, false, 'the creator is now a passenger');
  assert.equal(roomProgress([stopped, moving, ...seats.slice(2)], 24000, 1).ready, true);
  assert.throws(() => roomProgress(seats, 24000, -1));
});

test('a stalled passenger or a pending fence cannot pass the software watchdog', () => {
  const stalled = [draw(1, 5000, 0), draw(7000, 21000, 0), draw(23000, null, 0)];
  const opening = draw(1, 22000, 2);
  const running = [opening, draw(25000, 29999, 2), draw(34000, 72000, 3)];
  for (const duration of [30000, 90000]) {
    const progress = roomProgress(
      [running, running, running, running, running, stalled].map((seq) => summarize(seq, 0, duration)),
      duration,
    );
    assert.equal(progress.ready, false);
    assert.equal(progress.lastMs[5], 21000);
  }
  const early = summarize([draw(1, 500, 1), draw(550, 1000, 1)], 0, 24000);
  assert.equal(roomProgress(Array(6).fill(early), 24000).ready, false);
});
