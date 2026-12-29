import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export function git(...args: string[]) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
export const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const hex = /^[0-9a-f]{64}$/;
const maxBytes = 16 * 1024 * 1024;
const manifest = 'release-manifest.json';
export type Source = { version: string; commit: string; tree: string };

export function source(): Source {
  assert.ok(!process.env.CI && !process.env.GITHUB_ACTIONS, 'Run on a trusted local checkout');
  const commit = git('rev-parse', 'HEAD');
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '', 'Clean checkout required');
  const { version } = JSON.parse(git('show', commit + ':package.json'));
  const lock = JSON.parse(git('show', commit + ':package-lock.json'));
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  return { version, commit, tree: git('rev-parse', commit + '^{tree}') };
}

export function names(version: string) {
  assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
  return [
    'SunsetBay.html',
    'sunset-bay-' + version + '.zip',
    'sunset-bay-worker-' + version + '.zip',
    'SHA256SUMS',
  ];
}

function regular(path: string) {
  const stat = lstatSync(path);
  assert.ok(
    stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= maxBytes,
    'Unsafe release file',
  );
  return readFileSync(path);
}

function files(dir: string, version: string, hasManifest: boolean) {
  assert.ok(lstatSync(dir).isDirectory());
  const list = names(version);
  assert.deepEqual(readdirSync(dir).sort(), [...list, ...(hasManifest ? [manifest] : [])].sort());
  return list.map((name) => regular(join(dir, name)));
}

function inventory(version: string, bytes: Buffer[]) {
  const list = names(version);
  assert.equal(bytes.length, list.length);
  const sums = list
    .slice(0, 3)
    .map((name, i) => digest(bytes[i]!) + '  ' + name + '\n')
    .join('');
  assert.ok(bytes[3]!.equals(Buffer.from(sums)), 'Invalid checksums or filenames');
  return list.map((name, i) => ({ name, size: bytes[i]!.length, sha256: digest(bytes[i]!) }));
}

export function previous(dir: string, version: string, checksum: string) {
  assert.match(checksum, hex);
  const bytes = files(dir, version, false);
  assert.equal(digest(bytes[3]!), checksum, 'Previous checksum file changed');
  return { assets: inventory(version, bytes), bytes };
}

interface Tests {
  transcriptSHA256: string;
  vitest: number;
  browser: number;
  coOpRevision: number;
}
export function evidence(log: Buffer, tree: string): Tests {
  const s = log
    .toString()
    .replaceAll('\x1b', '')
    .replace(/\[[\d;]*m/g, '');
  const suites = Array.from(s.matchAll(/^\s+(\d+) passed \([\d.]+[ms]\)$/gm), (m) => Number(m[1]));
  assert.ok(
    s.includes('Testing ' + tree + ' on ') &&
      s.includes('Local verification complete.') &&
      suites.length === 2 &&
      suites[1] === 1,
    'Missing full suite results',
  );
  const tests = {
    transcriptSHA256: digest(log),
    vitest: Number(s.match(/^\s+Tests\s+(\d+) passed \(\1\)$/m)?.[1]),
    browser: suites[0]!,
    coOpRevision: Number(s.match(/Six seats online, co-op revision (\d+)/)?.[1]),
  };
  requireFullSuite(tests);
  return tests;
}

function requireFullSuite(tests: Tests) {
  assert.match(tests.transcriptSHA256, hex);
  assert.ok(
    [tests.vitest, tests.browser, tests.coOpRevision].every((n) => Number.isSafeInteger(n) && n > 0),
    'Incomplete verification record',
  );
}

export function summary(src: Source, bytes: Buffer[], tests: Tests) {
  requireFullSuite(tests);
  return {
    schema: 1,
    ...src,
    tag: 'v' + src.version,
    suite: 'verify:full',
    exitCode: 0,
    tests: {
      transcriptSHA256: tests.transcriptSHA256,
      vitest: tests.vitest,
      browser: tests.browser,
      coOpRevision: tests.coOpRevision,
    },
    assets: inventory(src.version, bytes),
  };
}

// Docker invokes this export only after the entire verification pipeline succeeds.
// Files travel as data. No host mount, tar extraction or caller-chosen names.
if (import.meta.main) {
  assert.equal(process.argv[2], 'emit');
  const commit = git('rev-parse', 'HEAD');
  assert.equal(commit, process.argv[3]);
  const tree = git('rev-parse', 'HEAD^{tree}');
  assert.equal(git('write-tree'), tree);
  const { version } = JSON.parse(git('show', 'HEAD:package.json'));
  const trace = readFileSync('../verification.log');

  const bytes = files('artifacts/release', version, false);
  process.stdout.write(
    JSON.stringify({
      record: summary({ version, commit, tree }, bytes, evidence(trace, tree)),
      payload: bytes.map((b) => b.toString('base64')),
    }),
  );
}

export function save(root: string, src: Source, wire: string) {
  const { record, payload } = JSON.parse(wire);
  const list = names(src.version);
  assert.ok(Array.isArray(payload) && payload.length === list.length);
  const bytes = payload.map((value: unknown) => {
    assert.ok(typeof value === 'string' && value.length <= maxBytes * 2);
    const data = Buffer.from(value, 'base64');
    assert.ok(data.length > 0 && data.length <= maxBytes && data.toString('base64') === value);
    return data;
  });
  const expected = summary(src, bytes, record.tests);
  assert.deepEqual(record, expected, 'Container result does not match the tested commit');
  const raw = JSON.stringify(expected, null, 2) + '\n';
  const receipt = digest(raw);
  const dir = storage(root, true);
  const stage = mkdtempSync(join(dir, '.partial-'));
  try {
    for (const [i, name] of list.entries())
      writeFileSync(join(stage, name), bytes[i]!, { flag: 'wx', mode: 0o600 });
    writeFileSync(join(stage, manifest), raw, { flag: 'wx', mode: 0o600 });
    renameSync(stage, join(dir, receipt));
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return receipt;
}

function storage(root: string, create = false) {
  let path = root;
  for (const name of ['artifacts', 'emergency']) {
    path = join(path, name);
    if (create) mkdirSync(path, { recursive: true, mode: 0o700 });
    assert.ok(lstatSync(path).isDirectory(), 'No symbolic links in release storage');
  }
  return path;
}

// The operator retains this digest independently of the exported directory.
export function verify(root: string, src: Source, receipt: string) {
  assert.match(receipt, hex, 'Supply the digest from a successful local export');
  const dir = join(storage(root), receipt);
  const bytes = files(dir, src.version, true);
  const raw = regular(join(dir, manifest));
  assert.equal(digest(raw), receipt, 'Release record changed');
  const record = JSON.parse(raw.toString());
  const expected = summary(src, bytes, record.tests);
  assert.deepEqual(record, expected, 'Source or release changed');
  return { ...expected, receipt, bytes };
}
export type Candidate = ReturnType<typeof verify>;
