// Run the actual publishing body with fake files, a stub CLI and no credentials.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'vitest';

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

const [publisher, verifier] = workflow.split('\n  release:\n')[1]!.split('\n  verify-release:\n');
test('only the publisher can write and neither release job executes the checkout', () => {
  assert.equal(workflow.match(/contents: write/g)?.length, 1);
  assert.match(publisher!, /permissions:\n      contents: write\n    steps:/);
  assert.match(verifier!, /needs: \[verify, release\]/);
  assert.match(verifier!, /permissions:\n      contents: read\n      attestations: read\n    steps:/);
  assert.doesNotMatch(
    publisher! + verifier!,
    /actions\/checkout|--clobber|release delete|id-token:|continue-on-error/,
  );
});

const names = ['SunsetBay.html', 'sunset-bay-1.0.0.zip', 'sunset-bay-worker-1.0.0.zip'];
const sums = names.map((name) => digest(name) + '  ' + name + '\n').join('');
const files = [...names, 'SHA256SUMS'];
const assets = files.map((name) => {
  const bytes = name === 'SHA256SUMS' ? sums : name;
  return { name, state: 'uploaded', size: bytes.length, digest: 'sha256:' + digest(bytes) };
});
const tag = 'a'.repeat(40);
const commit = 'c'.repeat(40);
const notes = [
  'Download SunsetBay.html for solo play or sunset-bay-1.0.0.zip for LAN multiplayer. Use the Worker archive to self-host. Verify downloads with SHA256SUMS. [Changelog](https://github.com/fixture/game/blob/v1.0.0/CHANGELOG.md)',
  '[简体中文](https://github.com/fixture/game/blob/v1.0.0/CHANGELOG.zh-CN.md)',
  '<!-- run:77 tag:' + tag + ' manifest:' + digest(sums) + ' -->',
].join('\n\n');
const draft = {
  id: 42,
  name: 'v1.0.0',
  tag_name: 'v1.0.0',
  body: notes,
  author: { login: 'github-actions[bot]' },
  prerelease: false,
  draft: true,
  immutable: false,
  assets,
};
const published = { ...draft, draft: false, immutable: true };

// Supply successive REST snapshots to the actual workflow scripts. No credentials or network.
const stub = `sleep() { echo "wait $1" >> calls; }
gh() {
  case "$1 $2" in
    "api repos/fixture/game/git/ref/heads/main")
      [[ "$CURRENT_MAIN" != error ]] || return 1
      echo "$CURRENT_MAIN"
      if [[ -n "\${MOVE_MAIN:-}" ]]; then
        if [[ -f checked ]]; then echo moved; fi
        touch checked
      fi ;;
    "api repos/fixture/game/git/ref/tags/v1.0.0") echo "$CURRENT_TAG" ;;
    "api repos/fixture/game/releases/tags/v1.0.0") echo "\${LOCKED:-true}" ;;
    "api repos/fixture/game/releases?per_page=100")
      [[ "$3 $4" == "--paginate --slurp" ]] || return 1
      n=$(cat count)
      echo $((n+1)) > count
      cat "page-$n" ;;
    "api repos/fixture/game/releases/42")
      echo publish >> calls
      [[ "$3 $4 $5 $6 $7" == "--method PATCH -F draft=false --silent" && "\${FAIL:-}" != publish ]] ;;
    "release create")
      echo create >> calls
      [[ "$3 $4 $5 $6 $7 $8 $9" == "v1.0.0 --repo fixture/game --verify-tag --title v1.0.0 --notes" &&
         "\${10}" == "$EXPECTED_NOTES" && "\${11}" == "--draft" && "$#" == 11 && "\${FAIL:-}" != create ]] ;;
    "release upload")
      [[ "$3 $4 $5" == "v1.0.0 --repo fixture/game" ]] || return 1
      shift 5
      echo "upload $*" >> calls
      [[ "\${FAIL:-}" != upload ]] ;;
    "release verify"|"release verify-asset"|"release download")
      [[ "$3" == v1.0.0 ]] || return 1
      case "$2" in
        verify)
          [[ "$4 $5" == "--repo fixture/game" ]] || return 1
          echo verify >> calls
          if [[ "\${FAIL:-}" == delayed && ! -f seen ]]; then touch seen; return 1; fi
          [[ "\${FAIL:-}" != signature ]] ;;
        verify-asset)
          echo "asset $4" >> calls
          [[ "$5 $6" == "--repo fixture/game" && -s "$4" && "\${FAIL:-}" != "$4" ]] ;;
        download)
          [[ "$4 $5 $6 $7 $8 $9" == "--repo fixture/game --pattern $7 --output $7" ]] || return 1
          cp "remote-$7" "$7" ;;
      esac ;;
    *) echo unexpected >> calls; return 1 ;;
  esac
}
`;

