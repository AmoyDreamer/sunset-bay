import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, chmodSync, writeFileSync, mkdirSync, readFileSync, utimesSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Check both components before writing any ZIPs. Ignored build directories
// may predate this checkout and must not redirect output outside it.
export function releaseDirectory(root: string) {
  let dir = root;
  for (const part of ['artifacts', 'release']) {
    dir = join(dir, part);
    mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir).isDirectory()) throw new Error('Expected a local release directory');
  }
  return dir;
}

const builds = new Map([
  ['SunsetBay.html', 'tools/build/build.ts'],
  ['RoomServer.mjs', 'tools/build/bundle-server.ts'],
  ['dist/server/index.js', 'tools/build/build-cloud.ts'],
]);

const completion = {
  'scripts/check-lan.mjs': '✓ Packaged LAN server, HTTP game and two WebSocket story clients',
  'scripts/check-worker.mjs':
    '✓ Packaged Worker, local SQLite migrations, same origin, five-gate relay and exits',
};

export function runArchiveCheck(cwd: string, script: keyof typeof completion, html?: Buffer) {
  const args = ['--no-global-search-paths', script];
  if (html !== undefined) args.push('--compare-html');
  const result = spawnSync(process.execPath, args, {
    cwd,
    input: html,
    encoding: 'utf8',
    timeout: 15000,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0 || result.stdout.trim() !== completion[script])
    throw new Error(script + ' did not complete successfully');
  return completion[script];
}

// Rebuild separately so the files tested by the caller are never overwritten.
// The Worker embeds the root page, so verify the page before building it.
export function rebuildAndCompare(root: string, stage: string) {
  for (const [file, script] of builds) {
    const fresh = join(stage, file);
    const output = script === 'tools/build/build-cloud.ts' ? stage : fresh;
    execFileSync(process.execPath, [script, output], { cwd: root });
    if (!readFileSync(fresh).equals(readFileSync(join(root, file))))
      throw new Error(
        'Build differs from current source: ' + file + '. Run npm run verify before packaging.',
      );
  }
}

// ZIP stores local DOS timestamps even with -X. Normalize only staging copies,
// using a date within the DOS range and the same permissions on every checkout.
const timestamp = new Date('2000-01-01T00:00:00Z');
export function writeArchive(
  root: string,
  stage: string,
  name: string,
  members: string[],
  readMember: (file: string) => Buffer = (file) => readFileSync(join(root, file)),
) {
  for (const file of members) {
    const dest = join(stage, file);
    if (!builds.has(file)) {
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, readMember(file));
    }
    chmodSync(dest, file === 'Start-LAN.command' ? 0o755 : 0o644);
    utimesSync(dest, timestamp, timestamp);
  }
  execFileSync('zip', ['-q', '-9', '-X', join(stage, name), ...members], {
    cwd: stage,
    env: { ...process.env, TZ: 'UTC', ZIPOPT: '', COPYFILE_DISABLE: '1' },
  });
}
