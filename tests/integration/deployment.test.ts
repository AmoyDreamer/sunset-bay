import { test } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkText, checkSources, checkRelease } from '../../tools/checks/check-deployment.ts';

test('clients never offer a fixed game server in the lobby', () => {
  const lobby = readFileSync(new URL('../../apps/game/network/network.ts', import.meta.url), 'utf8');
  assert.ok(!/href\s*=\s*["'](?:https?:)?\/\//i.test(lobby), 'Found a fixed lobby destination');
});

const host = ['private', 'game', 'site'].join('.');

test('deployment checks reject fixed destinations without echoing addresses or content', () => {
  for (const url of [
    'https://' + host + '/#online',
    'wss://' + host + ':8443/ws',
    '//' + host + '/api/room',
    host.toUpperCase(),
    'https://' + host.replaceAll('.', '\\u002e'),
    'https://github.com.' + host,
    'https://github.com' + '@' + host,
    'https://' + ['game', 'outside', 'xyz'].join('.'),
  ]) {
    assert.throws(
      () => checkText('doc.md', 'welcome\n' + url + '?hidden=secret'),
      (e) =>
        e instanceof Error &&
        e.message.startsWith('doc.md:2:') &&
        !e.message.includes('secret') &&
        !e.message.toLowerCase().includes(host),
    );
  }
});

test('encoded destinations, IPv6, URL tokens and local home paths are rejected without disclosure', () => {
  const label = 'redaction-probe';
  const uri = 'https://' + [label, 'abc', 'xyz'].join('.');
  for (const value of [
    encodeURIComponent(uri),
    uri.replaceAll('/', '\\u002f'),
    'https://' + '[2001:db8::5]/' + label,
    'https://github.com/user/project?access_token=' + label,
    ['', 'Users', label, 'files'].join('/'),
    ['C:', 'Users', label, 'files'].join('\\'),
  ]) {
    assert.throws(
      () => checkText('guide', value),
      (e) => e instanceof Error && e.message.startsWith('guide:1:') && !e.message.includes(label),
    );
  }
});

test('unreviewed email is redacted while the exact upstream copyright survives', () => {
  checkText('example', 'docs@example.org');
  for (const file of ['node_modules/ws/LICENSE', 'licenses/async-limiter.txt']) {
    const license = readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
    checkText(file, license);
    checkText('THIRD_PARTY.txt', license);
    checkText('RoomServer.mjs', license);
    checkText('sunset-bay-1.0.0.zip', license);
    assert.throws(() => checkText('guide', license), /unreviewed email address/);
    const author = license.split('\n').find((line) => line.includes('@'));
    for (const line of [author!.replace(/20\d\d/, '2000'), author!.split('<')[1]!.split('>')[0]!]) {
      assert.throws(
        () => checkText('THIRD_PARTY.txt', line),
        (e) => e instanceof Error && e.message === 'THIRD_PARTY.txt:1: unreviewed email address',
      );
    }
  }
});

test('local play, reserved test domains, relative requests and license links remain valid', () => {
  checkText(
    'demo',
    [
      'ws://127.0.0.1:8787/ws',
      'https://host.invalid:8443/',
      'http://[::1]/',
      'https://my-game.example/',
      'https://github.com/owner/repo',
      '/api/room',
      'location.origin + "/#"',
      'https://www.w3.org/2000/svg',
      'data:image/jpeg;base64,/9j/4AAQ//more',
    ].join('\n'),
  );
});

test('source scan includes workflow files and documentation, excludes private configuration and old builds', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'bay-check-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const write = (name: string) => writeFileSync(join(root, name), 'https://' + host);
  for (const dir of ['.github', 'docs', 'artifacts']) mkdirSync(join(root, dir));
  write('.env.local');
  write('artifacts/historical.html');
  checkSources(root);
  for (const name of ['.github/workflow.yml', 'docs/PLAY.md', 'package.json', 'game.js', '.env.example']) {
    write(name);
    assert.throws(() => checkSources(root), /deployment/i);
    writeFileSync(join(root, name), '');
  }
});

test('both distribution archives are checked after compression, excluding older versions', (t) => {
  // Source-only development does not require the release tools.
  for (const tool of ['zip', 'unzip']) {
    if (
      !process.env.CI &&
      (spawnSync(tool, ['-v']).error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    )
      return t.skip('Install zip and unzip for the distribution check');
  }
  const dir = mkdtempSync(join(tmpdir(), 'bay-archives-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const member = 'guide.md';
  function pack(file: string, text: string) {
    writeFileSync(join(dir, member), text);
    execFileSync('zip', ['-q', '-9', file, member], { cwd: dir });
  }
  const names = ['sunset-bay-1.2.3.zip', 'sunset-bay-worker-1.2.3.zip'];
  const link = 'https://' + host;
  writeFileSync(join(dir, 'SunsetBay.html'), 'offline');
  writeFileSync(join(dir, 'SHA256SUMS'), 'checksums');
  pack('sunset-bay-1.2.2.zip', link);
  for (const name of names) pack(name, 'guide');
  checkRelease(dir, '1.2.3');
  for (const name of names) {
    pack(name, 'summary\n' + link);
    assert.throws(
      () => checkRelease(dir, '1.2.3'),
      (e) => e instanceof Error && e.message.startsWith(name + ':2:'),
    );
    pack(name, 'guide');
  }
});

test('escaped CSS line breaks are not part of hostnames', () => {
  checkText('page', String.raw`\n.net-panel { display: block }`);
  assert.throws(() => checkText('page', '\\n' + host), /deployment/);
});

test('the sitemap standard does not allow unreviewed subdomains', () => {
  checkText('worker', 'http://www.sitemaps.org/schemas/sitemap/0.9');
  assert.throws(() => checkText('worker', ['app', 'www', 'sitemaps', 'org'].join('.')));
});
