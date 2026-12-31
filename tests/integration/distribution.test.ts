import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { filterShaders } from '../../vite.config.ts';
import { checkIndexEntry, checkLock, checkMedia } from '../../tools/checks/check-source.ts';
import { assetAttribution, checkNotice, notices } from '../../tools/checks/notices.ts';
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
    assert.equal(all.split(license).length, 2, 'Expected one license for ' + name);
    assert.equal(browser.includes(license), name !== 'ws');
    assert.throws(() => checkNotice(all.replace(license, ''), all));
  }
  assert.ok(browser.includes(read('LICENSE').trim()));
  checkMedia();
  assert.throws(() => checkMedia(() => Buffer.from('unreviewed image')));
});

test('the inventory and offline page share one attribution without localized guides or navigation', () => {
  const { all, browser, lan } = notices();
  const english = read('assets/CREDITS.md');
  const chinese = read('assets/CREDITS.zh-CN.md');
  const credit = assetAttribution(english, chinese);
  // Reviewed against the asset names, creators, source URLs and CC0 notice.
  assert.equal(
    createHash('sha256').update(credit).digest('hex'),
    '35525be20c08ca5a0ddb9acfd9665afb97a77da39951ac7025037d10648c4893',
  );
  assert.ok(all.endsWith(lan + '\n\n' + credit + '\n'));
  for (const output of [all, browser]) {
    assert.doesNotMatch(output, /CREDITS(?:\.zh-CN)?\.md/);
    for (const guide of [english, chinese]) assert.ok(!output.includes(guide.split('\n---\n')[1]!.trim()));
    assert.ok(output.endsWith(credit + '\n'));
    for (const line of credit.split('\n').filter(Boolean)) assert.equal(output.split(line).length, 2);
  }
  assert.ok(!lan.includes(credit));
  for (const replacement of ['', credit + '\n\n' + credit])
    assert.throws(() => checkNotice(all.replace(credit, replacement), all), /License text mismatch/);
});

test('asset guides may differ in prose but must agree on complete credits', () => {
  const english = read('assets/CREDITS.md');
  const chinese = read('assets/CREDITS.zh-CN.md');
  const credit = assetAttribution(english, chinese);
  assert.equal(assetAttribution(english + '\nMore details.', chinese), credit);
  assert.throws(() => assetAttribution(english, chinese.replace('Rob Tuytel', '')), /differs/);
  assert.throws(() => assetAttribution(english.replace('CC0 1.0', ''), chinese), /Missing/);
  assert.throws(() => assetAttribution(english, chinese.replace('\n---\n', '')), /Missing/);
  assert.throws(() => assetAttribution(english.replace(/\n---\n[\s\S]*/, '\n---\n  '), chinese), /Missing/);
});

test('embedded licenses match independently reviewed originals and reach the correct distributions', () => {
  const { browser, lan, all } = notices();
  assert.ok(read('node_modules/three/src/extras/lib/earcut.js').includes('mapbox/earcut/tree/v3.0.2'));
  for (const [name, expected] of [
    ['earcut', 'efde38c4dce02982d5675a59eeebc3045d611b215ad5f7d50b30e3bcda9d227f'],
    ['geometric-tools', 'eb7f06316b1fdc0425d16168d53517e442cfcf7df8d886a7b6c392e34cc57348'],
    ['ltc', 'f66da1f6844009742b608aea4678915d3a41619c8d7a2fea8762c95b06d0032e'],
    ['filament', 'f39006c938e67b3ddde288ac3843f3d05418067495af5d19050c95258b445ac0'],
    ['eon', '54e0801bea15536fe47b319e523d19e047b4c6653b580d8913dfb2ea6b952c03'],
    ['async-limiter', '3dbf4fc5933d7a1b573aad96ad3152b48067e636f94ce7afacfbcbf8159141df'],
  ] as const) {
    const text = read('licenses/' + name + '.txt').trimEnd();
    assert.equal(createHash('sha256').update(text).digest('hex'), expected);
    assert.equal(all.split(text).length, 2, 'Expected one embedded license for ' + name);
    assert.equal(browser.includes(text), name !== 'async-limiter');
    assert.equal(lan.includes(text), name === 'async-limiter');
    for (const edited of [text.replace(/^[ ]*Copyright.*$/m, ''), text.slice(0, -20)]) {
      const target = name === 'async-limiter' ? lan : browser;
      for (const output of [all, target])
        assert.throws(() => checkNotice(output.replace(text, edited), output), /License text mismatch/);
    }
  }
});

test('upstream links stay confined to exact credit lines in their distributions', () => {
  for (const file of ['licenses/ltc.txt', 'licenses/filament.txt']) {
    const original = read(file);
    const lines = original.split('\n').filter((line) => line.includes('://'));
    assert.equal(lines.length, file.includes('ltc') ? 1 : 2);
    for (const line of lines) {
      for (const target of [
        file,
        'THIRD_PARTY.txt',
        'SunsetBay.html',
        'dist/server/index.js',
        'sunset-bay-worker-1.0.0.zip',
      ]) {
        checkText(target, original);
        for (const edited of [
          line + 'other',
          line + '?q=test',
          line.replace('://', '://other.'),
          'connect ' + line,
        ])
          assert.throws(() => checkText(target, original.replace(line, edited)), /external host/);
      }
      assert.throws(() => checkText('apps/game/main.ts', line), /external host/);
      assert.throws(() => checkText('RoomServer.mjs', line), /external host/);
    }
  }
});

test('shader filtering fails closed when upstream chunks move or repeat', () => {
  const upstream = read('node_modules/three/build/three.module.js');
  const output = filterShaders(upstream);
  for (const marker of ['dither_shift_RGB', 'agxDefaultContrastApprox', 'getIBLVolumeRefraction']) {
    assert.ok(upstream.includes(marker));
    assert.ok(!output.includes(marker));
    assert.throws(() => filterShaders(upstream.replace(marker, 'changed')), /Review Three.js/);
  }
  assert.throws(() => filterShaders(upstream + upstream), /Review Three.js/);
  for (const marker of ['LTC_Evaluate', 'D_Charlie', 'V_Neubelt', 'BRDF_EON'])
    assert.ok(output.includes(marker));
});
