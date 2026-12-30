import type { TestContext } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, vi } from 'vitest';
import {
  checkHistory,
  checkIdentity,
  checkLocalIdentity,
  checkTag,
  checkPush,
  checkPulls,
} from '../../tools/checks/check-history.ts';
import { checkText } from '../../tools/checks/check-deployment.ts';
import { isReviewedMedia } from '../../tools/checks/check-source.ts';

const relay = '42+tester@users.noreply.github.com';
const personal = 'test-person@example.org';

function sandbox(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'bay-history-'));
  t.onTestFinished(() => rmSync(cwd, { force: true, recursive: true }));
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  for (const key of Object.keys(env)) {
    if (/^GIT_(AUTHOR|COMMITTER|DIR|INDEX_FILE|WORK_TREE|COMMON_DIR|OBJECT_DIRECTORY)/.test(key))
      delete env[key];
  }
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', relay);
  git('commit', '--allow-empty', '-m', 'root');
  const root = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', root);
  return { cwd, root, git };
}

test('local Git identity and commit trailers cannot disclose a personal address', (t) => {
  const { git, cwd, root } = sandbox(t);
  for (const email of [relay, 'noreply@github.com', '42+dependabot[bot]@users.noreply.github.com'])
    checkIdentity(email);
  for (const email of [personal, relay + '.invalid', ''])
    assert.throws(() => checkIdentity(email), /noreply/);
  checkLocalIdentity(cwd);
  git('commit', '--allow-empty', '-m', 'credit\n\nCo-authored-by: Test <' + personal + '>');
  assert.throws(
    () => checkHistory(cwd, root),
    (e) => e instanceof Error && /Review identity/.test(e.message) && !e.message.includes(personal),
  );
});

test('checks also cover middle commits, other roots and an author distinct from the committer', (t) => {
  const { git, cwd, root } = sandbox(t);
  assert.equal(checkHistory(cwd, root), 1);
  git('commit', '--allow-empty', '--author=Test <' + personal + '>', '-m', 'intermediate');
  git('commit', '--allow-empty', '-m', 'later');
  assert.throws(() => checkHistory(cwd, root), /Review identity/);
  assert.throws(() => checkHistory(cwd, git('rev-parse', 'HEAD')), /root/);
});

test('merging a second independent history cannot pass the baseline check', (t) => {
  const { git, cwd, root } = sandbox(t);
  const other = git('commit-tree', 'HEAD^{tree}', '-m', 'another root');
  const merge = git('commit-tree', 'HEAD^{tree}', '-p', root, '-p', other, '-m', 'merge');
  git('update-ref', 'HEAD', merge);
  assert.throws(() => checkHistory(cwd, root), /root/);
  assert.throws(() => checkHistory(cwd), /root/);
});

test('private repository paths and subsequently deleted hosting addresses are redacted', (t) => {
  const { git, cwd, root } = sandbox(t);
  const archive = ['sample', 'private'].join('-');
  for (const prefix of ['https://github.com/org/', 'git@github.com:org/'])
    assert.throws(
      () => checkText('doc', prefix + archive + '.git'),
      (e) => e instanceof Error && e.message.includes('private repository') && !e.message.includes(archive),
    );
  const host = ['demo', 'game', 'site'].join('.');
  writeFileSync(join(cwd, 'README.md'), 'https://' + host);
  git('add', 'README.md');
  git('commit', '-m', 'temporary');
  git('rm', 'README.md');
  git('commit', '-m', 'remove');
  assert.throws(
    () => checkHistory(cwd, root),
    (e) => e instanceof Error && /deployment/.test(e.message) && !e.message.includes(host),
  );
});

