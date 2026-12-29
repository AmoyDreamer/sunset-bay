import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { simulationClock } from '../../apps/game/gameplay/simulationClock.ts';

afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  const state = {
    paused: false,
    multiplayer: true,
    visible: true,
    driving: false,
    steps: 0,
    polls: 0,
    readings: [] as number[],
  };
  const clock = simulationClock({
    tick(dt) {
      assert.equal(dt, 1 / 90);
      state.steps++;
    },
    paused: () => state.paused,
    fallback: () => state.multiplayer && state.visible,
    responsive: () => state.driving,
    indicate: () => state.readings.push(state.steps),
    poll: () => {
      state.polls++;
    },
  });
  return { clock, state };
}

test('late multiplayer frames share one fixed-step clock with input polling', () => {
  const { clock, state } = setup();
  clock.frame(0);
  const initial = state.steps;
  vi.advanceTimersByTime(200);
  assert.equal(state.steps - initial, 18);
  assert.equal(state.polls, 5);
  assert.equal(state.readings.length, state.polls, 'one dial update per late batch, not per substep');
  assert.equal(state.readings.at(-1), state.steps);
  clock.frame(140);
  clock.frame(200);
  assert.equal(state.steps - initial, 18, 'late callbacks must not replay elapsed time');
  vi.advanceTimersByTime(20);
  clock.frame(220);
  assert.equal(state.steps - initial, 20);
  assert.equal(vi.getTimerCount(), 1);
});

test('healthy frames keep the normal input path and long stalls never run unbounded catch-up', () => {
  const { clock, state } = setup();
  for (let ms = 0; ms <= 200; ms += 10) {
    clock.frame(ms);
    vi.advanceTimersByTime(10);
  }
  assert.equal(state.polls, 0);
  assert.deepEqual(state.readings, []);
  assert.equal(state.steps, 19);
  clock.frame(9220);
  assert.equal(state.steps, 28);
  clock.frame(9220);
  assert.equal(state.steps, 28);
});

test('menus, hidden pages and departure stop fallback ticks without carrying old time', () => {
  const { clock, state } = setup();
  for (const cause of ['paused', 'visible', 'multiplayer'] as const) {
    clock.reset();
    const before = state.steps;
    assert.equal(vi.getTimerCount(), 1);
    state[cause] = cause === 'paused';
    if (cause === 'paused') clock.reset();
    vi.advanceTimersByTime(9500);
    assert.equal(state.steps, before);
    assert.equal(vi.getTimerCount(), 0);
    state[cause] = cause !== 'paused';
    clock.reset();
    clock.frame(performance.now());
    assert.equal(state.steps, before + 1);
  }
});

test('a pause inside a physics step cancels the rest of that batch', () => {
  vi.useFakeTimers();
  let count = 0;
  const clock = simulationClock({
    paused: () => count >= 2,
    fallback: () => true,
    poll: () => {},
    indicate: () => assert.fail('paused simulation'),
    tick: () => {
      if (++count === 2) clock.reset();
    },
  });
  clock.frame(0);
  clock.frame(200);
  vi.advanceTimersByTime(300);
  assert.equal(count, 2);
  assert.equal(vi.getTimerCount(), 0);
});

test('a local drive uses only the original animation clock', () => {
  const { clock, state } = setup();
  state.multiplayer = false;
  let expected = 0;
  let carry = 0;
  let now = 0;
  for (const dt of [1000 / 60, 16, 150, 34, 213, 9, 60, 6000, 23, 8, 75]) {
    now += dt;
    clock.frame(now);
    carry += Math.min(0.1, dt / 1000);
    while (carry >= 1 / 90) {
      expected++;
      carry -= 1 / 90;
    }
    assert.equal(state.steps, expected);
  }
  assert.equal(vi.getTimerCount(), 0);
});

