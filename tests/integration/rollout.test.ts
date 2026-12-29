import assert from 'node:assert/strict';
import { test } from 'vitest';
import { hostedPage } from '../../tools/build/hosted.ts';
import { favicon } from '../../apps/worker/favicon.ts';
import { checkRollout, parseOrigin, type Probe } from '../../tools/release/check-rollout.ts';

const origin = 'https://game.test:8443';
const html = '<head></head><body data-version="1.0.1">hello</body></html>\n';
const build = hostedPage(html, '1.0.1');
const stale = hostedPage(html.replace('hello', 'stale'), '1.0.1');
const old = hostedPage(html.replace('1.0.1', '1.0.0'), '1.0.0');

test('a mismatched build or already hosted input stops the Worker build', () => {
  for (const version of ['v1.0.1', '1.00.1', '1.0.2', '1.0']) assert.throws(() => hostedPage(html, version));
  assert.throws(() => hostedPage(build.content, '1.0.1'));
  assert.throws(() => hostedPage(html + html, '1.0.1'));
  assert.notEqual(build.release.sha256, stale.release.sha256);
});

test('operator input is a bare HTTPS origin and rejected values stay private', () => {
  assert.equal(parseOrigin(origin + '/\n'), origin);
  for (const value of [
    '',
    'http://game.test',
    'https://' + 'private@game.test',
    origin + '/private/..',
    origin + '#private',
    origin + '?private',
    origin + '\nhttps://private.test',
    'private',
  ]) {
    assert.throws(
      () => parseOrigin(value),
      (e) => e instanceof Error && !e.message.includes('private'),
    );
  }
});

function reply(path: string, page = build) {
  const headers = {
    'cache-control': 'no-store',
    'x-bay-version': page.release.version,
    'x-bay-sha256': page.release.sha256,
  };
  if (path === '/version.json') return Response.json(page.release, { headers });
  if (path === '/favicon.ico')
    return new Response(favicon(), {
      headers: { 'content-type': 'image/vnd.microsoft.icon', 'cache-control': 'public, max-age=86400' },
    });
  if (path === '/robots.txt')
    return new Response('User-agent: *\nSitemap: ' + origin + '/sitemap.xml\n', { headers });
  if (path === '/sitemap.xml')
    return new Response('<urlset><url><loc>' + origin + '/</loc></url></urlset>', {
      headers: { ...headers, 'content-type': 'application/xml' },
    });
  return new Response(page.content, { headers: { ...headers, 'content-type': 'text/html' } });
}

async function run(
  respond: (path: string, round: number, head: boolean) => Response,
  allowHostScripts = false,
) {
  let round = 0;
  const paths = new Set<string>();
  const heads: string[] = [];
  const probe: Probe = async (url, init) => {
    assert.equal(new URL(url).origin, origin);
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal);
    const path = url.slice(origin.length);
    if (path === '/version.json') round++;
    paths.add(path);
    const head = init.method === 'HEAD';
    const response = respond(path, round, head);
    if (!head) return response;
    heads.push(path);
    return new Response(null, { status: response.status, headers: response.headers });
  };
  const waits: number[] = [];
  const result = await checkRollout(origin, build, {
    probe,
    wait: async (ms) => {
      waits.push(ms);
    },
    allowHostScripts,
  });
  assert.equal(waits.length, round - 1);
  assert.ok(waits.every((ms) => ms >= 30000));
  return { ...result, round, paths, heads };
}

test('alternating old entry points and a regression reset the consecutive pass count', async () => {
  const result = await run((path, round) => {
    if (round === 1 && path === '/index.html') return reply(path, old);
    if (round === 2 && path === '/') return reply(path, old);
    if (round === 4 && path === '/?v=1.0.1') return reply(path, stale);
    return reply(path);
  });
  assert.equal(result.ready, true);
  assert.equal(result.round, 7);
  assert.equal(result.paths.size, 7);
});

test('timeout, old manifest, incorrect cache policy and missing auxiliary files fail closed', async () => {
  for (const path of [
    '/version.json',
    '/',
    '/index.html',
    '/?v=1.0.1',
    '/favicon.ico',
    '/sitemap.xml',
    '/robots.txt',
    'timeout',
  ]) {
    const result = await run((key) => {
      if (path === 'timeout') throw new Error('private');
      if (path !== key) return reply(key);
      if (path === '/version.json') return reply(key, old);
      if (path === '/') {
        const response = reply(key);
        response.headers.set('cache-control', 'public, max-age=3600');
        return response;
      }
      if (path === '/index.html') return reply(key, { ...build, content: stale.content });
      return new Response(null, { status: 404 });
    });
    assert.equal(result.ready, false);
    assert.ok(result.round > 2 && result.round <= 8);
    assert.doesNotMatch(JSON.stringify(result), /private|game\.test/);
  }
});

test('only explicit opt-in tolerates a bounded hosting script before the body closes', async () => {
  for (const extra of [
    '<script src="/metrics.js"></script>',
    '<div>other game</div>',
    '<script>' + 'x'.repeat(8192) + '</script>',
  ]) {
    const modified = { ...build, content: build.content.replace('</body>', extra + '</body>') };
    assert.equal((await run((path) => reply(path, modified))).ready, false);
    assert.equal((await run((path) => reply(path, modified), true)).ready, extra.includes('metrics'));
  }
});

test('a complete sample needs three rounds, and corrupted auxiliary files block acceptance', async () => {
  assert.equal((await run((path) => reply(path))).round, 3);
  for (const path of ['/robots.txt', '/sitemap.xml', '/favicon.ico', '/version.json']) {
    const result = await run((key) => {
      const original = reply(key);
      if (key !== path) return original;
      const body =
        path === '/favicon.ico'
          ? new Uint8Array([0, 0, 1, 0, 1, 0])
          : path === '/version.json'
            ? JSON.stringify(old.release)
            : 'not a site map';
      return new Response(body, { headers: original.headers });
    });
    assert.equal(result.ready, false);
  }
});

test('both uncached HEADs must match every round before a rollout is ready', async () => {
  const healthy = await run((path) => reply(path));
  assert.deepEqual(healthy.heads, ['/', '/index.html', '/', '/index.html', '/', '/index.html']);
  for (const alias of ['/', '/index.html']) {
    const staleHead = await run((path, round, head) =>
      reply(path, head && path === alias && round === 3 ? old : build),
    );
    assert.equal(staleHead.ready, true);
    assert.equal(staleHead.round, 6);
    const incomplete = await run((path, _round, head) => {
      const response = reply(path);
      if (head && path === alias) response.headers.delete('x-bay-sha256');
      return response;
    });
    assert.equal(incomplete.ready, false);
  }
});

test('the rollout manifest must contain exactly the release number and standalone digest', async () => {
  const result = await run((path) => {
    const response = reply(path);
    return path === '/version.json'
      ? Response.json({ ...build.release, extra: true }, { headers: response.headers })
      : response;
  });
  assert.equal(result.ready, false);
});
