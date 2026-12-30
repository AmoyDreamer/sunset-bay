import type { TestContext } from 'vitest';
import { transformSync } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, vi } from 'vitest';
import { runInNewContext } from 'node:vm';

const script = transformSync(
  readFileSync(new URL('../../apps/game/workers/presence-worker.ts', import.meta.url), 'utf8'),
  { loader: 'ts', target: 'es2020' },
).code;

function start(ctx: TestContext, fetch: (url: string, options: RequestInit) => Promise<unknown>) {
  let now = 0;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  ctx.onTestFinished(() => {
    vi.useRealTimers();
  });
  const self = {} as { onmessage: (event: { data: unknown }) => void };
  runInNewContext(script, {
    self,
    performance: { now: () => now },
    setTimeout,
    clearTimeout,
    AbortSignal,
    fetch,
  });
  self.onmessage({ data: { origin: 'https://game.invalid', code: 'ABCDEF', token: 'guest' } });
  return {
    active: () => self.onmessage({ data: null }),
    async advance(ms: number) {
      now += ms;
      vi.advanceTimersByTime(ms);
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test('no standby traffic during play and at most five presence writes per stall', async (ctx) => {
  const requests: { url: string; options: RequestInit }[] = [];
  const { active, advance } = start(ctx, async (url: string, options: RequestInit) =>
    requests.push({ url, options }),
  );
  for (let i = 0; i < 50; i++) {
    await advance(600);
    active();
  }
  await advance(2399);
  assert.equal(requests.length, 0);
  await advance(1);
  assert.equal(requests.length, 1);
  for (let i = 0; i < 15; i++) await advance(2400);
  assert.equal(requests.length, 5);
  for (const { url, options } of requests) {
    assert.equal(url, 'https://game.invalid/api/room');
    assert.equal(options.redirect, 'error');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'origin');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(JSON.parse(String(options.body)), {
      t: 'sync',
      presence: true,
      code: 'ABCDEF',
      token: 'guest',
    });
  }
  active();
  await advance(2400);
  assert.equal(requests.length, 6);
});

test('pending pulses never overlap and a failed request does not start a retry loop', async (ctx) => {
  let calls = 0;
  const pending = Promise.withResolvers();
  const { advance } = start(ctx, () => {
    calls++;
    return pending.promise;
  });
  await advance(2400);
  await advance(2400);
  assert.equal(calls, 1);
  pending.reject(new Error('unreachable'));
  await advance(100);
  assert.equal(calls, 1);
  await advance(2300);
  assert.equal(calls, 2);
  await advance(14000);
  assert.equal(calls, 2);
});