test('a delayed chase camera consumes only the physics time since the last draw', () => {
  const { clock, state } = setup();
  clock.frame(0);
  assert.equal(clock.drawDelta(1 / 60), 1 / 60);
  vi.advanceTimersByTime(200);
  assert.ok(Math.abs(clock.drawDelta(0.1) - 0.2) < 1e-8);
  assert.equal(clock.drawDelta(0), 0);
  clock.frame(9200);
  assert.equal(clock.drawDelta(0.1), 0.1, 'a frozen tab cannot contribute nine seconds of movement');
  clock.reset();
  vi.advanceTimersByTime(920);
  assert.equal(clock.drawDelta(0.1), 0.35, 'bound a prolonged loss of frames');
  vi.advanceTimersByTime(160);
  state.paused = true;
  clock.reset();
  assert.equal(clock.drawDelta(0), 0);
});

test('software driving polls live input while the compositor withholds frames, without replaying a tick', () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  let active = true,
    polls = 0,
    ticks = 0,
    readings = 0;
  const clock = simulationClock({
    paused: () => false,
    fallback: () => true,
    responsive: () => active,
    poll: () => {
      polls++;
    },
    tick: () => {
      ticks++;
    },
    indicate: () => {
      readings++;
    },
  });
  clock.frame(0);
  vi.advanceTimersByTime(32);
  assert.equal(polls, 2);
  assert.equal(readings, 2);
  assert.equal(ticks, 4);
  clock.frame(16);
  clock.frame(32);
  assert.equal(ticks, 4);
  vi.advanceTimersByTime(128);
  assert.equal(ticks, 15);
  active = false;
  vi.advanceTimersByTime(32);
  assert.equal(polls, 10);
  vi.advanceTimersByTime(24);
  assert.equal(polls, 11);
  assert.equal(vi.getTimerCount(), 1);
});

test.each([16, 40])(
  'a pending %i ms wake cannot delay a driving sample past the next interval',
  (interval) => {
    const { clock, state } = setup();
    state.driving = interval === 16;
    clock.frame(0);
    // The last animation frame lands just before the original driving wake,
    // or switches to driving while a slower multiplayer wake is pending.
    vi.advanceTimersByTime(15);
    state.driving = true;
    clock.frame(15);
    const previous = state.steps;
    assert.equal(vi.getTimerCount(), 1);
    vi.advanceTimersByTime(16);
    assert.ok(state.polls > 0, 'input still unsampled 16 ms after the driving frame');
    assert.ok(state.steps > previous);
    assert.equal(state.readings.at(-1), state.steps);
    assert.equal(vi.getTimerCount(), 1);
    clock.frame(15);
    clock.frame(31);
    assert.equal(state.steps, 4, 'the initial 1/60 s and 31 ms fund exactly four physics steps');
    state.paused = true;
    const polls = state.polls;
    const readings = state.readings.length;
    vi.advanceTimersByTime(80);
    assert.equal(state.polls, polls);
    assert.equal(state.readings.length, readings);
    assert.equal(state.steps, 4);
    assert.equal(vi.getTimerCount(), 0);
  },
);

test('a late driving callback consumes one bounded batch before drawing and cannot replay it', () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  let now = 0;
  const read = vi.spyOn(performance, 'now').mockImplementation(() => now);
  let ticks = 0;
  const clock = simulationClock({
    paused: () => false,
    fallback: () => true,
    responsive: () => true,
    tick: () => ticks++,
    poll: () => {},
    indicate: () => {},
  });
  try {
    clock.frame(0);
    clock.drawDelta(0);
    for (const [scheduled, resumed] of [
      [16, 2053],
      [2069, 11053],
    ] as const) {
      const before = ticks;
      now = resumed;
      clock.frame(scheduled);
      assert.equal(ticks - before, 9, 'spend at most 100 ms before the first visible frame');
      assert.equal(clock.drawDelta(0), 0.1);
      clock.frame(resumed);
      assert.equal(ticks - before, 9, 'a fresh callback cannot replay the same pause');
      assert.equal(vi.getTimerCount(), 1);
    }
  } finally {
    read.mockRestore();
  }
});
