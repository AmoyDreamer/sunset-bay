type Message = { t: string; [field: string]: unknown };
type Ticket = { code: string; token: string; id: string };
// This file also runs inside the Worker ZIP, with only Node.js and the supplied migrations.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { database } from '../../tests/fixtures/room-db.ts';

export async function checkWorker(html?: string) {
  const { default: worker } = await import(new URL('../../dist/server/index.js', import.meta.url).href);
  const env = { DB: database() };
  const origin = 'https://game.test:8443';
  const request = (path: string, init?: RequestInit) => worker.fetch(new Request(origin + path, init), env);
  const page = await request('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  const marker = '<meta name="bay-live" content="1">';
  const content: string = await page.text();
  assert.ok(content.includes(marker) && content.includes('third-party-licenses'), 'Missing hosted game');
  if (html !== undefined)
    assert.ok(content === html.replace('<head>', '<head>' + marker), 'Stale Worker HTML');
  const version = content.match(/data-version="(\d+\.\d+\.\d+)"/)?.[1];
  assert.ok(version, 'Missing release version');
  const sha256 = createHash('sha256').update(content.replace(marker, '')).digest('hex');
  for (const path of ['/', '/index.html', '/?v=' + version, '/version.json']) {
    for (const method of ['GET', 'HEAD']) {
      const res = await request(path, { method });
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
      else assert.ok((await res.text()) === content, 'Mismatched game entry point');
    }
  }
  const icon = await request('/favicon.ico');
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/vnd.microsoft.icon');
  assert.equal(Buffer.from(await icon.arrayBuffer()).readUInt16LE(2), 1);
  assert.ok((await (await request('/robots.txt')).text()).includes('Sitemap: ' + origin + '/sitemap.xml'));
  assert.ok((await (await request('/sitemap.xml')).text()).includes('<loc>' + origin + '/</loc>'));
  assert.equal(
    (
      await request('/api/room', {
        method: 'POST',
        headers: { Origin: 'https://other.test', 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).status,
    403,
  );

  async function post(packet: Message) {
    const response = await request('/api/room', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Bay': '5' },
      body: JSON.stringify(packet),
    });
    assert.equal(response.status, 200, 'Worker request failed on ' + packet.t);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    if (body.error) throw new Error('Worker rejected ' + packet.t);
    return body;
  }
  const { joined: host } = await post({ t: 'join', code: '', name: '房主' });
  const { joined: guest } = await post({ t: 'join', code: host.code, name: '车友' });
  const room = async ({ code, token }: Ticket, msg: Message) => (await post({ code, token, ...msg })).room;
  await room(guest, { t: 'ready', value: true });
  let { team } = await room(host, { t: 'team', op: 'start', kind: 'relay' });
  assert.equal(team.kind, 'relay');
  // Alternate independent player sessions, then read the final result back
  // from the other session to ensure the worker persisted it in D1.
  for (const [index, z] of [-450, -270, -45, 225, 495].entries()) {
    const driver = index % 2 ? guest : host;
    const car = { x: -1350, z, yaw: Math.PI };
    const next = await room(driver, {
      t: 'team',
      op: 'gate',
      run: team.id,
      rev: team.rev,
      index,
      p: { ...car, speed: 24, foot: false, inside: null, model: 0, paint: 0, car },
    });
    team = next.team;
    assert.equal(team.gate, index + 1);
    assert.equal(team.last, driver.id);
  }
  assert.equal(team.chapter, 6);
  assert.ok(team.elapsed > 0);
  assert.deepEqual((await room(guest, { t: 'sync' })).team, team);
  for (const { token, code } of [guest, host]) {
    assert.ok((await post({ t: 'leave', token, code })).left);
  }
  console.log('✓ Packaged Worker, local SQLite migrations, same origin, five-gate relay and exits');
  return { origin, version, request };
}

// Node 24.0 and 24.1 lack import.meta.main. Resolve symlinks like the ESM loader.
const entry = process.argv[1];
if (entry && existsSync(entry) && realpathSync(entry) === import.meta.filename) {
  const expected = process.argv.includes('--compare-html') ? readFileSync(0, 'utf8') : undefined;
  await checkWorker(expected);
}
