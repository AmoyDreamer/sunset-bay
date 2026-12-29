import assert from 'node:assert/strict';
import { test } from 'vitest';
import { checkForUpdate } from '../../apps/game/ui/updates.ts';

const current = '1.0.9';
const target = { version: '1.0.10', sha256: '3a'.repeat(32) };
function headers(version = target.version) {
  return { 'x-bay-version': version, 'x-bay-sha256': target.sha256, 'cache-control': 'no-store' };
}

test('a newer numeric version needs matching uncached HEADs on both aliases', async () => {
  const urls: string[] = [];
  const result = await checkForUpdate(current, async (url, init) => {
    urls.push(String(url));
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.mode, 'same-origin');
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.referrerPolicy, 'no-referrer');
    assert.ok(init?.signal);
    if (url === '/version.json') return Response.json(target, { headers: headers() });
    assert.equal(init?.method, 'HEAD');
    return new Response(null, { headers: headers() });
  });
  assert.deepEqual(urls.sort(), ['/', '/index.html', '/version.json']);
  assert.equal(result, '1.0.10');
});

test('malformed manifests, older releases, outages and partial rollouts never suggest refreshing', async () => {
  for (const version of ['1.0.0', '1.0.8', '1.00.10', '1.0', '1.0.11-rc1', '1.0.12<script>']) {
    assert.equal(
      await checkForUpdate(current, async () =>
        Response.json({ ...target, version }, { headers: headers(version) }),
      ),
      null,
    );
  }
  for (const response of [
    () => {
      throw new Error('offline');
    },
    () => new Response('<html>not found</html>'),
    () => Response.json(target, { headers: headers(), status: 503 }),
    () => Response.json({ ...target, sha256: 'bad' }, { headers: headers() }),
    () => Response.json({ ...target, extra: true }, { headers: headers() }),
    () => Response.json(target, { headers: headers(current) }),
    () => Response.json(target, { headers: { ...headers(), 'cache-control': 'public' } }),
  ]) {
    assert.equal(await checkForUpdate(current, async () => response()), null);
  }
  for (const stale of ['/', '/index.html']) {
    assert.equal(
      await checkForUpdate(current, async (url) =>
        url === '/version.json'
          ? Response.json(target, { headers: headers() })
          : new Response(null, {
              headers: { ...headers(), 'x-bay-sha256': url === stale ? 'cc'.repeat(32) : target.sha256 },
            }),
      ),
      null,
    );
  }
});

test('the current version only needs one small request', async () => {
  let calls = 0;
  assert.equal(
    await checkForUpdate(target.version, async () => {
      calls++;
      return Response.json(target, { headers: headers() });
    }),
    target.version,
  );
  assert.equal(calls, 1);
});

test('major, minor and patch increases work with one manifest format', async () => {
  for (const [installed, version] of [
    ['1.0.0', '1.0.1'],
    ['1.0.99', '1.1.0'],
    ['1.99.99', '2.0.1'],
  ] as const) {
    const result = await checkForUpdate(installed, async (path) =>
      path === '/version.json'
        ? Response.json({ version, sha256: target.sha256 }, { headers: headers(version) })
        : new Response(null, { headers: headers(version) }),
    );
    assert.equal(result, version);
    assert.equal(
      await checkForUpdate(version, async () =>
        Response.json({ version: installed, sha256: target.sha256 }, { headers: headers(installed) }),
      ),
      null,
    );
  }
});

test('both entry points must confirm the version, digest and cache policy', async () => {
  for (const path of ['/', '/index.html']) {
    for (const key of Object.keys(headers())) {
      assert.equal(
        await checkForUpdate(current, async (url) => {
          const h = new Headers(headers());
          if (url === path) h.delete(key);
          return url === '/version.json'
            ? Response.json(target, { headers: h })
            : new Response(null, { headers: h });
        }),
        null,
      );
    }
  }
});
