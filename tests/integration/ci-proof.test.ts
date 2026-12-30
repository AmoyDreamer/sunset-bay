import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext, vi } from 'vitest';
import { inWindow, verifyDocker } from '../../tools/checks/ci-proof.ts';

// Only the container boundary is simulated. Git, the cache and the host verifier are real.
const container = `set -eu
head=$(git rev-parse HEAD)
if [[ $# -gt 0 && "$1" == "--export" ]]; then
  echo export >> .git/runs
  exit 0
fi
if [[ $# -gt 0 && "$1" == "--software" ]]; then
  echo software >> .git/runs
  test ! -f .git/fail
  exit 0
fi
image=$(cat .git/runtime)
echo "CI runtime $image"
if [[ $# == 0 ]] && ! git diff --quiet HEAD; then
  echo 'Including tracked working changes.'
fi
echo "Testing $(git write-tree) on aarch64, Node v26"
if [[ "$image" == "$BAY_CI_REUSE" ]]; then
  echo fresh >> .git/runs
  if [[ -f .git/fail ]]; then exit 2; fi
  echo "Fresh checks passed for $head"
  exit 0
fi
echo full >> .git/runs
echo ' Tests  8 passed (8)'
echo '  13 passed (8s)'
if [[ -f .git/partial ]]; then exit 0; fi
echo 'Six seats online, co-op revision 11'
echo '  1 passed (2s)'
echo '1111111111111111111111111111111111111111111111111111111111111111  SunsetBay.html'
echo '2222222222222222222222222222222222222222222222222222222222222222  sunset-bay-1.0.0.zip'
echo '3333333333333333333333333333333333333333333333333333333333333333  sunset-bay-worker-1.0.0.zip'
echo "Tested commit $head"
echo 'Local verification complete.'
if [[ -f .git/fail ]]; then exit 2; fi
`;

function fixture(t: TestContext) {
  // Nested suite markers must never be mistaken for the outer Docker run's results.
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  t.onTestFinished(() => stdout.mockRestore());
  const dir = mkdtempSync(join(tmpdir(), 'bay-ci-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'checkout');
  const file = (name: string) => join(cwd, name);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  mkdirSync(file('tools/ci'), { recursive: true });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Reviewer');
  git('config', 'user.email', '42+tester@users.noreply.github.com');
  git('remote', 'add', 'origin', join(dir, 'origin.git'));
  for (const name of ['Dockerfile', 'docker.sh', 'verify.sh']) writeFileSync(file('tools/ci/' + name), '');
  writeFileSync(file('tools/ci/container.sh'), container);
  writeFileSync(file('package.json'), '{"version":"1.0.0"}');
  writeFileSync(file('package-lock.json'), '{"lockfileVersion":3}');
  writeFileSync(file('.git/runtime'), 'a'.repeat(64));
  git('add', 'tools/ci', 'package.json', 'package-lock.json');
  git('commit', '-qm', 'root');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('switch', '-qc', 'fix/topic');
  const change = (contents: string) => {
    writeFileSync(file('README.md'), contents);
    git('add', 'README.md');
  };
  change('Reviewed work');
  const commit = () => git('commit', '-qm', 'fix: reviewed [skip ci]');
  const merge = async (where = cwd) => {
    const head = git('rev-parse', 'HEAD');
    const result = await verifyDocker(where, [head], head);
    return !Buffer.isBuffer(result) && result.reused;
  };
  const runs = () => readFileSync(file('.git/runs'), 'utf8').trim().split('\n');
  return { cwd, git, file, change, commit, merge, runs, proof: file('.git/bay-ci.json') };
}

test('the exact direct child can reuse a tested patch without extending its lifetime', async (t) => {
  const { cwd, git, commit, merge, proof, file, runs } = fixture(t);
  await verifyDocker(cwd, []);
  const readProof = () => JSON.parse(readFileSync(proof, 'utf8')).proof;
  const original = readProof();
  for (const path of [proof, file('.git/bay-ci.key')]) assert.equal(statSync(path).mode & 0o077, 0);
  commit();
  assert.equal(await merge(), true);
  assert.equal(await merge(), true);
  assert.deepEqual(readProof(), { ...original, bound: git('rev-parse', 'HEAD') });
  git('commit', '--amend', '-qm', 'amended [skip ci]');
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'fresh', 'fresh', 'full']);
});

test('a patch cannot be inherited across an intermediate commit even if the tree matches', async (t) => {
  const { cwd, git, commit, merge, runs } = fixture(t);
  await verifyDocker(cwd, []);
  commit();
  git('commit', '--allow-empty', '-qm', 'another commit');
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'full']);
});

