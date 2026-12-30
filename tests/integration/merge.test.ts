import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'vitest';
import { localMerge, hostedChecks, reviewId } from '../../tools/checks/merge.ts';
import { confirmRemote, keychainArgs, mergeReader, repository } from '../../tools/checks/merge-access.ts';
import { evidence } from '../../tools/release/candidate.ts';
import { takeCredentials } from '../../tools/release/github.ts';
import { checkMergeRefs } from '../../tools/checks/check-history.ts';

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'bay-merge-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'clone'),
    remote = join(dir, 'origin.git');
  mkdirSync(cwd);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Reviewer');
  git('config', 'user.email', '42+tester@users.noreply.github.com');
  git('commit', '--allow-empty', '-m', 'root');
  const base = git('rev-parse', 'HEAD');
  git('init', '-q', '--bare', '-b', 'main', remote);
  git('remote', 'add', 'origin', remote);
  git('push', 'origin', 'main');
  git('switch', '-q', '-c', 'feat/topic');
  writeFileSync(join(cwd, 'README.md'), 'Hello\n');
  // This synthetic history exercises Git's transport without a production baseline.
  // Installation and the immutable snapshot are covered in history.test.ts.
  mkdirSync(join(cwd, 'tools/ci'), { recursive: true });
  writeFileSync(join(cwd, 'tools/ci/install-privacy.sh'), 'test "$1" = --check\n');
  git('add', 'README.md', 'tools/ci');
  git('commit', '-m', 'docs: test [skip ci]');
  const head = git('rev-parse', 'HEAD'),
    tree = git('rev-parse', 'HEAD^{tree}');
  const suite = () =>
    Buffer.from(
      'Testing ' +
        tree +
        ' on aarch64, Node v26\n Tests  8 passed (8)\n  13 passed (8s)\nSix seats online, co-op revision 11\n  1 passed (2s)\nTested commit ' +
        head +
        '\nLocal verification complete.\n',
    );
  const flow = localMerge(cwd, base);
  const remoteMain = () => git('--git-dir=' + remote, 'rev-parse', 'refs/heads/main');
  return { cwd, git, remote, base, head, tree, suite, flow, remoteMain };
}

test('a reviewed fast-forward preserves the working branch and never writes to origin by default', async (t) => {
  const { flow, git, base, head, remoteMain, suite, cwd } = setup(t);
  const plan = flow.prepare();
  let runs = 0;
  const receipt = await flow.apply(reviewId(plan), () => {
    runs++;
    return suite();
  });
  assert.equal(runs, 1);
  assert.equal(git('rev-parse', 'main'), head);
  assert.equal(git('branch', '--show-current'), 'feat/topic');
  assert.equal(remoteMain(), base);
  assert.equal((await flow.verify(receipt)).head, head);
  assert.throws(() => flow.prepare());
  const path = join(cwd, '.git', 'bay-merge-' + receipt + '.json');
  const raw = readFileSync(path, 'utf8');
  assert.ok(!raw.includes(cwd) && !raw.includes('@') && raw.includes('coOpRevision'));
  writeFileSync(path, raw + ' ');
  await assert.rejects(flow.verify(receipt));
});

test('unreviewed heads, dirty changes and a failed or partial Docker run leave main alone', async (t) => {
  const { flow, git, base, suite, cwd } = setup(t);
  const id = reviewId(flow.prepare());
  await assert.rejects(flow.apply('0'.repeat(64), suite));
  await assert.rejects(
    flow.apply(id, () => {
      throw Error('container failed');
    }),
  );
  await assert.rejects(flow.apply(id, () => Buffer.from('Local verification complete.')));
  await assert.rejects(
    flow.apply(id, () => Buffer.from(suite().toString().replace('13 passed', '0 passed'))),
  );
  for (const oid of [git('rev-parse', 'HEAD'), git('rev-parse', 'HEAD^{tree}')])
    await assert.rejects(flow.apply(id, () => Buffer.from(suite().toString().replace(oid, '0'.repeat(40)))));
  writeFileSync(join(cwd, 'dirty'), 'pending');
  assert.throws(() => flow.prepare());
  rmSync(join(cwd, 'dirty'));
  git('commit', '--allow-empty', '-m', 'same tree, new identity');
  await assert.rejects(flow.apply(id, suite));
  assert.equal(git('rev-parse', 'main'), base);
});

