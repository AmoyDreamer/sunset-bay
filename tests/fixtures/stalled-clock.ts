import { vi, type TestContext } from 'vitest';

// A blocked browser runs overdue callbacks in deadline order *after* resuming.
// Timers started by those callbacks begin at the new wall time. An ordinary
// fake clock would run them during the stall, before the page can make progress.
export function stalledClock(ctx: TestContext) {
  let clock = 0,
    nextId = 0;
  const timers = new Map<number, { at: number; run: () => void; period: number }>();
  function schedule(run: () => void, delay = 0, repeat = false) {
    const id = ++nextId;
    timers.set(id, { at: clock + delay, run, period: repeat ? Math.max(1, delay) : 0 });
    return id;
  }
  vi.stubGlobal('setTimeout', (run: () => void, delay: number) => schedule(run, delay));
  vi.stubGlobal('setInterval', (run: () => void, delay: number) => schedule(run, delay, true));
  for (const key of ['clearTimeout', 'clearInterval']) vi.stubGlobal(key, (id: number) => timers.delete(id));
  ctx.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return (ms: number) => {
    clock += ms;
    const due = [...timers].filter(([, t]) => t.at <= clock).sort((a, b) => a[1].at - b[1].at);
    for (const [id, timer] of due) {
      if (!timers.has(id)) continue;
      if (timer.period) timer.at = clock + timer.period;
      else timers.delete(id);
      timer.run();
    }
  };
}