test('different contents and an extra commit with the same tree both force a full run', async (t) => {
  const { cwd, commit, change, git, merge, runs } = fixture(t);
  await verifyDocker(cwd, []);
  change('Different work');
  commit();
  assert.equal(await merge(), false);
  git('commit', '--allow-empty', '-qm', 'another commit');
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'full', 'full']);
});

test('manual acceptance stays full, and a runtime or branch change invalidates the match', async (t) => {
  const { cwd, git, commit, file, merge, runs } = fixture(t);
  commit();
  await verifyDocker(cwd, ['HEAD']);
  await verifyDocker(cwd, ['HEAD']);
  assert.equal(await merge(), true);
  writeFileSync(file('.git/runtime'), 'b'.repeat(64));
  assert.equal(await merge(), false);
  git('switch', '-qc', 'fix/other');
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'full', 'fresh', 'full', 'full']);
});

test('an edited proof and a copy of the entire checkout are not reusable', async (t) => {
  const { cwd, commit, merge, proof, runs } = fixture(t);
  commit();
  await verifyDocker(cwd, ['HEAD']);
  const other = join(cwd, '..', 'other');
  cpSync(cwd, other, { recursive: true });
  assert.equal(await merge(other), false);
  const data = JSON.parse(readFileSync(proof, 'utf8'));
  data.proof.tests.vitest++;
  writeFileSync(proof, JSON.stringify(data));
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'full']);
});

test('a changed main tip or origin forces a new acceptance for an otherwise identical candidate', async (t) => {
  const { cwd, git, commit, merge, runs } = fixture(t);
  commit();
  await verifyDocker(cwd, ['HEAD']);
  git('remote', 'set-url', 'origin', join(cwd, '..', 'other.git'));
  assert.equal(await merge(), false);
  git('update-ref', 'refs/heads/main', 'HEAD');
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'full', 'full']);
});

test('unsafe permissions and links cannot authorize reuse or overwrite a link target', async (t) => {
  const { cwd, commit, merge, proof, file, runs } = fixture(t);
  commit();
  await verifyDocker(cwd, ['HEAD']);
  chmodSync(proof, 0o644);
  assert.equal(await merge(), false);
  const key = file('.git/bay-ci.key');
  const target = file('.git/unrelated');
  const original = readFileSync(key);
  writeFileSync(target, original, { mode: 0o600 });
  rmSync(key);
  symlinkSync(target, key);
  assert.equal(await merge(), false);
  assert.ok(original.equals(readFileSync(target)));
  assert.deepEqual(runs(), ['full', 'full', 'full']);
});

test('software-only checks never refresh acceptance and a failure revokes it', async (t) => {
  const { cwd, commit, merge, proof, file, runs } = fixture(t);
  commit();
  await verifyDocker(cwd, ['HEAD']);
  const readProof = () => JSON.parse(readFileSync(proof, 'utf8')).proof;
  const original = readProof();
  await verifyDocker(cwd, ['--software']);
  assert.deepEqual(readProof(), original);
  writeFileSync(file('.git/fail'), '');
  await assert.rejects(verifyDocker(cwd, ['--software']));
  rmSync(file('.git/fail'));
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'software', 'software', 'full']);
});

test.for(['partial', 'fail', 'refresh'])(
  'a %s failure revokes the preceding successful run',
  async (mode, t) => {
    const { cwd, commit, merge, file, runs } = fixture(t);
    commit();
    await verifyDocker(cwd, ['HEAD']);
    const marker = file('.git/' + (mode === 'partial' ? 'partial' : 'fail'));
    writeFileSync(marker, '');
    await assert.rejects(mode === 'refresh' ? merge() : verifyDocker(cwd, ['HEAD']));
    rmSync(marker);
    assert.equal(await merge(), false);
    assert.deepEqual(runs(), ['full', mode === 'refresh' ? 'fresh' : 'full', 'full']);
  },
);

test('proofs expire exactly at 24 hours and a clock rollback cannot extend them', () => {
  const completed = Date.now();
  const expires = completed + 86_400_000;
  assert.ok(inWindow(completed, expires - 1));
  assert.ok(!inWindow(completed, expires));
  assert.ok(!inWindow(completed, completed - 1));
  assert.ok(!inWindow(NaN, completed));
});
test('an expired record or a release export forces fresh acceptance', async (t) => {
  const { cwd, git, commit, merge, runs } = fixture(t);
  commit();
  await verifyDocker(cwd, ['HEAD']);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86_400_000);
  t.onTestFinished(() => clock.mockRestore());
  assert.equal(await merge(), false);
  await verifyDocker(cwd, ['--export', git('rev-parse', 'HEAD')]);
  assert.equal(await merge(), false);
  assert.deepEqual(runs(), ['full', 'full', 'export', 'full']);
});