test('rejects drift during CI, another checkout of main and personal attribution in intermediate commits', async (t) => {
  const { cwd, flow, git, base, suite } = setup(t);
  const id = reviewId(flow.prepare());
  await assert.rejects(
    flow.apply(id, () => {
      git('commit', '--allow-empty', '-m', 'drift');
      return suite();
    }),
  );
  assert.equal(git('rev-parse', 'main'), base);
  const other = join(cwd, '..', 'other');
  git('worktree', 'add', '-q', other, 'main');
  assert.throws(() => flow.prepare());
  git('worktree', 'remove', other);
  git('commit', '--allow-empty', '--author=Test <test@example.org>', '-m', 'intermediate');
  git('commit', '--allow-empty', '-m', 'clean');
  assert.throws(() => flow.prepare(), /identity/);
});

test('the pre-push check pins both old and new object ids for exactly two refs', () => {
  const base = 'a'.repeat(40),
    head = 'b'.repeat(40),
    topic = 'refs/heads/feat/topic';
  const main = head + ' ' + head + ' refs/heads/main ' + base + '\n';
  const side = head + ' ' + head + ' ' + topic + ' ' + '0'.repeat(40) + '\n';
  const guard = [base, head, topic].join(' ');
  checkMergeRefs(side + main, guard);
  for (const input of [
    main,
    side,
    main + side + side,
    main.replace(base, 'c'.repeat(40)) + side,
    main + side.replace(topic, 'refs/tags/v9'),
    main + side.replace('0'.repeat(40), base),
  ])
    assert.throws(() => checkMergeRefs(input, guard));
});

test('hosted verification checks the private repository, workflow policy, refs and both raw identities', async (t) => {
  const { flow, head, base, tree } = setup(t);
  const plan = flow.prepare();
  const identity = { email: '42+tester@users.noreply.github.com' };
  const data: Record<string, unknown> = {
    '': { private: true, full_name: 'demo/game', default_branch: 'main' },
    '/branches/main': { protected: false, commit: { sha: base } },
    '/pulls?state=open&per_page=1': [],
    '/actions/workflows': {
      total_count: 1,
      workflows: [{ path: '.github/workflows/ci.yml', state: 'active' }],
    },
    ['/git/commits/' + head]: { sha: head, tree: { sha: tree }, author: identity, committer: identity },
    ['/actions/runs?head_sha=' + head + '&per_page=1']: { total_count: 0 },
  };
  const check = (after = false) =>
    hostedChecks(
      plan,
      'demo/game',
      async (path, method) => {
        assert.ok(!method || method === 'GET');
        assert.ok(path.startsWith('repos/demo/game'));
        return data[path.slice('repos/demo/game'.length)];
      },
      after,
    );
  await check();
  for (const key of ['', '/branches/main', '/pulls?state=open&per_page=1', '/actions/workflows']) {
    const old = data[key];
    data[key] = [{}];
    await assert.rejects(check());
    data[key] = old;
  }
  data['/branches/main'] = { protected: false, commit: { sha: head } };
  await check(true);
  const workflow = '/actions/workflows';
  const active = data[workflow];
  data[workflow] = {
    total_count: 1,
    workflows: [{ path: '.github/workflows/ci.yml', state: 'disabled_manually' }],
  };
  await assert.rejects(check(true), /workflows/);
  data[workflow] = active;
  data['/pulls?state=open&per_page=1'] = [{ number: 1 }];
  await assert.rejects(check(true), /pull requests/);
  data['/pulls?state=open&per_page=1'] = [];
  for (const key of ['author', 'committer']) {
    data['/git/commits/' + head] = {
      sha: head,
      tree: { sha: tree },
      author: identity,
      committer: identity,
      [key]: { email: 'test@example.org' },
    };
    await assert.rejects(check(true));
  }
});