test('history inspects removed private paths and binary blobs even when Git omits text diffs', (t) => {
  for (const [name, data] of [
    ['.env.local', 'temporary'],
    ['dump.zip', 'temporary'],
    ['guide.md', Buffer.from([0, 1, 2])],
    ['docs/coast.jpg', Buffer.from([255, 216, 255, 217])],
  ] as const) {
    const { git, cwd, root } = sandbox(t);
    mkdirSync(join(cwd, 'docs'));
    writeFileSync(join(cwd, name), data);
    git('add', '--force', name);
    git('commit', '-m', 'intermediate');
    git('rm', name);
    git('commit', '-m', 'remove');
    assert.throws(
      () => checkHistory(cwd, root),
      (e) => e instanceof Error && /history/i.test(e.message) && !e.message.includes(name),
    );
  }
});

test('a binary diff attribute cannot hide a removed deployment address', (t) => {
  const { git, cwd, root } = sandbox(t);
  const host = ['closed', 'game', 'site'].join('.');
  writeFileSync(join(cwd, '.gitattributes'), '*.md binary\n');
  writeFileSync(join(cwd, 'README.md'), 'https://' + host);
  git('add', '.');
  git('commit', '-m', 'temporary');
  git('rm', 'README.md');
  git('commit', '-m', 'later');
  assert.throws(
    () => checkHistory(cwd, root),
    (e) => e instanceof Error && /deployment/.test(e.message) && !e.message.includes(host),
  );
});

test('plain email in a commit or tag message is redacted even outside trailers', (t) => {
  const { git, cwd, root } = sandbox(t);
  git('tag', '-a', 'v1.0.0', '-m', 'contact ' + personal);
  assert.throws(
    () => checkTag(cwd, 'v1.0.0', '1.0.0'),
    (e) => e instanceof Error && !e.message.includes(personal),
  );
  git('commit', '--allow-empty', '-m', 'contact ' + personal);
  assert.throws(
    () => checkHistory(cwd, root),
    (e) => e instanceof Error && /identity/.test(e.message) && !e.message.includes(personal),
  );
});

test('pre-publication audit also inspects unmerged branches and tag metadata', (t) => {
  const { git, cwd, root } = sandbox(t);
  const other = git('commit-tree', 'HEAD^{tree}', '-p', root, '-m', 'contact ' + personal);
  git('update-ref', 'refs/remotes/origin/side', other);
  assert.equal(checkHistory(cwd, root), 1);
  const all = () => checkHistory(cwd, root, { allRefs: true });
  assert.throws(all, /identity/);
  git('update-ref', '-d', 'refs/remotes/origin/side');
  git('tag', '-a', 'v1.0.0', '-m', 'contact ' + personal);
  assert.throws(all, (e) => e instanceof Error && /noreply/.test(e.message) && !e.message.includes(personal));
});

test('deleted local output and settings still need review before publication', (t) => {
  const { git, cwd, root } = sandbox(t);
  const name = 'machine.local.json';
  writeFileSync(join(cwd, name), '{}');
  git('add', name);
  git('commit', '-m', 'settings');
  git('rm', name);
  git('commit', '-m', 'cleanup');
  assert.throws(
    () => checkHistory(cwd, root),
    (error) =>
      error instanceof Error && /Unreviewed path/.test(error.message) && !error.message.includes(name),
  );
});

test('release checks reject nested tags and tags filed under a different name', (t) => {
  const { git, cwd } = sandbox(t);
  git('tag', '-a', 'v1.0.0', '-m', 'release');
  git('tag', '-a', 'v1.0.1', 'v1.0.0', '-m', 'nested');
  git('update-ref', 'refs/tags/v1.0.2', git('rev-parse', 'v1.0.0'));
  for (const version of ['1.0.1', '1.0.2'])
    assert.throws(() => checkTag(cwd, 'v' + version, version), /tag metadata/);
});

test('only matching annotated stable tags on the current main tip are releasable', (t) => {
  const { git, cwd } = sandbox(t);
  git('tag', '-a', 'v1.0.0', '-m', 'v1.0.0');
  checkTag(cwd, 'v1.0.0', '1.0.0');
  assert.throws(() => checkTag(cwd, 'v1.0.0', '1.0.1'), /stable/);
  assert.throws(() => checkTag(cwd, 'v1.0.0-beta', '1.0.0-beta'), /stable/);
  git('tag', 'v1.0.1');
  assert.throws(() => checkTag(cwd, 'v1.0.1', '1.0.1'), /annotated/);
  git('commit', '--allow-empty', '-m', 'outside main');
  git('tag', '-a', 'v1.0.2', '-m', 'v1.0.2');
  assert.throws(() => checkTag(cwd, 'v1.0.2', '1.0.2'));
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '--detach', '-q', 'v1.0.0');
  assert.throws(() => checkTag(cwd, 'v1.0.0', '1.0.0'), /main/);
});

