import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { checkIndexEntry, checkLock, checkMedia } from '../../tools/checks/check-source.ts';
import { checkNotice, notices } from '../../tools/checks/notices.ts';
import { checkText } from '../../tools/checks/check-deployment.ts';

const read = (name: string) => readFileSync(new URL('../../' + name, import.meta.url), 'utf8');

test('force-added local configuration, binary payloads and links cannot enter a public snapshot', () => {
  for (const name of [
    '.env',
    'nested/.env.production',
    '.dev.vars',
    'tmp/server.key',
    '.openai/hosting.json',
    'data.sqlite-wal',
    'dump.sql.gz',
    'secret.pfx',
    'public/room.zip',
    'docs/new.jpg',
    'local/.npmrc',
    '.wrangler/state.json',
    'logs/room.log',
    'id_ed25519',
    'artifacts/dump.js',
    'artifacts/dump.ts',
    'secret.local.mts',
    'unknown.tsx',
    'dist/debug.js',
    'machine.local.json',
    'settings.local/config.json',
    'local/.vscode/settings.json',
    'coverage/coverage-final.json',
    'test-results/details.json',
    'playwright-report/index.html',
    'wrangler.json',
    'SunsetBay.html',
    'RoomServer.mjs',
  ])
    assert.throws(() => checkIndexEntry('100644', name), /review/);
  for (const mode of ['120000', '160000']) assert.throws(() => checkIndexEntry(mode, 'src/other.js'));
  for (const path of [
    'src/entry.ts',
    'tools/verify.mts',
    '.env.example',
    '.github/workflows/ci.yml',
    'assets/road.jpg',
    'LICENSE',
  ])
    checkIndexEntry('100644', path);
});

test('credentials on a reviewed host are rejected without echoing the input', () => {
  const marker = 'redaction-probe';
  for (const value of ['https://user:' + marker + '@github.com/repo', '//' + marker + '@example.org/path']) {
    assert.throws(
      () => checkText('guide', value),
      (e) => e instanceof Error && e.message.startsWith('guide:1:') && !e.message.includes(marker),
    );
  }
});

test('only pinned registry tarballs and reviewed runtime licenses pass the dependency check', () => {
  const lock = JSON.parse(read('package-lock.json'));
  checkLock(lock);
  for (const change of [
    { integrity: '' },
    { resolved: 'https://registry.npmjs.org.example.org/ws.tgz' },
    { resolved: 'https://example.org' + '@registry.npmjs.org/ws.tgz' },
    { license: 'UNLICENSED' },
    { resolved: 'file:local.tgz' },
    { resolved: lock.packages['node_modules/three'].resolved },
    { resolved: 'https://registry.npmjs.org/ws/-/ws-0.0.1.tgz' },
    { hasInstallScript: true },
    { dev: true },
  ]) {
    const copy = structuredClone(lock);
    Object.assign(copy.packages['node_modules/ws'], change);
    assert.throws(() => checkLock(copy));
  }
  lock.packages['node_modules/extra'] = lock.packages['node_modules/ws'];
  assert.throws(() => checkLock(lock));
  lock.packages['node_modules/extra'] = {
    ...lock.packages['node_modules/ws'],
    dev: true,
    license: 'UNKNOWN',
  };
  assert.throws(() => checkLock(lock));
});

test('notice checks cover full license text, the reviewed media and the exact distributed font', () => {
  const { browser, all } = notices();
  checkNotice(read('THIRD_PARTY.txt'), all);
  for (const name of ['three', '@fontsource/barlow-condensed', 'ws']) {
    const license = read('node_modules/' + name + '/LICENSE').trim();
    assert.ok(all.includes(license));
    assert.equal(browser.includes(license), name !== 'ws');
    assert.throws(() => checkNotice(all.replace(license, ''), all));
  }
  assert.ok(browser.includes(read('LICENSE').trim()));
  assert.ok(all.includes(read('assets/CREDITS.md').trim()));
  assert.ok(all.includes(read('assets/CREDITS.zh-CN.md').trim()));
  for (const name of ['Sergej Majboroda', 'Jarod Guest', 'Rob Tuytel', 'CC0 1.0'])
    assert.ok(browser.includes(name));
  checkMedia();
  assert.throws(() => checkMedia(() => Buffer.from('unreviewed image')));
});

test('embedded licenses match independently reviewed originals and reach the correct distributions', () => {
  const { browser, lan, all } = notices();
  assert.ok(read('node_modules/three/src/extras/lib/earcut.js').includes('mapbox/earcut/tree/v3.0.2'));
  for (const [name, expected] of [
    ['earcut', 'efde38c4dce02982d5675a59eeebc3045d611b215ad5f7d50b30e3bcda9d227f'],
    ['async-limiter', '3dbf4fc5933d7a1b573aad96ad3152b48067e636f94ce7afacfbcbf8159141df'],
  ] as const) {
    const text = read('licenses/' + name + '.txt').trimEnd();
    assert.equal(createHash('sha256').update(text).digest('hex'), expected);
    assert.ok(all.includes(text), 'Missing embedded license for ' + name);
    assert.equal(browser.includes(text), name === 'earcut');
    assert.equal(lan.includes(text), name === 'async-limiter');
    for (const edited of [text.replace(/^Copyright.*$/m, ''), text.slice(0, -20)])
      assert.throws(() => checkNotice(all.replace(text, edited), all), /License text mismatch/);
  }
});