function rehearsal(t: TestContext) {
  for (const tool of ['bash', 'cmp', 'sha256sum']) {
    if (
      !process.env.CI &&
      (spawnSync(tool, ['--version']).error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
    )
      t.skip('Release rehearsal requires Bash, cmp and sha256sum');
  }
  const dir = mkdtempSync(join(tmpdir(), 'bay-release-'));
  t.onTestFinished(() => rmSync(dir, { force: true, recursive: true }));
  const write = (name: string, bytes: string) => writeFileSync(join(dir, name), bytes);
  for (const name of files) write(name, name === 'SHA256SUMS' ? sums : name);
  function run(
    allowed: boolean,
    snapshots: unknown[][] = [],
    env: Record<string, string> = {},
    job = publisher,
  ) {
    const script = job!.split('        run: |\n')[1]!.replace(/^ {10}/gm, '');
    assert.ok(script.startsWith('set -euo pipefail'));
    write('calls', '');
    write('count', '0');
    snapshots.forEach((rows, i) => write('page-' + i, JSON.stringify([[], rows])));
    write('page-' + snapshots.length, '');
    const result = spawnSync('bash', ['-c', stub + script], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_REF_NAME: 'v1.0.0',
        GITHUB_REPOSITORY: 'fixture/game',
        GITHUB_RUN_ID: '77',
        VERIFIED_TAG: tag,
        VERIFIED_COMMIT: commit,
        VERIFIED_MANIFEST: digest(sums),
        CURRENT_TAG: tag,
        CURRENT_MAIN: commit,
        EXPECTED_NOTES: notes,
        ...env,
      },
    });
    assert.ifError(result.error);
    const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').filter(Boolean);
    assert.equal(result.status === 0, allowed, result.stderr + JSON.stringify(calls));
    return calls;
  }
  return { run, write };
}

test('publication rejects retagging, moved main and invalid or replaced inputs before writing', (t) => {
  const { run, write } = rehearsal(t);
  for (const bad of ['', 'invalid', 'b'.repeat(40), 'error']) {
    assert.deepEqual(run(false, [[]], { CURRENT_MAIN: bad }), []);
    assert.deepEqual(run(false, [[]], { CURRENT_TAG: bad }), []);
  }
  for (const field of ['VERIFIED_COMMIT', 'VERIFIED_TAG', 'VERIFIED_MANIFEST', 'GITHUB_REF_NAME'])
    assert.deepEqual(run(false, [[]], { [field]: 'invalid' }), []);
  write(names[1]!, 'replaced');
  assert.deepEqual(run(false, [[]]), []);
  write('SHA256SUMS', sums.replace(digest(names[1]!), digest('replaced')));
  assert.deepEqual(run(false, [[]]), []);
});

test('draft, upload and publish are ordered, with exact file names and stable draft ID', (t) => {
  const { run } = rehearsal(t);
  const empty = { ...draft, assets: [] };
  assert.deepEqual(run(true, [[], [empty], [draft], [published]]), [
    'create',
    'upload ' + files.join(' '),
    'publish',
  ]);
  assert.deepEqual(run(false, [[draft], [{ ...draft, id: 43 }]]), []);
  assert.deepEqual(run(false, [[draft], [draft]], { MOVE_MAIN: '1' }), []);
  assert.deepEqual(run(false, [[empty], [{ ...draft, assets: assets.slice(1) }]]), [
    'upload ' + files.join(' '),
  ]);
});

test('uncertain writes stop until rerun, resume only missing uploads and never republish', (t) => {
  const { run } = rehearsal(t);
  const partial = { ...draft, assets: assets.slice(1) };
  assert.deepEqual(run(false, [[]], { FAIL: 'create' }), ['create']);
  assert.deepEqual(run(false, [[partial]], { FAIL: 'upload' }), ['upload SunsetBay.html']);
  assert.deepEqual(run(true, [[partial], [draft], [published]]), ['upload SunsetBay.html', 'publish']);
  assert.deepEqual(run(false, [[draft], [draft]], { FAIL: 'publish' }), ['publish']);
  assert.deepEqual(run(true, [[published]]), []);
  assert.deepEqual(run(false, [[draft], [draft], [{ ...published, immutable: false }]]), ['publish']);
});

test('foreign or ambiguous drafts and incomplete or mutable releases fail closed', (t) => {
  const { run } = rehearsal(t);
  for (const rows of [
    [draft, draft],
    [{ ...draft, author: { login: 'someone' } }],
    [{ ...draft, body: notes.replace('77', '78') }],
    [{ ...published, immutable: false }],
    [{ ...published, assets: assets.slice(1) }],
    [{ ...draft, assets: [...assets, assets[0]] }],
    ...[{ size: 0 }, { digest: 'sha256:' + digest('other') }, { name: 'extra' }, { state: 'starter' }].map(
      (change) => [{ ...draft, assets: [{ ...assets[0], ...change }] }],
    ),
  ])
    assert.deepEqual(run(false, [rows]), []);
  assert.deepEqual(run(false), []);
});

test('read-only verification retries delayed proofs, checks every attachment and rejects bad downloads', (t) => {
  const { run, write } = rehearsal(t);
  for (const name of files) write('remote-' + name, name === 'SHA256SUMS' ? sums : name);
  assert.deepEqual(run(false, [], { LOCKED: 'false' }, verifier), []);
  assert.deepEqual(run(false, [], { CURRENT_TAG: 'b'.repeat(40) }, verifier), []);
  const verify = (ok: boolean, FAIL = '') => run(ok, [], { FAIL }, verifier);
  assert.deepEqual(verify(true, 'delayed'), [
    'verify',
    'wait 5',
    'verify',
    ...files.map((n) => 'asset ' + n),
  ]);
  for (const failure of ['signature', ...files]) {
    const calls = verify(false, failure);
    assert.equal(calls.filter((x) => x === 'wait 30').length, 1);
    assert.equal(calls.at(-1), failure === 'signature' ? 'verify' : 'asset ' + failure);
  }
  write('remote-SunsetBay.html', 'changed');
  assert.equal(verify(false).at(-1), 'asset SHA256SUMS');
  write('remote-SHA256SUMS', sums.replace(digest('SunsetBay.html'), digest('changed')));
  assert.equal(verify(false).at(-1), 'asset SHA256SUMS');
});
