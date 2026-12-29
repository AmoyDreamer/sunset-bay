import assert from 'node:assert/strict';

export interface Draw {
  start: number;
  submit: number;
  busy: number | null;
  done: number | null;
  triangles: number;
  speed: number;
}

export function median(samples: number[]) {
  assert.ok(samples.length);
  const sorted = samples.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
}

// Average over the entire exposure. A median across runs can hide a
// handful of rooms where every seat lost most of its measurement window.
export function throughput(rounds: number[][], duration: number) {
  const count = rounds[0]?.length;
  assert.ok(count && duration > 0 && Number.isFinite(duration));
  const totals = rounds.map((seats) => {
    assert.equal(seats.length, count);
    assert.ok(seats.every((x) => Number.isSafeInteger(x) && x >= 0));
    return seats.reduce((a, b) => a + b, 0);
  });
  const total = totals.reduce((a, b) => a + b, 0);
  return {
    total,
    minimum: Math.min(...rounds.flat()),
    meanFps: (total * 1000) / (duration * count * totals.length),
    medianFps: (median(totals) * 1000) / (duration * count),
  };
}

// A fence signals prior WebGL work, not physical screen presentation.
// Never combine different clients' clocks into one stream of intervals.
export function summarize(draws: Draw[], key: number, duration: number) {
  assert.ok(Number.isFinite(key) && Number.isFinite(duration) && duration > 0);
  let previous = -Infinity;
  for (const draw of draws) {
    assert.ok(draw.start >= previous && draw.submit >= draw.start, 'Overlapping world draws');
    previous = draw.done ?? Infinity;
    assert.ok(
      (draw.busy ?? draw.submit) >= draw.submit && (draw.busy ?? draw.submit) <= previous,
      'Out-of-order fence',
    );
  }
  const end = key + duration;
  // A passenger can enter the street before the host presses W. A draw
  // already in progress explains a late first submission in the window.
  const pending = draws.find((d) => d.start < key && (d.done === null || d.done >= key));
  const started = draws.filter((d) => d.start >= key && d.start < end);
  const window = started.filter((d) => d.submit < end);
  const moving = window.find((d) => d.speed > 0);
  const completed = window.filter((d): d is Draw & { done: number } => d.done !== null && d.done < end);
  // Partition each seat's fixed window. The last busy poll is only a
  // lower bound on unconfirmed work. Leave the unfinished tail separate.
  const phases = { beforeMs: 0, drawMs: 0, pendingMs: 0, pollGapMs: 0 };
  let cursor = key;
  for (const draw of completed) {
    const pending = draw.busy ?? draw.submit;
    phases.beforeMs += draw.start - cursor;
    phases.drawMs += draw.submit - draw.start;
    phases.pendingMs += pending - draw.submit;
    phases.pollGapMs += draw.done - pending;
    cursor = draw.done;
  }
  const firstComplete = completed[0];
  const times = completed.map((d) => d.done - key);
  const gapsMs = times.slice(1).map((t, i) => t - times[i]!);
  const sorted = gapsMs.toSorted((a, b) => a - b);
  const slow = started.reduce<Draw | undefined>(
    (a, b) => (!a || b.submit - b.start > a.submit - a.start ? b : a),
    undefined,
  );
  const gap = gapsMs.indexOf(sorted.at(-1) ?? -1);
  const next = completed[gap + 1];
  const prev = completed[gap];
  const tailMs = duration - (times.at(-1) ?? 0);
  const first = moving?.done != null && moving.done < end ? moving.done : null;
  return {
    phases,
    inFlightAtKey: pending
      ? {
          startMs: pending.start - key,
          submitMs: pending.submit - key,
          doneMs: pending.done === null ? null : pending.done - key,
        }
      : null,
    // Every seat has a first frame, even if only one player accelerates.
    // A gap in polling bounds the uncertainty, not the GPU execution time.
    opening: firstComplete
      ? {
          beforeMs: firstComplete.start - key,
          drawMs: firstComplete.submit - firstComplete.start,
          waitMs: firstComplete.done - firstComplete.submit,
          lastBusyMs: firstComplete.busy === null ? null : firstComplete.busy - firstComplete.submit,
          pollGapMs: firstComplete.done - (firstComplete.busy ?? firstComplete.submit),
        }
      : null,
    fps: (times.length * 1000) / duration,
    openingMs: times[0] ?? null,
    submitMs: moving ? moving.submit - key : null,
    firstMs: first === null ? null : first - key,
    waitMs: first === null ? null : first - moving!.submit,
    lastBusyMs: moving?.busy != null && moving.busy < end ? moving.busy - moving.submit : null,
    maxDrawMs: slow ? slow.submit - slow.start : null,
    slowestSubmission: slow
      ? {
          startMs: slow.start - key,
          drawMs: slow.submit - slow.start,
          waitMs: slow.done !== null && slow.done < end ? slow.done - slow.submit : null,
        }
      : null,
    slowestGap:
      prev && next
        ? {
            beforeMs: next.start - prev.done,
            drawMs: next.submit - next.start,
            waitMs: next.done - next.submit,
          }
        : null,
    maxWaitMs: completed.length ? Math.max(...completed.map((d) => d.done - d.submit)) : null,
    gapsMs,
    p95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1] ?? null,
    worstMs: sorted.at(-1) ?? null,
    tailMs,
    silenceMs: Math.max(times[0] ?? duration, tailMs, ...gapsMs),
    completed: times.length,
  };
}

type Roster = { host: string | null; players: { id: string; online: boolean }[] };

// The Worker may elect a new host while clients are still setting up.
// Pin the agreed identity before entry, independently of page and join order.
export function pinHost(ids: string[], rooms: Roster[]) {
  const members = new Set(ids);
  const host = rooms[0]?.host;
  assert.ok(
    host && members.has(host) && !members.has('') && members.size === ids.length,
    'Invalid host or seat identities',
  );
  function matches(room: Roster) {
    return (
      room.host === host &&
      room.players.length === members.size &&
      room.players.every((p) => p.online && members.has(p.id)) &&
      new Set(room.players.map((p) => p.id)).size === members.size
    );
  }
  assert.ok(
    ids.every((_, i) => rooms[i] && matches(rooms[i])),
    'Seats disagree on the full room or host before launch',
  );
  return { index: ids.indexOf(host), matches };
}

// A shared CPU can finish one client's cold frame after another has already
// stopped drawing. Every seat must advance after the last client opens, and
// still have a completion in the second half of the observation window.
export function roomProgress(seats: ReturnType<typeof summarize>[], duration: number, host = 0) {
  assert.equal(seats.length, 6, 'Expected six clients');
  assert.ok(Number.isInteger(host) && host >= 0 && host < seats.length, 'Invalid host seat');
  const firstMs = seats.map((s, i) => (i === host ? s.firstMs : s.openingMs));
  const lastMs = seats.map((s) => (s.completed ? duration - s.tailMs : null));
  const opened = Math.max(...firstMs.map((ms) => ms ?? Infinity));
  return {
    ready: lastMs.every((ms) => ms !== null && ms > opened && ms >= duration / 2),
    completed: seats.map((s) => s.completed),
    firstMs,
    lastMs,
  };
}
