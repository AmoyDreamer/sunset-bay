interface Driver {
  tick: (dt: number) => void;
  paused: () => boolean;
  fallback: () => boolean;
  responsive?: () => boolean;
  poll: () => void;
  indicate: () => void;
}

const step = 1 / 90;

// A slow compositor can withhold animation frames while input, timers and
// network I/O are still running. Both callbacks spend the same elapsed time.
export function simulationClock({ tick, paused, fallback, poll, indicate, responsive }: Driver) {
  let last: number | undefined;
  let credit = 0;
  let steps = 0;
  let due = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // During a software drive the compositor can take hundreds of
  // milliseconds per frame. Spend one display interval at most waiting
  // for the next input sample. Both paths still share the physics credit.
  const drivingInterval = 16;
  const interval = () => (responsive?.() ? drivingInterval : 40);

  function schedule() {
    if (paused() || !fallback()) return;
    // An animation callback may arrive just before this timer fires. Keep
    // the next driving deadline relative to the last physics sample. Also
    // bring a pending on-foot wake forward when a chapter puts us in a car.
    const now = performance.now();
    const deadline = responsive?.() && last !== undefined ? last + drivingInterval : now + interval();
    if (timer !== undefined) {
      if (due <= deadline) return;
      clearTimeout(timer);
    }
    due = deadline;
    timer = setTimeout(wake, Math.max(1, Math.ceil(deadline - now)));
  }

  function frame(now: number) {
    // A compositor can deliver a timestamp from before the stall. Sample
    // the same monotonic clock as wake() before drawing the car, so a
    // delayed callback and its timer cannot each spend the same pause.
    if (responsive?.()) now = Math.max(now, performance.now());
    if (paused() || (last !== undefined && now <= last)) return;
    credit += last === undefined ? 1 / 60 : Math.min((now - last) / 1000, 0.1);
    last = now;
    while (credit >= step && !paused()) {
      credit -= step;
      steps++;
      tick(step);
    }
    schedule();
  }

  function wake() {
    timer = undefined;
    if (paused() || !fallback()) return;
    const now = performance.now();
    if (last === undefined || now - last >= interval()) {
      poll();
      frame(now);
      if (!paused() && fallback()) indicate();
    }
    schedule();
  }

  // A skipped world draw must not spend camera motion. Only count steps
  // that actually ran, and bound a large correction after a long GPU stall.
  function drawDelta(frameSeconds: number) {
    const elapsed = steps * step;
    steps = 0;
    return Math.max(frameSeconds, Math.min(elapsed, 0.35));
  }

  function reset() {
    clearTimeout(timer);
    timer = undefined;
    last = undefined;
    credit = steps = 0;
    schedule();
  }
  return { frame, reset, drawDelta };
}