test('one atomic push updates a new topic and main only, and verification detects remote drift', async (t) => {
  const { flow, git, remote, remoteMain, base, head, suite } = setup(t);
  git('config', 'push.followTags', 'true');
  git('tag', '-a', 'v1.0.0', '-m', 'unchanged');
  const id = reviewId(flow.prepare());
  const receipt = await flow.apply(id, suite, 'local');
  assert.equal((await flow.verify(receipt)).head, head);
  assert.equal(remoteMain(), head);
  assert.equal(git('--git-dir=' + remote, 'rev-parse', 'refs/heads/feat/topic'), head);
  assert.equal(git('--git-dir=' + remote, 'tag', '--list'), '');
  await assert.rejects(flow.apply(id, suite, 'local'));
  git('--git-dir=' + remote, 'update-ref', 'refs/heads/feat/topic', base, head);
  await assert.rejects(flow.verify(receipt), /Origin moved/);
});
test('a rejected main update cannot leave the topic on the remote or advance local main', async (t) => {
  const { flow, git, remote, remoteMain, base, suite } = setup(t);
  writeFileSync(join(remote, 'hooks', 'update'), '#!/bin/sh\ntest "$1" != refs/heads/main\n', {
    mode: 0o700,
  });
  await assert.rejects(flow.apply(reviewId(flow.prepare()), suite, 'local'));
  assert.equal(remoteMain(), base);
  assert.equal(git('rev-parse', 'main'), base);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/feat/topic'), '');
});
test('a concurrent push, a second destination or a mismatched remote cannot receive a reviewed update', async (t) => {
  const { flow, git, remote, remoteMain, base, head, suite } = setup(t);
  const id = reviewId(flow.prepare());
  await assert.rejects(flow.apply(id, suite, 'demo/game'));
  await assert.rejects(
    flow.apply(
      id,
      () => {
        git('push', 'origin', head + ':refs/heads/main');
        return suite();
      },
      'local',
    ),
  );
  assert.equal(remoteMain(), head);
  assert.equal(git('rev-parse', 'main'), base);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/feat/topic'), '');
  git('update-ref', 'refs/remotes/origin/main', base);
  git('remote', 'set-url', '--add', '--push', 'origin', remote);
  git('remote', 'set-url', '--add', '--push', 'origin', remote + '-other');
  assert.throws(() => flow.prepare(), /origin/);
});
test('refuses a divergent main, merge in progress, stale tracking ref and concurrent lock', async (t) => {
  const { flow, git, base, head, cwd, suite } = setup(t);
  const id = reviewId(flow.prepare());
  const busy = join(cwd, '.git', 'bay-merge.lock');
  mkdirSync(busy);
  await assert.rejects(flow.apply(id, suite));
  rmSync(busy, { recursive: true });
  const merging = join(cwd, '.git', 'MERGE_HEAD');
  writeFileSync(merging, base + '\n');
  assert.throws(() => flow.prepare());
  rmSync(merging);
  git('update-ref', 'refs/remotes/origin/main', head);
  assert.throws(() => flow.prepare());
  const other = git('commit-tree', 'HEAD^{tree}', '-p', base, '-m', 'different branch');
  git('update-ref', 'refs/heads/main', other);
  git('update-ref', 'refs/remotes/origin/main', other);
  assert.throws(() => flow.prepare());
});
test('no push without skip marker, or when workflow definitions have changed', async (t) => {
  const { flow, git, cwd, remoteMain, base, suite } = setup(t);
  git('commit', '--allow-empty', '-m', 'unmarked');
  await assert.rejects(flow.apply(reviewId(flow.prepare()), suite, 'local'), /skip ci/);
  mkdirSync(join(cwd, '.github/workflows'), { recursive: true });
  writeFileSync(join(cwd, '.github/workflows/ci.yml'), 'name: changed\n');
  git('add', '.github');
  git('commit', '-m', 'workflow [skip ci]');
  let tested = false;
  await assert.rejects(
    flow.apply(
      reviewId(flow.prepare()),
      () => {
        tested = true;
        return suite();
      },
      'local',
    ),
  );
  assert.equal(tested, false);
  assert.equal(remoteMain(), base);
});

