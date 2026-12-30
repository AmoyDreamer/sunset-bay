// Run after npm run build && npm run cloud. Only the packaged LAN server
// opens a socket. Worker requests run in-process against the real migrations.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { checkLan } from './check-lan.ts';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { checkWorker } from './check-worker.ts';
import { checkRollout } from './check-rollout.ts';
import { hostedPage } from '../build/hosted.ts';
import { checkNotice, notices } from '../checks/notices.ts';

const file = (name: string) => new URL('../../' + name, import.meta.url);
const controller = new AbortController();
const { signal } = controller;

async function checkOffline() {
  const html = await readFile(file('SunsetBay.html'), 'utf8');
  const { version } = JSON.parse(await readFile(file('package.json'), 'utf8'));
  assert.equal(html.match(/data-version="([^"]+)"/)?.[1], version, 'Menu must show the full release version');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 2, 'Expected an inline game and a license block');
  const [game, licenses] = scripts;
  assert.ok(game && licenses);
  assert.ok(!game[1]!.trim() && game[2]!.includes('requestAnimationFrame'), 'Missing inline game');
  new Script(game[2]!, { filename: 'SunsetBay.html' });
  assert.ok(licenses[1]!.includes('third-party-licenses') && licenses[2]!.includes('@fontsource/'));
  checkNotice(licenses[2]!, notices().browser);
  for (const name of ['earcut', 'geometric-tools', 'ltc', 'filament', 'eon']) {
    const notice = (await readFile(file('licenses/' + name + '.txt'), 'utf8')).trimEnd();
    assert.ok(licenses[2]!.includes(notice), 'Missing embedded license for ' + name);
  }
  for (const symbol of ['distanceSqToSegment', 'LTC_Evaluate', 'D_Charlie', 'V_Neubelt', 'BRDF_EON'])
    assert.ok(game[2]!.includes(symbol), 'Review the origin of the bundled Three.js code: ' + symbol);
  const server = await readFile(file('RoomServer.mjs'), 'utf8');
  for (const path of ['LICENSE', 'node_modules/ws/LICENSE', 'licenses/async-limiter.txt']) {
    assert.ok(server.includes((await readFile(file(path), 'utf8')).trim()), 'Missing server license');
  }
  const page = html.slice(0, game.index);
  assert.ok(!page.includes('name="bay-live"'), 'Offline package selected cloud mode');
  assert.ok(page.includes('<canvas id="world"'), 'Missing game canvas');
  assert.ok(!/<(?:link|img|source)\b[^>]*\b(?:href|src)=["'](?!data:)/i.test(page), 'External asset');
  assert.ok(!/url\((?!["']?(?:data:|#))/i.test(page), 'External CSS dependency');
  const fonts = [...page.matchAll(/url\(data:font\/woff2;base64,([\w+/=]+)\)/g)];
  assert.equal(fonts.length, 1, 'Expected one embedded instrument font');
  assert.ok(
    fonts[0]![1] ===
      (await readFile(
        file('node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2'),
        'base64',
      )),
    'Unexpected font bytes',
  );
  for (const [, encoded] of fonts) {
    const font = Buffer.from(encoded!, 'base64');
    assert.equal(font.toString('ascii', 0, 4), 'wOF2');
    assert.equal(font.readUInt32BE(8), font.length, 'Truncated font');
  }
  for (const name of ['sky', 'road']) {
    const jpeg = await readFile(file('assets/' + name + '.jpg'), 'base64');
    assert.ok(game[2]!.includes('data:image/jpeg;base64,' + jpeg), 'Missing texture ' + name);
  }
  console.log('✓ Offline game script, canvas, fonts, textures and licenses');
  return html;
}

const timeout = setTimeout(() => controller.abort(), 8000);
try {
  const html = await checkOffline();
  await checkLan(html, signal);
  signal.throwIfAborted();
  const hosted = checkWorker(html).then(async ({ origin, version, request }) => {
    const result = await checkRollout(origin, hostedPage(html, version), {
      probe: (url, init) => request(url.slice(origin.length), init),
      wait: async () => {},
    });
    assert.deepEqual(result, { ready: true, rounds: 3 });
    console.log('✓ Three consistent local rounds across all hosted entry points and auxiliary files');
  });
  await Promise.race([hosted, once(signal, 'abort').then(() => signal.throwIfAborted())]);
} catch (error) {
  console.error('Smoke check failed.');
  if (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ERR_MODULE_NOT_FOUND')
  ) {
    console.error('Run npm run build && npm run cloud first.');
  }
  console.error(signal.aborted ? 'Timed out after 8 seconds' : error);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
