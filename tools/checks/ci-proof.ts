// Host-only, single-record storage for the last full run. The local maintainer,
// checkout and Docker daemon must be trusted. Nothing here authorizes a push.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { lstatSync, mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { digest, evidence } from '../release/candidate.ts';
import { takeCredentials } from '../release/github.ts';

const ttl = 24 * 60 * 60 * 1000;
const hex = /^[a-f0-9]{64}$/;
type Proof = {
  schema: 1;
  scope: string;
  commit: string;
  tree: string;
  patch: boolean;
  bound?: string;
  runtime: string;
  completed: number;
  tests: ReturnType<typeof evidence>;
  artifacts: string[];
};

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trimEnd();
}

function directory(cwd: string) {
  return resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir'));
}

// A tree pins the tracked toolchain. Also bind the actual host-side scripts
// (read before checkout), the installed Node version and this particular clone.
function scope(cwd: string, dir: string) {
  const refs = git(cwd, 'for-each-ref', '--format=%(objectname)', 'refs/heads/main');
  const branch = git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (!refs || branch === 'HEAD') return '';
  const origin = git(cwd, 'remote').split('\n').includes('origin')
    ? git(cwd, 'remote', 'get-url', '--all', 'origin')
    : '';
  const { dev, ino } = lstatSync(dir);
  const inputs = ['docker.sh', 'container.sh', 'verify.sh', 'Dockerfile'].map((file) =>
    digest(readFileSync(join(cwd, 'tools/ci', file))),
  );
  for (const path of ['./ci-proof.ts', '../release/candidate.ts', '../release/github.ts']) {
    inputs.push(digest(readFileSync(new URL(path, import.meta.url))));
  }
  return digest(
    JSON.stringify([
      dir,
      dev,
      ino,
      cwd,
      process.version,
      process.arch,
      process.platform,
      refs,
      branch,
      origin,
      ...inputs,
      digest(readFileSync(join(cwd, 'package-lock.json'))),
    ]),
  );
}

function privateFile(path: string) {
  const s = lstatSync(path);
  assert.ok(
    s.isFile() && s.nlink === 1 && s.size < 16384 && !(s.mode & 0o077) && s.uid === process.getuid?.(),
  );
  return readFileSync(path);
}
function mac(key: Buffer, proof: Proof) {
  return createHmac('sha256', key).update(JSON.stringify(proof)).digest('hex');
}

export function inWindow(completed: number, now = Date.now()) {
  return Number.isSafeInteger(completed) && completed > 0 && now >= completed && now - completed < ttl;
}

function load(file: string, keyFile: string) {
  try {
    const key = privateFile(keyFile);
    const { proof, tag } = JSON.parse(privateFile(file).toString()) as { proof: Proof; tag: string };
    if (
      key.length === 32 &&
      mac(key, proof) === tag &&
      proof.schema === 1 &&
      hex.test(proof.runtime) &&
      inWindow(proof.completed)
    )
      return proof;
  } catch {
    // Missing, damaged or untrusted records are ordinary misses.
  }
  return undefined;
}

async function container(cwd: string, args: string[], expected = '') {
  const env = { ...process.env, BAY_CI_REUSE: expected };
  takeCredentials(env);
  const worker = spawn('bash', ['tools/ci/container.sh', ...args], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const log: Buffer[] = [];
  let size = 0;
  worker.stdout.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) worker.kill();
    else {
      log.push(chunk);
      process.stdout.write(chunk);
    }
  });
  const [code] = await once(worker, 'close');
  assert.ok(code === 0 && size <= 32 * 1024 * 1024, 'Docker verification failed');
  return Buffer.concat(log);
}

// Called under the existing merge lock. Only the merge CLI supplies a candidate.
// Invalidate before starting, so a failure or interrupted replacement cannot
// resurrect an older success. Publish the new key last, even after a cache hit.
type Reuse = {
  reused: true;
  tests: Proof['tests'];
  tree: string;
  head: string;
  completed: number;
  refreshSHA256: string;
};