test('both push commands require SSH and run the same checks before approval', (t) => {
  const { cwd, git, base, remoteMain } = setup(t);
  const cli = fileURLToPath(new URL('../../tools/checks/merge.ts', import.meta.url));
  // Invalid approval stops before any credential read or remote request.
  const run = (...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH },
    });
    assert.equal(result.status, 1);
    return result.stderr;
  };
  const legacy = (repo: string) => run('apply', 'invalid', '--push', repo);
  writeFileSync(join(cwd, '.nvmrc'), process.versions.node.split('.')[0]! + '\n');
  writeFileSync(join(cwd, 'tools/ci/docker.sh'), 'exit 7\n');
  assert.match(legacy('local'), /SSH origin/);
  assert.match(run('safe', '--rehearsal', 'invalid'), /Docker socket/);
  git('remote', 'set-url', 'origin', 'https://github.com/demo/game.git');
  assert.match(legacy('demo/game'), /SSH origin/);
  git('remote', 'set-url', 'origin', 'git@github.com:demo/game.git');
  assert.match(legacy('demo/other'), /destination/);
  assert.match(legacy('local'), /destination/);
  assert.match(legacy('demo/game'), /Docker socket/);
  assert.match(run('safe', 'invalid'), /Docker socket/);
  writeFileSync(join(cwd, 'tools/ci/docker.sh'), 'test "$1" = --doctor\n');
  assert.match(legacy('demo/game'), /invalid review approval/);
  assert.match(run('safe', 'invalid'), /invalid review approval/);
  assert.equal(remoteMain(), base);
});

test('a damaged receipt after transport stops the local fast-forward', async (t) => {
  const { flow, git, remote, remoteMain, base, head, suite } = setup(t);
  writeFileSync(
    join(remote, 'hooks', 'post-receive'),
    '#!/bin/sh\nfor f in ../clone/.git/bay-merge-*.json; do echo changed >> "$f"; done\n',
    { mode: 0o700 },
  );
  await assert.rejects(flow.apply(reviewId(flow.prepare()), suite, 'local'), /Receipt changed/);
  assert.equal(remoteMain(), head);
  assert.equal(git('rev-parse', 'main'), base);
});

test('Keychain setup uses the exact SSH repository and an interactive, non-overwriting prompt', () => {
  const repo = repository('git@github.com:demo/game.git', true);
  assert.equal(repo, 'demo/game');
  for (const url of [
    'https://github.com/demo/game',
    'git@github.com:demo/../game',
    'git@github.com.test:demo/game',
    'git@github.com:demo/game.git\nother',
    'file:///tmp/remote',
    'git@github.com:demo/..',
  ])
    assert.throws(() => repository(url, true));
  assert.deepEqual(keychainArgs(repo, true), [
    'add-generic-password',
    '-s',
    'sunset-bay-merge-readonly',
    '-a',
    repo,
    '-T',
    '',
    '-w',
  ]);
  assert.deepEqual(keychainArgs(repo, false), [
    'find-generic-password',
    '-s',
    'sunset-bay-merge-readonly',
    '-a',
    repo,
    '-w',
  ]);
  assert.notDeepEqual(keychainArgs(repo, false), keychainArgs('demo/second', false));
});

test('the reader loads one credential lazily and only sends GET to the selected repository', async () => {
  let loads = 0,
    hits = 0;
  const read = mergeReader(
    'demo/game',
    (repo) => {
      assert.equal(repo, 'demo/game');
      loads++;
      return 'github_pat_' + 'fixture';
    },
    () =>
      async (path, method = 'GET') => {
        hits++;
        assert.equal(method, 'GET');
        return path;
      },
  );
  for (const path of [
    'repos/demo/game2',
    'repos/demo/game/releases',
    'repos/demo/game/actions/workflows?unexpected=true',
    'repos/demo/other',
    'repos/demo/game/../other',
    'repos/demo/game/%2e%2e/other',
    'user',
  ])
    await assert.rejects(read(path));
  await assert.rejects(read('repos/demo/game', 'POST'));
  await assert.rejects(read('repos/demo/game', 'PATCH', {}));
  await assert.rejects(read('repos/demo/game', 'GET', {}, true));
  assert.equal(loads, 0);
  await read('repos/demo/game');
  await read('repos/demo/game/actions/workflows');
  await read('repos/demo/game/branches/main');
  await read('repos/demo/game/pulls?state=open&per_page=1');
  await read('repos/demo/game/git/commits/' + 'a'.repeat(40));
  await read('repos/demo/game/actions/runs?head_sha=' + 'a'.repeat(40) + '&per_page=1');
  assert.equal(loads, 1);
  assert.equal(hits, 6);
});

