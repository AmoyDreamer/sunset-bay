import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { checkIndexEntry } from '../../tools/checks/check-source.ts';

const read = (file: string) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const workflow = read('.github/workflows/ci.yml').split('\n  release:')[0]!;
const image = read('tools/ci/Dockerfile');

test('Docker runs every main-branch npm check in order, with the same job timeout', () => {
  const { scripts } = JSON.parse(read('package.json'));
  assert.equal(scripts['ci:docker'], 'bash tools/ci/docker.sh');
  const hosted = Array.from(workflow.matchAll(/^ +(?:- )?(?:run: )?(npm .+)$/gm), (m) => m[1]);
  const guest = read('tools/ci/verify.sh');
  const local = guest.replace('npm run verify:full', scripts['verify:full'].split(' && ').join('\n'));
  assert.deepEqual(local.match(/^npm .+$/gm), hosted);
  const preflight = Array.from(workflow.matchAll(/^ +(node tools\/checks\/.+)$/gm), (m) => m[1]);
  assert.deepEqual(guest.match(/^node tools\/checks\/.+$/gm), preflight);
  assert.ok(guest.includes('git . --log-opts="HEAD --full-history -m"'));
  assert.ok(guest.includes('dir ../source'));
  assert.ok(guest.includes('dir artifacts/release --max-archive-depth 3'));
  const refresh = guest.indexOf('if [[ $2 == refresh ]]');
  for (const command of [...preflight, 'git . --log-opts', 'dir ../source', 'npm ci', 'npm audit']) {
    assert.ok(guest.indexOf(command!) >= 0 && guest.indexOf(command!) < refresh);
  }
  assert.ok(refresh < guest.indexOf('npm run verify:full'));
  assert.ok(read('tools/ci/docker.sh').includes('exec node tools/checks/ci-proof.ts'));
  const timeout = workflow.match(/timeout-minutes: (\d+)/)![1];
  assert.ok(read('tools/ci/container.sh').includes(' ' + timeout + 'm bash verify.sh'));
  for (const file of ['docker.sh', 'container.sh', 'verify.sh']) {
    const parsed = spawnSync('bash', ['-n'], { input: read('tools/ci/' + file), encoding: 'utf8' });
    assert.equal(parsed.status, 0, parsed.stderr);
  }
});

test('the Ubuntu image pins the locked Chromium installer and the CI scanner', () => {
  checkIndexEntry('100644', 'tools/ci/Dockerfile');
  assert.throws(() => checkIndexEntry('100644', 'other/Dockerfile'));
  const pw = JSON.parse(read('package-lock.json')).packages['node_modules/playwright-core'];
  assert.ok(image.includes('ARG PW_VERSION=' + pw.version + '\n'));
  const hex = Buffer.from(pw.integrity.slice('sha512-'.length), 'base64').toString('hex');
  assert.ok(image.includes('ARG PW_SHA512=' + hex + '\n'));
  assert.ok(image.includes('FROM node:' + read('.nvmrc').trim() + '.'));
  assert.ok(image.includes(workflow.match(/gitleaks\/releases\/download\/v[\d.]+\//)![0]));
  assert.ok(image.includes('arch=x64; hash=' + workflow.match(/[a-f0-9]{64}/)![0]));
});

test('the local launcher refuses a remote engine and propagates a failed container exit', () => {
  // Stub the host tools. No daemon, checkout or network is required in CI.
  const stub = `
shasum() { return 127; }
git() {
  case "$2" in
    --show-toplevel) pwd ;;
    --verify) echo HEAD ;;
    --is-shallow-repository) echo false ;;
    rev-list) echo 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' ;;
    create) touch "$3" ;;
  esac
}
docker() {
  case "$1 $2" in
    "context show") echo test ;;
    "context inspect") echo "$ENDPOINT" ;;
    *)
      shift 2
      case "$1" in
        buildx) echo 'Driver: docker' ;;
        build) cat >/dev/null; echo test > "$5" ;;
        info) echo aarch64 ;;
        image) echo '["sha256:abc"] {"Env":[]} linux/arm64' ;;
        run) cat >/dev/null; echo "container ran $*"; return 91 ;;
      esac ;;
  esac
}
`;
  const run = (endpoint: string, platform = '', root = '', record = '') =>
    spawnSync('bash', ['--norc', '-c', stub + read('tools/ci/container.sh'), 'docker.sh', 'HEAD'], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        ENDPOINT: endpoint,
        DOCKER_DEFAULT_PLATFORM: platform,
        BAY_HISTORY_ROOT: root,
        BAY_CI_REUSE: record,
      },
    });
  const remote = run('ssh://ci.invalid');
  assert.equal(remote.status, 2);
  assert.doesNotMatch(remote.stdout, /container ran/);
  const wrongRoot = run('unix:///var/run/docker.sock', '', 'b'.repeat(40));
  assert.equal(wrongRoot.status, 2);
  assert.match(wrongRoot.stderr, /history root/);
  assert.doesNotMatch(wrongRoot.stdout, /container ran/);
  const local = run('unix:///var/run/docker.sock', '', 'a'.repeat(40));
  assert.match(local.stdout, /container ran/);
  assert.equal(local.status, 91);
  assert.doesNotMatch(local.stdout, /--ulimit/);
  const record = local.stdout.match(/^CI runtime ([a-f0-9]{64})$/m)![1]!;
  assert.match(local.stdout, /verify HEAD full/);
  assert.deepEqual(local.stderr.match(/^Local CI .+$/gm), ['Local CI (full) at HEAD']);
  const matched = run('unix:///var/run/docker.sock', '', '', record);
  assert.match(matched.stdout, /verify HEAD refresh/);
  assert.deepEqual(matched.stderr.match(/^Local CI .+$/gm), ['Local CI (refresh) at HEAD']);
  const emulated = run('unix:///var/run/docker.sock', 'linux/amd64', '', record);
  assert.match(emulated.stdout, /verify HEAD full/);
  assert.deepEqual(emulated.stderr.match(/^Local CI .+$/gm), ['Local CI (full) at HEAD']);
  assert.match(emulated.stdout, /--memory=8g .*--ulimit stack=-1:-1/);
  assert.equal(emulated.status, 91);
});
