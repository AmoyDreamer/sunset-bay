import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { checkPackagedDocs } from '../checks/check-docs.ts';
import { checkBuild, checkRelease } from '../checks/check-deployment.ts';
import { checkNotice, notices } from '../checks/notices.ts';
import { transformSync } from 'esbuild';
import { checkMedia } from '../checks/check-source.ts';
import { rebuildAndCompare, writeArchive } from './release-files.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
// The release keeps its portable, dependency-free JS entry points even though
// the repository runs the same checks from TypeScript.
const portable = new Map([
  ['scripts/check-worker.mjs', 'tools/release/check-worker.ts'],
  ['scripts/check-lan.mjs', 'tools/release/check-lan.ts'],
  ['test/room-db.js', 'tests/fixtures/room-db.ts'],
]);
function read(name: string) {
  const source = portable.get(name);
  if (!source) return readFileSync(join(root, name));
  const code = readFileSync(join(root, source), 'utf8')
    .replace('../../tests/fixtures/room-db.ts', '../test/room-db.js')
    .replaceAll("new URL('../../", "new URL('../");
  return Buffer.from(
    transformSync(code, { loader: 'ts', target: 'node22', format: 'esm', charset: 'utf8' }).code,
  );
}
const { version } = JSON.parse(read('package.json').toString());
assert.match(version, /^\d+\.\d+\.\d+$/);
if (process.env.GITHUB_REF_TYPE === 'tag') {
  assert.equal(process.env.GITHUB_REF_NAME, 'v' + version, 'Release tag must match package.json');
}
const html = 'SunsetBay.html';
const worker = 'dist/server/index.js';
const server = 'RoomServer.mjs';
const migrations = readdirSync(join(root, 'drizzle'))
  .filter((name) => /^\d+_\w+\.sql$/.test(name))
  .sort()
  .map((name) => 'drizzle/' + name);
assert.ok(migrations.length > 0, 'Missing room migrations');
for (const file of [html, worker, server]) assert.ok(read(file).length, 'Empty build output: ' + file);
assert.ok(read(html).length < 3 * 1024 ** 2, 'Single-file game exceeded 3 MiB');
assert.ok(gzipSync(read(worker)).length < 2 * 1024 ** 2, 'Compressed Worker exceeded 2 MiB');

checkBuild(root);
checkMedia();
const { browser, all } = notices();
checkNotice(read('THIRD_PARTY.txt').toString(), all);
assert.ok(read(html).includes(browser), 'Rebuild the game with the current notices');
for (const path of ['LICENSE', 'node_modules/ws/LICENSE']) {
  assert.ok(read(server).includes(read(path).toString().trim()), 'Stale room server notices');
}
const out = join(root, 'artifacts', 'release');
mkdirSync(out, { recursive: true });
const stage = mkdtempSync(join(root, 'artifacts', 'pack-'));
const gameZip = 'sunset-bay-' + version + '.zip';
const workerZip = 'sunset-bay-worker-' + version + '.zip';
function pack(name: string, files: string[]) {
  const path = join(stage, name);
  const members = [...files, 'LICENSE', 'THIRD_PARTY.txt', 'assets/CREDITS.md', 'assets/CREDITS.zh-CN.md'];
  writeArchive(root, stage, name, members, read);
  execFileSync('unzip', ['-tq', path]);
  const entries = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).trimEnd().split('\n');
  assert.deepEqual(entries, members, 'Unexpected ZIP contents');
  for (const entry of entries) {
    const data = execFileSync('unzip', ['-p', path, entry], { maxBuffer: 4 * 1024 ** 2 });
    assert.ok(data.equals(read(entry)), 'ZIP member differs from reviewed input');
  }
}

try {
  rebuildAndCompare(root, stage);
  pack(gameZip, [
    html,
    server,
    'Start-LAN.command',
    'scripts/check-lan.mjs',
    'docs/en/PLAY.md',
    'docs/zh-CN/PLAY.md',
    'docs/en/ONLINE.md',
    'docs/zh-CN/ONLINE.md',
  ]);
  pack(workerZip, [
    worker,
    ...migrations,
    'docs/en/WORKER.md',
    'docs/zh-CN/WORKER.md',
    'scripts/check-worker.mjs',
    'test/room-db.js',
  ]);
  // Separate fresh directories keep one archive from supplying files missing
  // in the other. Only the verified standalone HTML is supplied over stdin.
  for (const [zip, script] of [
    [gameZip, 'scripts/check-lan.mjs'],
    [workerZip, 'scripts/check-worker.mjs'],
  ] as const) {
    const standalone = mkdtempSync(join(tmpdir(), 'bay-package-'));
    try {
      execFileSync('unzip', ['-q', join(stage, zip), '-d', standalone]);
      await checkPackagedDocs(standalone, zip === workerZip ? ['WORKER'] : ['PLAY', 'ONLINE']);
      const args = ['--no-global-search-paths', script];
      if (zip === workerZip) args.push('--compare-html');
      execFileSync(process.execPath, args, {
        cwd: standalone,
        input: zip === workerZip ? readFileSync(join(stage, html)) : undefined,
        stdio: ['pipe', 'inherit', 'inherit'],
        timeout: 15000,
      });
    } finally {
      rmSync(standalone, { recursive: true, force: true });
    }
  }
  const names = [html, gameZip, workerZip];
  const digest = names
    .map(
      (name) =>
        createHash('sha256')
          .update(readFileSync(join(stage, name)))
          .digest('hex') +
        '  ' +
        name +
        '\n',
    )
    .join('');
  writeFileSync(join(stage, 'SHA256SUMS'), digest);
  checkRelease(stage, version);
  for (const name of [...names, 'SHA256SUMS']) renameSync(join(stage, name), join(out, name));
  console.log('artifacts/release/\n' + digest);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