test('unavailable, invalid or revoked credentials cannot silently switch identities or disclose errors', async () => {
  const repo = 'demo/game',
    path = 'repos/' + repo + '/actions/workflows';
  for (const load of [
    () => '',
    () => 'classic',
    () => {
      throw Error('denied');
    },
  ]) {
    let called = false;
    const read = mergeReader(repo, load, () => async () => {
      called = true;
    });
    await assert.rejects(read(path));
    assert.ok(!called);
  }
  for (const [error, expected] of [
    ['GitHub request failed with HTTP 401', /expiry/],
    ['GitHub request failed with HTTP 403', /Actions/],
    ['GitHub request failed with HTTP 404', /Actions/],
    ['private diagnostic', /^Error: GitHub read failed. Verify the network and service status$/],
  ] as const) {
    const read = mergeReader(
      repo,
      () => 'github_pat_' + 'fixture',
      () => async () => {
        throw Error(error);
      },
    );
    await assert.rejects(read(path), expected);
  }
});

test('all supported bearer credentials leave the environment before any subprocess', () => {
  const env = {
    BAY_MERGE_TOKEN: 'merge',
    BAY_RELEASE_TOKEN: 'release',
    BAY_BILLING_TOKEN: 'bill',
    GH_TOKEN: 'gh',
    GITHUB_TOKEN: 'other',
    PATH: 'keep',
  };
  assert.deepEqual(takeCredentials(env), { merge: 'merge', release: 'release', billing: 'bill' });
  assert.deepEqual(env, { PATH: 'keep' });
});

test('delayed verification catches a late run and never sleeps after a failed first read', async () => {
  const events: string[] = [];
  const wait = async (ms: number) => {
    events.push(String(ms));
  };
  await confirmRemote(async () => {
    events.push('ok');
  }, wait);
  assert.deepEqual(events, ['ok', '30000', 'ok']);
  events.length = 0;
  await assert.rejects(
    confirmRemote(async () => {
      if (events.length) throw Error('late run');
      events.push('first');
    }, wait),
    /late run/,
  );
  assert.deepEqual(events, ['first', '30000']);
  events.length = 0;
  await assert.rejects(
    confirmRemote(async () => {
      throw Error('offline');
    }, wait),
    /offline/,
  );
  assert.deepEqual(events, []);
});

test('lost acknowledgement recovery proves both refs and only repairs the local fast-forward', async (t) => {
  const { flow, git, head, base, suite, remote, cwd } = setup(t);
  const id = await flow.apply(reviewId(flow.prepare()), suite, 'local');
  git('update-ref', 'refs/heads/main', base, head);
  git('update-ref', 'refs/remotes/origin/main', base, head);
  const marker = join(cwd, '..', 'push.attempt');
  writeFileSync(join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\ntouch ../push.attempt\nexit 1\n', {
    mode: 0o700,
  });
  const before = git('ls-remote', 'origin');
  await assert.rejects(flow.verify(id), /Reconcile/);
  assert.equal((await flow.recover(id)).head, head);
  assert.equal(git('rev-parse', 'main'), head);
  assert.equal(git('rev-parse', 'origin/main'), head);
  await flow.recover(id);
  assert.equal(git('ls-remote', 'origin'), before);
  assert.throws(() => readFileSync(marker), /ENOENT/);
});

test('recovery refuses changed refs, a different checkout, a modified receipt and local-only acceptance', async (t) => {
  const { flow, git, head, base, suite, remote, cwd } = setup(t);
  const id = await flow.apply(reviewId(flow.prepare()), suite, 'local');
  git('update-ref', 'refs/heads/main', base, head);
  const branch = 'refs/heads/feat/topic';
  git('--git-dir=' + remote, 'update-ref', branch, base, head);
  await assert.rejects(flow.recover(id), /Origin moved/);
  git('--git-dir=' + remote, 'update-ref', branch, head, base);
  git('switch', '-q', '-c', 'different');
  await assert.rejects(flow.recover(id), /Checkout changed/);
  git('switch', '-q', 'feat/topic');
  writeFileSync(join(cwd, '.git', 'bay-merge-' + id + '.json'), '{}');
  await assert.rejects(flow.recover(id), /Receipt changed/);
  assert.equal(git('rev-parse', 'main'), base);
  const second = setup(t);
  const local = await second.flow.apply(reviewId(second.flow.prepare()), second.suite);
  await assert.rejects(second.flow.recover(local), /remote receipt/);
});