export async function verifyDocker(cwd: string, args: string[], candidate?: string): Promise<Buffer | Reuse> {
  const dir = directory(cwd),
    file = join(dir, 'bay-ci.json'),
    keyFile = join(dir, 'bay-ci.key');
  function save(proof: Proof) {
    const key = randomBytes(32);
    const options = { mode: 0o600, flag: 'wx' };
    writeFileSync(file, JSON.stringify({ proof, tag: mac(key, proof) }) + '\n', options);
    writeFileSync(keyFile, key, options);
  }
  const software = args[0] === '--software';
  const prior = candidate || software ? load(file, keyFile) : undefined;
  rmSync(keyFile, { force: true });
  rmSync(file, { force: true });
  if (software) {
    const log = await container(cwd, args);
    if (prior && inWindow(prior.completed)) save(prior);
    return log;
  }
  if (args[0] === '--export') {
    // Stream export data directly. Only the release consumer enforces its wire limit.
    execFileSync('bash', ['tools/ci/container.sh', ...args], { cwd, stdio: 'inherit' });
    return Buffer.alloc(0);
  }

  const head = git(cwd, 'rev-parse', 'HEAD');
  const commit = git(cwd, 'rev-parse', '--verify', '--end-of-options', (args[0] ?? 'HEAD') + '^{commit}');
  const base = git(cwd, 'rev-parse', commit + '^{tree}');
  const stamp = scope(cwd, dir);
  if (candidate)
    assert.ok(candidate === head && candidate === commit && args.length === 1, 'Unexpected candidate');
  const hit =
    prior &&
    stamp &&
    prior.scope === stamp &&
    prior.tree === base &&
    (!prior.bound || prior.bound === head) &&
    (prior.patch ? git(cwd, 'show', '-s', '--format=%P', head) === prior.commit : head === prior.commit)
      ? prior
      : undefined;
  console.error(
    hit
      ? 'Checking local CI record and refreshing security checks.'
      : 'Running full local Docker CI at ' + commit,
  );
  const transcript = await container(cwd, args, hit?.runtime);
  const text = transcript.toString();
  const runtime = text.match(/^CI runtime ([a-f0-9]{64})$/m)?.[1];
  const tree = text.match(/^Testing ([a-f0-9]{40}) on /m)?.[1];
  assert.ok(runtime && tree && (!args.length || tree === base), 'Unexpected Docker inputs');
  assert.ok(git(cwd, 'rev-parse', 'HEAD') === head && scope(cwd, dir) === stamp, 'CI inputs changed');
  if (hit && runtime === hit.runtime) {
    assert.ok(
      tree === hit.tree && text.endsWith('Fresh checks passed for ' + head + '\n'),
      'Incomplete CI refresh',
    );
    if (!inWindow(hit.completed)) return verifyDocker(cwd, args);
    save({ ...hit, bound: head });
    console.log('Reused local full CI for ' + tree + '. Fresh security checks passed.');
    return {
      reused: true as const,
      tests: hit.tests,
      tree,
      head,
      completed: hit.completed,
      refreshSHA256: digest(transcript),
    };
  }
  assert.ok(
    text.endsWith('Tested commit ' + commit + '\nLocal verification complete.\n'),
    'Docker commit mismatch',
  );
  const tests = evidence(transcript, tree);
  const artifacts = text.match(
    /^([a-f0-9]{64})  SunsetBay\.html\n([a-f0-9]{64})  sunset-bay-([\d.]+)\.zip\n([a-f0-9]{64})  sunset-bay-worker-\3\.zip$/m,
  );
  assert.ok(artifacts, 'Missing distribution checksums');
  if (stamp && head === commit) {
    save({
      schema: 1,
      scope: stamp,
      commit,
      tree,
      patch: tree !== base,
      runtime,
      completed: Date.now(),
      tests,
      artifacts: [artifacts[1]!, artifacts[2]!, artifacts[4]!],
    });
    console.log('Recorded full CI for ' + tree + ' in this clone.');
  }
  return transcript;
}

if (import.meta.main) {
  takeCredentials(process.env);
  const cwd = process.cwd(),
    lock = join(directory(cwd), 'bay-merge.lock');
  try {
    mkdirSync(lock);
    try {
      await verifyDocker(cwd, process.argv.slice(2));
    } finally {
      rmdirSync(lock);
    }
  } catch (error) {
    console.error(
      (error as NodeJS.ErrnoException).code === 'EEXIST'
        ? 'Check for an active local CI or merge before removing a stale lock.'
        : 'Local Docker CI stopped. Check the Docker output and local Git state.',
    );
    process.exitCode = 1;
  }
}
