// Only a trusted maintainer checkout may request Keychain access.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { github, type Request } from '../release/github.ts';

const security = '/usr/bin/security';
const service = 'sunset-bay-merge-readonly';

export function repository(url: string, sshOnly = false) {
  const match = /^(git@github\.com:|https:\/\/github\.com\/)([\w-]+\/[\w.-]+?)(?:\.git)?$/.exec(url);
  assert.ok(
    match &&
      !match[2]!.includes('..') &&
      !match[2]!.endsWith('.') &&
      (!sshOnly || match[1] === 'git@github.com:'),
    'Expected a single GitHub SSH origin',
  );
  return match[2]!;
}

export function keychainArgs(repo: string, create: boolean) {
  assert.equal(repository('git@github.com:' + repo + '.git'), repo);
  const pair = ['-s', service, '-a', repo];
  // With -w last, security prompts on the terminal. No password in argv,
  // shell history or Node's setup input. No overwrite and no trusted apps.
  return create
    ? ['add-generic-password', ...pair, '-T', '', '-w']
    : ['find-generic-password', ...pair, '-w'];
}

export function enroll(repo: string) {
  assert.ok(
    process.platform === 'darwin' && process.stdin.isTTY && process.stdout.isTTY,
    'Use a trusted interactive Mac terminal',
  );
  console.log(
    'Keychain account ' + repo + '. Enter only the fine-grained read-only token at the hidden prompt.',
  );
  try {
    execFileSync(security, keychainArgs(repo, true), { stdio: 'inherit' });
  } catch {
    throw new Error('Keychain setup stopped. Check for an existing item before retrying');
  }
}

function fromKeychain(repo: string) {
  assert.ok(process.platform === 'darwin', 'A Mac with Keychain access is required');
  try {
    return execFileSync(security, keychainArgs(repo, false), {
      stdio: 'pipe',
      encoding: 'utf8',
      maxBuffer: 1024,
      timeout: 90_000,
    }).trimEnd();
  } catch {
    throw new Error('Keychain item missing or unavailable. Check access or run the setup command');
  }
}

export function takeCredentials(env: NodeJS.ProcessEnv) {
  const token = env.BAY_MERGE_TOKEN;
  for (const key of ['BAY_MERGE_TOKEN', 'BAY_RELEASE_TOKEN', 'BAY_BILLING_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN'])
    delete env[key];
  return token;
}

// Resolve once, only after validating the repository. Never fall back on an
// unrelated login, send a write request or return API response bodies on error.
export function mergeReader(repo: string, load = fromKeychain, client = github): Request {
  assert.equal(repository('git@github.com:' + repo + '.git'), repo);
  const prefix = 'repos/' + repo;
  let request: Request | undefined;
  return async (path, method = 'GET', body, download) => {
    const suffix = path.slice(prefix.length);
    const allowed =
      ['', '/branches/main', '/actions/workflows', '/pulls?state=open&per_page=1'].includes(suffix) ||
      /^\/(?:git\/commits\/[a-f0-9]{40}|actions\/runs\?head_sha=[a-f0-9]{40}&per_page=1)$/.test(suffix);
    assert.ok(
      method === 'GET' && !body && !download && path.startsWith(prefix) && allowed,
      'Invalid GitHub read',
    );
    if (!request) {
      const token = load(repo);
      assert.ok(/^github_pat_[\w]+$/.test(token), 'Expected a fine grained personal access token');
      request = client(token);
    }
    try {
      return await request(path);
    } catch (e) {
      const status = e instanceof Error && /^GitHub request failed with HTTP (\d{3})$/.exec(e.message);
      if (status && status[1] === '401')
        throw new Error('GitHub rejected the token. Check expiry or revoke and replace it');
      if (status && (status[1] === '403' || status[1] === '404')) {
        const scope = suffix.split('/')[1];
        const name =
          scope === 'pulls'
            ? 'Pull requests'
            : scope === 'actions'
              ? 'Actions'
              : scope
                ? 'Contents'
                : 'Metadata';
        throw new Error('Check repository access, rate limits and read permission for ' + name);
      }
      throw new Error('GitHub read failed. Verify the network and service status');
    }
  };
}

export async function confirmRemote(check: () => Promise<void>, wait: (ms: number) => Promise<void> = delay) {
  await check();
  console.log('Remote snapshot matched. Rechecking in thirty seconds.');
  await wait(30_000);
  await check();
}
