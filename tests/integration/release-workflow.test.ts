// Run the actual publishing body with fake files, a stub CLI and no credentials.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

function pinnedActions(source: string) {
  const names: string[] = [];
  // Require one block-style uses key per line, with or without a leading list marker.
  for (const [index, line] of source.split('\n').entries()) {
    if (!/^[^#]*\buses['"]?\s*:/.test(line)) continue;
    const pin = /^\s*(?:-\s+)?uses\s*:\s+(['"]?)(actions\/[\w-]+)@[a-f0-9]{40}\1(?:\s+#.*)?\s*$/.exec(line);
    assert.ok(pin, 'Expected an actions/ reference pinned to a full commit SHA at line ' + (index + 1));
    names.push(pin[2]!);
  }
  return names;
}

test('all reviewed actions use full commit SHAs, including steps with a name or condition', () => {
  assert.deepEqual(pinnedActions(workflow).sort(), [
    'actions/checkout',
    'actions/download-artifact',
    'actions/setup-node',
    'actions/upload-artifact',
  ]);
});

test('quoted pins and version comments work without counting commented-out steps', () => {
  const ref = 'actions/checkout@' + 'a'.repeat(40);
  assert.deepEqual(pinnedActions('# - uses: actions/checkout@main\n  uses: "' + ref + '" # v7'), [
    'actions/checkout',
  ]);
});

test('a tag, branch, truncated or malformed SHA cannot replace a workflow pin', () => {
  for (const ref of ['v7', 'main', 'a'.repeat(7), 'a'.repeat(41), 'g'.repeat(40), '']) {
    const changed = workflow.replace(/actions\/upload-artifact@\w+/, 'actions/upload-artifact@' + ref);
    assert.throws(() => pinnedActions(changed), /full commit SHA/);
  }
  for (const line of ['- uses: actions/checkout@main', '  uses: other/checkout@' + 'a'.repeat(40), '  uses:'])
    assert.throws(() => pinnedActions(line), /full commit SHA/);
});

test('normal checks stay read-only and publishing requires a verified new tag', () => {
  const [verify, release] = workflow.split('\n  release:\n');
  assert.ok(verify!.includes('permissions:\n  contents: read') && !verify!.includes('contents: write'));
  assert.ok(verify!.includes('persist-credentials: false') && verify!.includes('fetch-depth: 0'));
  for (const job of [verify, release])
    assert.ok(
      job!.includes(
        "github.event_name == 'push' && github.event.created && startsWith(github.ref, 'refs/tags/v')",
      ),
    );
  assert.ok(release!.includes('needs: verify') && !release!.includes('actions/checkout'));
  assert.ok(
    release!.includes('needs.verify.outputs.tag_object') &&
      release!.includes('needs.verify.outputs.manifest') &&
      release!.includes('needs.verify.outputs.commit'),
  );
});

test('publication rejects retagging, stale or replaced checksums and incomplete inputs offline', (t) => {
  for (const tool of ['bash', 'cmp', 'sha256sum']) {
    if (
      !process.env.CI &&
      (spawnSync(tool, ['--version']).error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    )
      return t.skip('Release rehearsal requires Bash, cmp and sha256sum');
  }
  const script = workflow
    .split('\n  release:\n')[1]!
    .split('        run: |\n')[1]!
    .replace(/^ {10}/gm, '');
  assert.ok(script.startsWith('set -euo pipefail'));
  const dir = mkdtempSync(join(tmpdir(), 'bay-release-'));
  t.onTestFinished(() => rmSync(dir, { force: true, recursive: true }));
  const names = ['SunsetBay.html', 'sunset-bay-1.0.0.zip', 'sunset-bay-worker-1.0.0.zip'];
  const write = (name: string, bytes: string | Buffer) => writeFileSync(join(dir, name), bytes);
  for (const name of names) write(name, name);
  const manifest = () =>
    names.map((name) => digest(readFileSync(join(dir, name))) + '  ' + name + '\n').join('');
  const sums = manifest();
  write('SHA256SUMS', sums);
  const stub = `
gh() {
  case "$1" in
    api)
      case "$2" in
        repos/fixture/game/git/ref/tags/v1.0.0) echo "$CURRENT_TAG" ;;
        repos/fixture/game/git/ref/heads/main)
          [[ "$CURRENT_MAIN" != "error" ]] || return 1
          echo "$CURRENT_MAIN" ;;
        *) return 1 ;;
      esac ;;
    release) printf '%s\\n' "$@" > called ;;
    *) return 1 ;;
  esac
}
`;
  function run(allowed: boolean, env = {}) {
    const result = spawnSync('bash', ['-c', stub + script], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        GITHUB_REF_NAME: 'v1.0.0',
        GITHUB_REPOSITORY: 'fixture/game',
        VERIFIED_TAG: 'a'.repeat(40),
        VERIFIED_MANIFEST: digest(sums),
        CURRENT_TAG: 'a'.repeat(40),
        VERIFIED_COMMIT: 'c'.repeat(40),
        CURRENT_MAIN: 'c'.repeat(40),
        ...env,
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status === 0, allowed);
    assert.equal(existsSync(join(dir, 'called')), allowed);
  }
  for (const CURRENT_MAIN of ['b'.repeat(40), '', 'error']) run(false, { CURRENT_MAIN });
  run(false, { VERIFIED_COMMIT: '' });
  run(false, { CURRENT_MAIN: 'invalid', VERIFIED_COMMIT: 'invalid' });
  run(false, { CURRENT_TAG: 'b'.repeat(40) });
  run(false, { CURRENT_TAG: '' });
  run(false, { VERIFIED_TAG: '' });
  run(false, { GITHUB_REF_NAME: '1.0.0' });
  write(names[1]!, 'replaced');
  run(false);
  write('SHA256SUMS', manifest());
  run(false);
  write(names[1]!, names[1]!);
  write('SHA256SUMS', sums);
  run(true);
  const args = readFileSync(join(dir, 'called'), 'utf8').trim().split('\n');
  assert.deepEqual(args.slice(0, 8), [
    'release',
    'create',
    'v1.0.0',
    '--repo',
    'fixture/game',
    '--verify-tag',
    '--title',
    'v1.0.0',
  ]);
  assert.equal(args[8], '--notes');
  assert.match(args[9]!, /fixture\/game\/blob\/v1\.0\.0\/CHANGELOG\.md\)/);
  assert.ok(args[11]!.startsWith('[简体中文]('));
  assert.match(args[11]!, /fixture\/game\/blob\/v1\.0\.0\/CHANGELOG\.zh-CN\.md\)/);
  assert.deepEqual(args.slice(-4), [...names, 'SHA256SUMS']);
});
