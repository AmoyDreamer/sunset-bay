import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync, mkdirSync, readFileSync, utimesSync } from 'node:fs';
import { dirname, join } from 'node:path';

const builds = new Map([
  ['SunsetBay.html', 'tools/build/build.ts'],
  ['RoomServer.mjs', 'tools/build/bundle-server.ts'],
  ['dist/server/index.js', 'tools/build/build-cloud.ts'],
]);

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