test('a clean HEAD cannot hide a side branch, mixed push or annotated tag with private attribution', (t) => {
  const { cwd, git, root } = sandbox(t);
  const zero = '0'.repeat(40);
  const line = (sha: string, ref = 'refs/heads/side') => 'HEAD ' + sha + ' ' + ref + ' ' + zero + '\n';
  const push = (input: string) => checkPush(cwd, input, root);
  const bad = git('-c', 'user.email=' + personal, 'commit-tree', 'HEAD^{tree}', '-p', root, '-m', 'merge');
  const tip = git('commit-tree', 'HEAD^{tree}', '-p', bad, '-m', 'later');
  const clean = line(root, 'refs/heads/main');
  assert.equal(push(clean), 1);
  assert.equal(push(''), 0);
  assert.equal(push('(delete) ' + zero + ' refs/heads/side ' + bad + '\n'), 0);
  assert.throws(() => push(clean + line(tip)), /identity/);
  assert.throws(() => push(line(root, 'refs/heads/' + personal)), /noreply/);
  assert.throws(() => push(line('--all')), /push/);
  assert.throws(() => push(clean + 'truncated'), /push/);
  git('-c', 'user.email=' + personal, 'tag', '-a', 'v1.0.0', '-m', 'release');
  assert.throws(() => push(line(git('rev-parse', 'v1.0.0'), 'refs/tags/v1.0.0')), /noreply/);
  git('tag', '-a', 'v1.0.1', '-m', 'approved');
  assert.equal(push(line(git('rev-parse', 'v1.0.1'), 'refs/tags/v1.0.1')), 1);
});

test('a merged pull request can point outside clean branch and tag history', (t) => {
  const { cwd, git, root } = sandbox(t);
  const side = git('commit-tree', 'HEAD^{tree}', '-p', root, '-m', 'topic');
  const parents = ['HEAD^{tree}', '-p', root, '-p', side, '-m', 'merge'];
  const stale = git('-c', 'user.email=' + personal, 'commit-tree', ...parents);
  const corrected = git('commit-tree', ...parents);
  git('update-ref', 'refs/remotes/origin/main', corrected);
  assert.equal(checkHistory(cwd, root, { allRefs: true }), 3);
  const pr = {
    number: 7,
    base: { ref: 'main' },
    merged_at: '2026-01-01T12:00:00Z',
    merge_commit_sha: corrected,
    title: 'merge',
    body: null,
  };
  const audit = (change: object) => checkPulls(cwd, [[pr], [{ ...pr, number: 8, ...change }]], root);
  assert.equal(audit({}), 2);
  assert.equal(audit({ merged_at: null, merge_commit_sha: stale }), 1);
  for (const change of [
    { merge_commit_sha: stale },
    { merge_commit_sha: null },
    { merge_commit_sha: '--all' },
    { body: personal },
  ]) {
    assert.throws(
      () => audit(change),
      (e) =>
        e instanceof Error &&
        e.message.includes('#8') &&
        !e.message.includes(stale) &&
        !e.message.includes(personal),
    );
  }
  for (const malformed of [[], {}, [null], [[{}]], [[pr, pr]]])
    assert.throws(() => checkPulls(cwd, malformed, root));
});

