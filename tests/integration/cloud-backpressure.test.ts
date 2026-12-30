import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { cloudRoom } from '../../apps/game/network/internet.ts';
import { sampleState } from '../fixtures/network.ts';

// The low-latency case simulates two simultaneous losses.
// On a long link, a single outstanding request cannot sustain the recovery rate.
for (const [rtt, onset, firstGuest = 0] of [
  [120, 0],
  [540, 0],
  [540, 8000],
  [800, 0, 5500],
] as const) {
  test(`six players, two limited links at ${onset} ms, ${rtt} ms RTT, first guest at ${firstGuest} ms`, async (ctx) => {
    vi.useFakeTimers({
      toFake: ['performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    ctx.onTestFinished(() => {
      vi.useRealTimers();
    });
    const recovery = 50000;
    const players = Array.from({ length: 6 }, (_, index) => ({ id: String(index), online: true }));
    const limitedLink = (index: number) => index === 0 || index === 5;
    const joinAt = (index: number) =>
      index === 0 ? 0 : firstGuest && index > 1 ? firstGuest + 6000 : firstGuest;
    const seats = players.map(() => ({
      next: 0,
      last: 0,
      longestGap: 0,
      oldest: 0,
      recovered: 0,
      joins: 0,
      timeouts: 0,
      steady: 0,
    }));
    const losses: { id: string; at: number }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, { body, signal } = {}) => {
      const { t, name, token, p, presence } = JSON.parse(String(body));
      const id = token ?? name;
      const seat = seats[Number(id)]!;
      const now = performance.now();
      let served = now;
      if (t === 'sync' && !presence) {
        // A request already on the wire occupies its slot even if the page gives up on the reply.
        served = Math.max(now, seat.next);
        seat.next = served + (limitedLink(Number(id)) && now >= onset && now < recovery ? 1250 : 0);
        if (now >= 30000 && now < recovery) seat.oldest = Math.max(seat.oldest, served - p.stamp);
      }
      await new Promise<void>((resolve, reject) => {
        setTimeout(resolve, served - now + rtt);
        signal!.addEventListener(
          'abort',
          () => {
            seat.timeouts++;
            reject(signal!.reason);
          },
          { once: true },
        );
      });
      return Response.json({
        joined: t === 'join' ? { t: 'joined', code: 'ABCDEF', id, token: id } : undefined,
        room: {
          t: 'room',
          players: players.filter((_, index) => joinAt(index) <= served),
          time: served,
          team: !firstGuest || served >= firstGuest + 9500 ? { chapter: 0, gate: 0, rev: 1 } : null,
        },
      });
    });
    const clients: ReturnType<typeof cloudRoom>[] = [];
    function connect({ id }: { id: string }, index: number) {
      const seat = seats[index]!;
      seat.last = performance.now();
      clients.push(
        cloudRoom(
          { t: 'join', code: 'ABCDEF', name: id },
          (msg) => {
            if (msg.t === 'joined') seat.joins++;
            if (msg.t !== 'room') return;
            const now = performance.now();
            seat.longestGap = Math.max(seat.longestGap, now - seat.last);
            seat.last = now;
            if (now >= 30000 && now < recovery) seat.steady++;
            if (now >= recovery + 10000) seat.recovered++;
          },
          () => losses.push({ id, at: performance.now() }),
        ),
      );
    }
    players.forEach((player, index) => {
      if (joinAt(index)) setTimeout(() => connect(player, index), joinAt(index));
      else connect(player, index);
    });
    const motion = setInterval(() => {
      const p = sampleState({ stamp: performance.now(), speed: 12 });
      for (const client of clients) client.send({ t: 'move', follower: false, p });
    }, 20);
    ctx.onTestFinished(() => {
      clearInterval(motion);
      clients.forEach((client) => client.close());
    });
    await vi.advanceTimersByTimeAsync(recovery + 15000);
    assert.deepEqual(losses, []);
    for (const [index, seat] of seats.entries()) {
      // A sudden drop can strand requests already in flight. It must not
      // create a self-sustaining queue or affect the other four players.
      const limited = limitedLink(index);
      assert.ok(seat.timeouts <= (limited && onset ? 2 : 0), 'repeated movement timeouts');
      assert.ok(seat.steady >= (limited ? 14 : 100), 'keep delivering updates during congestion');
      assert.equal(seat.joins, 1);
      assert.ok(seat.longestGap < 7800, 'keep updating before the server marks a player offline');
      assert.ok(seat.oldest < 2500, 'avoid queuing two service intervals of obsolete movement');
      assert.ok(seat.recovered >= 25, 'resume at least five updates per second on a healthy link');
    }
  });
}
