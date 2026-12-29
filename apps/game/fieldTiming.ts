type FrameGap = { endMs: number; betweenMs: number; submissions: number };

// Relative to this device's throttle event. A submission is not a presentation.
export function driveWindow(mode: 'fence' | 'submit') {
  let dialMs: number | null = null,
    submitMs: number | null = null,
    firstMs: number | null = null;
  const pending: boolean[] = [];
  const submissions: number[] = [];
  let frames = 0,
    previous = 0,
    silence = 0,
    worstMs: number | null = null;
  let maxDrawMs: number | null = null;
  let longest: FrameGap | null = null;
  let outsideSince: number | undefined;
  let between = 0,
    sent = 0;
  // A software fence can also be checked by the input timer. Only count
  // the portion of each callback pause inside the measured interval.
  function pause(ms: number) {
    return outsideSince === undefined ? 0 : ms - Math.max(previous, outsideSince);
  }
  function count(ms: number) {
    const gap = ms - previous;
    if (frames && (worstMs === null || gap > worstMs)) {
      worstMs = gap;
      longest = {
        endMs: ms,
        betweenMs: Math.max(between, pause(ms)),
        submissions: submissions.length - sent,
      };
    }
    sent = submissions.length;
    between = 0;
    silence = Math.max(silence, gap);
    previous = ms;
    frames++;
  }
  return {
    frameStart(ms: number) {
      between = Math.max(between, pause(ms));
      outsideSince = undefined;
    },
    frameEnd(ms: number) {
      outsideSince = ms;
    },
    gap: () => longest,
    dial(ms: number) {
      if (ms < 8000) dialMs ??= ms;
    },
    submit(start: number, end: number, rolling: boolean) {
      if (start >= 8000) return;
      // Retain a blocking submission even if it crosses the deadline.
      maxDrawMs = Math.max(maxDrawMs ?? 0, end - start);
      if (end >= 8000) return;
      submissions.push(end);
      if (rolling) submitMs ??= end;
      if (mode === 'submit') count(end);
      else pending.push(rolling);
    },
    complete(ms: number) {
      if (!pending.length || ms >= 8000) return;
      if (pending.shift()) firstMs ??= ms;
      count(ms);
    },
    pacing() {
      // Several fences can signal in one poll. Measure pacing at submission.
      const gaps = submissions
        .slice(1)
        .map((end, i) => end - submissions[i]!)
        .sort((a, b) => a - b);
      return { submissions: submissions.length, p95Ms: gaps[Math.ceil(gaps.length * 0.95) - 1] ?? null };
    },
    result: () => ({
      mode,
      frames,
      dialMs,
      submitMs,
      firstMs,
      maxDrawMs,
      worstMs,
      silenceMs: Math.max(silence, 8000 - previous),
    }),
  };
}

// Opt-in kit only. Do not flush, wait, change scheduling or throttle the
// renderer. Bound outstanding syncs even if the device stops making progress.
export function watchDraws(gl: WebGL2RenderingContext, complete: (ms: number) => void, failed: () => void) {
  const pending: WebGLSync[] = [];
  let closed = false;
  function dispose() {
    closed = true;
    for (const sync of pending) gl.deleteSync(sync);
    pending.length = 0;
  }
  function fail() {
    dispose();
    failed();
  }
  return {
    submit() {
      if (closed) return;
      if (pending.length >= 8) return fail();
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return fail();
      pending.push(sync);
    },
    poll(ms: number) {
      while (pending.length) {
        const status = gl.clientWaitSync(pending[0]!, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) return;
        if (status !== gl.ALREADY_SIGNALED && status !== gl.CONDITION_SATISFIED) return fail();
        gl.deleteSync(pending.shift()!);
        complete(ms);
      }
    },
    dispose,
  };
}

export type DriveRecord = ReturnType<ReturnType<typeof driveWindow>['result']> & {
  // Older records lack this block and cannot establish hardware use.
  details?: {
    backend: 'hardware' | 'software' | 'unknown';
    submissions: number;
    p95Ms: number | null;
    quality: number | 'mixed' | null;
    gap?: FrameGap | null;
  };
  build: string;
  batch: string;
  seat: number;
  language: 'zh-CN' | 'en';
  chapter: number;
  independent: boolean;
  full: boolean;
  stable: boolean;
  host: boolean;
};