test('installed hooks reject unsafe commits and actual pushes without trusting a branch checkout', (t) => {
  const { cwd, git } = sandbox(t);
  const dir = join(cwd, '.git', 'hooks');
  const install = (...args: string[]) =>
    execFileSync('bash', [resolve('tools/ci/install-privacy.sh'), ...args], {
      cwd,
      stdio: 'pipe',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    });
  git('config', 'core.hooksPath', 'custom-hooks');
  assert.throws(install);
  git('config', '--unset', 'core.hooksPath');
  const hook = join(dir, 'commit-msg');
  writeFileSync(hook, '# existing user hook');
  assert.throws(install);
  assert.equal(readFileSync(hook, 'utf8'), '# existing user hook');
  rmSync(hook);
  assert.throws(() => install('--check'));
  install();
  install();
  install('--check');
  for (const name of ['commit-msg', 'pre-push']) {
    const path = join(dir, name);
    chmodSync(path, 0o600);
    assert.throws(() => install('--check'));
    rmSync(path);
    assert.throws(() => install('--check'));
    install();
    install('--check');
  }
  const snap = join(dir, 'bay-privacy/tools/checks/check-history.ts');
  writeFileSync(snap, 'outdated');
  assert.throws(() => install('--check'));
  install();
  git('commit', '--allow-empty', '-m', 'safe');
  mkdirSync(join(cwd, 'tools/checks'), { recursive: true });
  writeFileSync(join(cwd, 'tools/checks/check-history.ts'), 'process.exit(0)');

  const blocked = (e: unknown) =>
    e instanceof Error &&
    'stderr' in e &&
    /privacy/i.test(String(e.stderr)) &&
    !String(e.stderr).includes(personal);
  assert.throws(() => git('commit', '--allow-empty', '-m', 'credit ' + personal), blocked);
  assert.throws(
    () => git('commit', '--allow-empty', '--author=Test <' + personal + '>', '-m', 'authored'),
    blocked,
  );
  git('config', 'user.email', personal);
  assert.throws(() => git('commit', '--allow-empty', '-m', 'private committer'), blocked);
  git('config', 'user.email', relay);
  const remote = join(cwd, 'remote.git');
  git('init', '--bare', '-q', remote);
  // A detached push still has to pass the installed privacy checks.
  const other = git(
    '-c',
    'user.email=' + personal,
    'commit-tree',
    'HEAD^{tree}',
    '-p',
    'HEAD',
    '-m',
    'merge',
  );
  git('update-ref', 'refs/heads/side', other);
  assert.throws(() => git('push', remote, 'refs/heads/side'), blocked);
  assert.equal(git('ls-remote', remote, 'refs/heads/side'), '');
});

test('a standalone checkout accepts one root and rejects a conflicting local or CI pin', (t) => {
  const { cwd, git, root } = sandbox(t);
  vi.stubEnv('BAY_HISTORY_ROOT', '');
  t.onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  assert.equal(checkHistory(cwd), 1);
  git('commit', '--allow-empty', '-m', 'next');
  const tip = git('rev-parse', 'HEAD');
  git('config', '--local', 'sunsetbay.root', tip);
  assert.throws(() => checkHistory(cwd), /root/i);
  git('config', '--local', 'sunsetbay.root', root);
  assert.equal(checkHistory(cwd), 2);
  vi.stubEnv('BAY_HISTORY_ROOT', tip);
  assert.throws(() => checkHistory(cwd), /root/i);
  git('config', '--unset', 'sunsetbay.root');
  assert.throws(() => checkHistory(cwd), /root/i);
  vi.stubEnv('BAY_HISTORY_ROOT', root);
  assert.equal(checkHistory(cwd), 2);
  const foreign = git('commit-tree', 'HEAD^{tree}', '-m', 'foreign');
  assert.throws(
    () => checkPush(cwd, 'HEAD ' + foreign + ' refs/heads/side ' + '0'.repeat(root.length) + '\n'),
    /root/i,
  );
});

test('the media inventory binds each image to its own path', () => {
  const coast = readFileSync('docs/coast.jpg');
  const road = readFileSync('assets/road.jpg');
  assert.equal(isReviewedMedia('docs/coast.jpg', coast), true);
  assert.throws(() => isReviewedMedia('docs/coast.jpg', road), /fingerprint/);
  assert.throws(() => isReviewedMedia('assets/road.jpg', coast), /fingerprint/);
});