test('the local doctor needs no bearer credential, fails closed on tooling errors and cannot push', async (t) => {
  const { flow, cwd, base, remoteMain, git } = setup(t);
  writeFileSync(join(cwd, '.nvmrc'), process.versions.node.split('.')[0]! + '\n');
  writeFileSync(join(cwd, 'tools/ci/docker.sh'), 'test "$1" = --doctor\n');
  git('add', '.nvmrc', 'tools/ci/docker.sh');
  git('commit', '-m', 'test doctor');
  await flow.doctor();
  assert.throws(() => flow.githubRepo(), /SSH origin/);
  await assert.rejects(
    flow.doctor('demo/game', async () => {
      throw Error('unexpected read');
    }),
    /SSH origin/,
  );
  writeFileSync(join(cwd, 'tools/ci/docker.sh'), 'exit 2\n');
  await assert.rejects(flow.doctor(), /Docker/);
  assert.equal(remoteMain(), base);
});

test('baseline verification accepts historical CI on main while candidate verification rejects it', async (t) => {
  const { flow, base, git } = setup(t);
  const plan = { ...flow.prepare(), head: base, tree: git('rev-parse', 'main^{tree}') };
  const identity = { email: '42+tester@users.noreply.github.com' };
  const data: Record<string, unknown> = {
    '': { private: true, full_name: 'demo/game', default_branch: 'main' },
    '/branches/main': { protected: false, commit: { sha: base } },
    '/pulls?state=open&per_page=1': [],
    '/actions/workflows': {
      total_count: 1,
      workflows: [{ path: '.github/workflows/ci.yml', state: 'active' }],
    },
    ['/git/commits/' + base]: { sha: base, tree: { sha: plan.tree }, author: identity, committer: identity },
    ['/actions/runs?head_sha=' + base + '&per_page=1']: { total_count: 1 },
  };
  const read = mergeReader(
    'demo/game',
    () => 'github_pat_' + 'fixture',
    () => async (path) => data[path.slice('repos/demo/game'.length)],
  );
  assert.deepEqual(await hostedChecks(plan, 'demo/game', read, true, true), [identity.email, identity.email]);
  await assert.rejects(hostedChecks(plan, 'demo/game', read, true), /Unexpected hosted run/);
});

test('reuse requires a current review, matching inputs and exclusive access before merging', async (t) => {
  const { flow, cwd, base, head, tree, remoteMain, git, suite } = setup(t);
  const id = reviewId(flow.prepare());
  const proof = {
    reused: true as const,
    head,
    tree,
    tests: evidence(suite(), tree),
    completed: Date.now(),
    refreshSHA256: 'e'.repeat(64),
  };
  const never = () => assert.fail('unexpected Docker call');
  await assert.rejects(flow.apply('0'.repeat(64), never, 'local'), /approval missing/);
  const lock = join(cwd, '.git', 'bay-merge.lock');
  mkdirSync(lock);
  await assert.rejects(flow.apply(id, never), /EEXIST/);
  rmSync(lock, { recursive: true });
  for (const mismatch of [{ head: base }, { tree: base }]) {
    await assert.rejects(
      flow.apply(id, async () => ({ ...proof, ...mismatch })),
      /Wrong verified inputs/,
    );
  }
  await assert.rejects(
    flow.apply(id, async () => ({ ...proof, completed: 1 }), 'local'),
    /expired/,
  );
  assert.equal(git('rev-parse', 'main'), base);
  const receipt = await flow.apply(id, async () => proof);
  assert.equal((await flow.verify(receipt)).head, head);
  const saved = JSON.parse(readFileSync(join(cwd, '.git', 'bay-merge-' + receipt + '.json'), 'utf8'));
  assert.deepEqual(saved.reuse, { completed: proof.completed, refreshSHA256: proof.refreshSHA256 });
  assert.deepEqual(saved.tests, proof.tests);
  assert.equal(remoteMain(), base);
});
