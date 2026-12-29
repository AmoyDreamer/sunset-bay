import type { TestContext } from 'vitest';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rebuildAndCompare, writeArchive } from '../../tools/release/release-files.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'bay-inputs-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const stage = join(root, 'stage');
  mkdirSync(stage);
  return { root, stage };
}

test('packaging rejects drift in each verified output without overwriting it', (t) => {
  const { root, stage } = fixture(t);
  const outputs = ['SunsetBay.html', 'RoomServer.mjs', 'dist/server/index.js'];
  mkdirSync(join(root, 'dist/server'), { recursive: true });
  // Stand-ins let the test run before the first full build. The actual release
  // job repeats the comparison with esbuild and the packaged room self-tests.
  const script = "import {mkdirSync, writeFileSync} from 'node:fs'; const out = process.argv[2];";
  mkdirSync(join(root, 'tools/build'), { recursive: true });
  for (const name of ['tools/build/build.ts', 'tools/build/bundle-server.ts'])
    writeFileSync(join(root, name), script + "writeFileSync(out, 'fresh')");
  writeFileSync(
    join(root, 'tools/build/build-cloud.ts'),
    script +
      "mkdirSync(out+'/dist/server',{recursive:true});writeFileSync(out+'/dist/server/index.js','fresh')",
  );
  for (const file of outputs) writeFileSync(join(root, file), 'fresh');
  rebuildAndCompare(root, stage);
  for (const file of outputs) {
    writeFileSync(join(root, file), 'old');
    assert.throws(
      () => rebuildAndCompare(root, stage),
      (error) => error instanceof Error && error.message.includes(file) && !error.message.includes('old'),
    );
    assert.equal(readFileSync(join(root, file), 'utf8'), 'old');
    writeFileSync(join(root, file), 'fresh');
  }
});

test('ZIPs ignore checkout dates and modes, keep the launcher executable and leave sources alone', (t) => {
  for (const tool of ['zip', 'unzip']) {
    if (
      !process.env.CI &&
      (spawnSync(tool, ['-v']).error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    )
      return t.skip('Install zip and unzip for the distribution check');
  }
  const { root, stage } = fixture(t);
  const members = ['Start-LAN.command', 'docs/guide.md'];
  mkdirSync(join(root, 'docs'));
  for (const file of members) writeFileSync(join(root, file), 'sample');
  writeArchive(root, stage, 'a.zip', members);
  const time = new Date('2024-06-06T02:30:00Z');
  for (const file of members) {
    chmodSync(join(root, file), 0o600);
    utimesSync(join(root, file), time, time);
  }
  writeArchive(root, stage, 'b.zip', members);
  assert.deepEqual(readFileSync(join(stage, 'a.zip')), readFileSync(join(stage, 'b.zip')));
  const out = join(root, 'extracted');
  execFileSync('unzip', ['-q', join(stage, 'b.zip'), '-d', out], { env: { ...process.env, TZ: 'UTC' } });
  for (const file of members) {
    assert.equal(statSync(join(root, file)).mtimeMs, time.getTime());
    assert.equal(readFileSync(join(out, file), 'utf8'), 'sample');
    if (process.platform !== 'win32') {
      // Two quick builds can share a DOS timestamp even when normalization is missing.
      assert.equal(statSync(join(out, file)).mtime.toISOString(), '2000-01-01T00:00:00.000Z');
      assert.equal(statSync(join(root, file)).mode & 0o777, 0o600);
      assert.equal(statSync(join(out, file)).mode & 0o111, file === 'Start-LAN.command' ? 0o111 : 0);
    }
  }
});
