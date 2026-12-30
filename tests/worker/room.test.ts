import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, expect, test } from 'vitest';
import worker, { handle } from '../../apps/worker/worker.ts';

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.MIGRATIONS);
});

test('D1 atomically admits five guests and rejects a stale ticket after departure', async () => {
  const created = await handle(env.DB, { t: 'join', name: '港口' }, 1000);
  const host = created.joined;
  if (!host) throw new Error('Host was not admitted');
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      handle(env.DB, { t: 'join', name: 'Crew ' + i, code: host.code }, 1001),
    ),
  );
  expect(results.filter((r) => r.joined)).toHaveLength(5);
  expect(results.filter((r) => r.error)).toHaveLength(1);
  const guests = results.flatMap((r) => (r.joined ? [r.joined] : []));
  const guest = guests[0]!;
  const sync = await handle(env.DB, { ...guest, t: 'sync' }, 1002);
  expect(sync.room?.players).toHaveLength(6);
  expect(JSON.stringify(sync)).not.toContain(host.token);
  await Promise.all([0, 1].map(() => handle(env.DB, { ...host, t: 'leave' }, 1003)));
  expect((await handle(env.DB, { ...host, t: 'sync' }, 1004)).expired).toBe(true);
  const next = await handle(env.DB, { ...guest, t: 'sync' }, 1005);
  expect(next.room?.players).toHaveLength(5);
  expect(next.room?.host).not.toBe(host.id);
});

test('D1 keeps a stalled host through the grace period and rotates it exactly once on a longer gap', async () => {
  const host = (await handle(env.DB, { t: 'join', name: 'Host' }, 100)).joined!;
  const guest = (await handle(env.DB, { t: 'join', name: 'Guest', code: host.code }, 200)).joined!;
  const sync = (who: typeof host, time: number) =>
    handle(env.DB, { ...who, t: 'sync', mainThread: true }, time);
  await sync(host, 300);
  await sync(guest, 5100);
  expect((await sync(guest, 9300)).room?.host).toBe(host.id);
  expect((await sync(host, 9301)).room?.host).toBe(host.id);
  await sync(guest, 14999);
  const stalled = (await sync(guest, 20354)).room!;
  expect(stalled.host).toBe(host.id);
  expect(stalled.players.every((p) => p.online)).toBe(true);
  expect((await sync(guest, 22300)).room?.host).toBe(host.id);
  expect((await sync(guest, 22301)).room?.host).toBe(guest.id);
  await Promise.all([sync(host, 22302), sync(host, 22303)]);
  const room = (await sync(guest, 22304)).room!;
  expect(room.host).toBe(guest.id);
  expect(room.players.map((p) => p.id)).toEqual([guest.id, host.id]);
});

test('workerd accepts UTF-8 names and rejects corrupt request bytes before admission', async () => {
  const post = (body: Uint8Array) =>
    worker.fetch(
      new Request('https://game.test/api/room', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      }),
      env,
    );
  const bytes = new TextEncoder().encode(JSON.stringify({ t: 'join', name: '北岬' }));
  const ok = await post(bytes);
  expect(ok.status).toBe(200);
  const reply = await ok.json<{ room: { players: { name: string }[] } }>();
  expect(reply.room.players[0]?.name).toBe('北岬');
  bytes[bytes.findIndex((b) => b > 127)] = 255;
  const invalid = await post(bytes);
  expect(invalid.status).toBe(400);
  expect(await invalid.text()).toBe('');
});
