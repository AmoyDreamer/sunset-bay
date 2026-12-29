import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import worker from '../../apps/worker/worker.ts';
import { database } from '../fixtures/room-db.ts';

const origins = ['https://game.test:8443', 'http://other.test:8081'];
const paths = [
  ['/favicon.ico', /^image\/(?:vnd\.microsoft\.icon|x-icon)(?:;|$)/i],
  ['/robots.txt', /^text\/plain(?:;|$)/i],
  ['/sitemap.xml', /^(?:application|text)\/xml(?:;|$)/i],
] as const;

function request(url: string, init?: RequestInit) {
  return worker.fetch(new Request(url, init), { DB: database() });
}

for (const [path, mime] of paths) {
  test(`GET ${path} has an explicit cache policy and the correct media type`, async () => {
    const response = await request('https://game.test' + path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', mime);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const policy = response.headers.get('cache-control') ?? '';
    assert.match(policy, /\b(?:no-store|no-cache|max-age=\d+)\b/i);
    if (path === '/favicon.ico') {
      const ttl = Number(policy.match(/\bmax-age=(\d+)/i)?.[1]);
      assert.ok(Number.isSafeInteger(ttl) && ttl > 0);
      assert.doesNotMatch(policy, /\b(?:no-store|immutable)\b/i);
    }
  });

  test(`HEAD ${path} matches GET metadata without sending a body`, async () => {
    const url = 'https://game.test' + path;
    const head = await request(url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    const get = await request(url);
    for (const key of ['content-type', 'cache-control', 'x-content-type-options']) {
      assert.equal(head.headers.get(key), get.headers.get(key));
    }
  });
}

test('the favicon contains an ICO directory pointing to an image', async () => {
  const icon = Buffer.from(await (await request('https://game.test/favicon.ico')).arrayBuffer());
  assert.ok(icon.length > 22);
  assert.equal(icon.readUInt16LE(0), 0);
  assert.equal(icon.readUInt16LE(2), 1);
  const count = icon.readUInt16LE(4);
  assert.ok(count > 0);
  const size = icon.readUInt32LE(14);
  const offset = icon.readUInt32LE(18);
  assert.ok(offset >= 6 + count * 16 && size > 24 && offset + size <= icon.length);
  const image = icon.subarray(offset, offset + size);
  const width = icon[6] || 256;
  const height = icon[7] || 256;
  if (image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    assert.equal(image.toString('ascii', 12, 16), 'IHDR');
    assert.equal(image.readUInt32BE(16), width);
    assert.equal(image.readUInt32BE(20), height);
    assert.ok(image.includes('IDAT'));
  } else {
    // In a bitmap icon the stored height includes the transparency mask.
    assert.ok(image.readUInt32LE(0) >= 40 && image.length > image.readUInt32LE(0));
    assert.equal(image.readInt32LE(4), width);
    assert.equal(image.readInt32LE(8), height * 2);
  }
});

for (const origin of origins) {
  test(`crawler files advertise only the canonical game on ${origin}`, async () => {
    const robots = await (await request(origin + '/robots.txt?preview=ignored')).text();
    assert.match(robots, /^User-agent:\s*\*\s*$/im);
    assert.equal(robots.match(/^Sitemap:\s*(\S+)\s*$/im)?.[1], origin + '/sitemap.xml');
    const sitemap = await (await request(origin + '/sitemap.xml?preview=ignored')).text();
    assert.match(
      sitemap,
      /<urlset\s[^>]*xmlns=["']https?:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9["']/,
    );
    assert.deepEqual(
      [...sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]),
      [origin + '/'],
    );
    assert.doesNotMatch(robots + sitemap, /preview|ignored/);
  });
}

test('unknown paths stay 404 without negative caching', async () => {
  for (const method of ['GET', 'HEAD']) {
    const response = await request('https://game.test/missing.html', { method });
    assert.equal(response.status, 404);
    assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/i);
  }
});

for (const [status, body, origin] of [
  [400, '[', 'https://game.test'],
  [403, '{}', 'https://other.test'],
  [413, 'x'.repeat(2201), 'https://game.test'],
] as const) {
  test(`room errors with status ${status} cannot be cached`, async () => {
    const response = await request('https://game.test/api/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body,
    });
    assert.equal(response.status, status);
    assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/i);
  });
}

test('the index and version endpoint identify one build regardless of query strings', async (t) => {
  const version = '1.0.0';
  const sha256 = 'ab'.repeat(32);
  vi.stubGlobal('GAME_HTML', '<head>game</head>');
  vi.stubGlobal('GAME_VERSION', version);
  vi.stubGlobal('GAME_SHA256', sha256);
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  for (const path of ['/', '/?v=1.0.1', '/index.html', '/version.json']) {
    for (const method of ['GET', 'HEAD']) {
      const res = await request('https://game.test' + path, { method });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('cdn-cache-control'), 'no-store');
      assert.deepEqual([...res.headers.keys()].filter((key) => key.startsWith('x-bay-')).sort(), [
        'x-bay-sha256',
        'x-bay-version',
      ]);
      assert.equal(res.headers.get('x-bay-version'), version);
      assert.equal(res.headers.get('x-bay-sha256'), sha256);
      if (method === 'HEAD') assert.equal(res.body, null);
      else if (path === '/version.json') assert.deepEqual(await res.json(), { version, sha256 });
      else assert.equal(await res.text(), '<head>game</head>');
    }
  }
});

test('no public-file fallback serves the game for another path or method', async () => {
  for (const path of ['/favicon.ico', '/robots.txt', '/sitemap.xml', '/version.json', '/', '/index.html']) {
    const res = await request('https://game.test' + path, { method: 'POST' });
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cdn-cache-control'), 'no-store');
  }
  assert.equal((await request('https://game.test/api/room')).status, 404);
});

test('sitemap escapes XML and ignores forwarding headers', async () => {
  const res = await request('https://a&b.test/sitemap.xml', {
    headers: { 'x-forwarded-host': 'wrong.test' },
  });
  assert.match(await res.text(), /<loc>https:\/\/a&amp;b.test\/<\/loc>/);
});
