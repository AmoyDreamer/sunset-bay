// Trusted maintainer checkouts only. A review id identifies the exact diff,
// a receipt records a completed suite. Neither is a reusable push credential.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { inWindow, verifyDocker } from './ci-proof.ts';
import { existsSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { digest, evidence } from '../release/candidate.ts';
import { takeCredentials, type Request } from '../release/github.ts';
import { confirmRemote, enroll, mergeReader, repository } from './merge-access.ts';
import { checkHistory, checkIdentity, checkLocalIdentity } from './check-history.ts';
import { checkText } from './check-deployment.ts';

type Plan = { base: string; head: string; tree: string; branch: string; origin: string };
const hash = /^[0-9a-f]{64}$/;
const main = 'refs/heads/main';
export const reviewId = (plan: Plan) => digest(JSON.stringify(plan));

export async function hostedChecks(
  plan: Plan,
  repo: string,
  read: Request,
  after: boolean,
  baseline = false,
) {
  const get = (part: string) => read('repos/' + repo + part);
  const info = (await get('')) as { private: boolean; full_name: string; default_branch: string };
  assert.ok(
    info.private === true && info.full_name === repo && info.default_branch === 'main',
    'Expected the named private repository',
  );
  const branch = (await get('/branches/main')) as { protected: boolean; commit: { sha: string } };
  assert.ok(
    branch.protected === false && branch.commit.sha === (after ? plan.head : plan.base),
    'Main is protected or changed',
  );
  const runs = (await get('/actions/runs?head_sha=' + plan.head + '&per_page=1')) as { total_count: number };
  assert.ok(
    Number.isSafeInteger(runs.total_count) && runs.total_count >= 0 && (baseline || runs.total_count === 0),
    'Unexpected hosted run for candidate',
  );
  let identities: string[] | undefined;
  if (after) {
    const remote = (await get('/git/commits/' + plan.head)) as {
      sha: string;
      tree: { sha: string };
      author: { email: string };
      committer: { email: string };
    };
    assert.ok(remote.sha === plan.head && remote.tree.sha === plan.tree, 'Hosted commit or tree mismatch');
    checkIdentity(remote.author.email);
    checkIdentity(remote.committer.email);
    identities = [remote.author.email, remote.committer.email];
  }
  const open = await get('/pulls?state=open&per_page=1');
  const workflows = (await get('/actions/workflows')) as {
    total_count: number;
    workflows: { path: string; state: string }[];
  };
  assert.ok(Array.isArray(open) && open.length === 0, 'Review open pull requests first');
  assert.ok(
    workflows.total_count === 1 &&
      workflows.workflows.length === 1 &&
      workflows.workflows[0]?.path === '.github/workflows/ci.yml' &&
      workflows.workflows[0].state === 'active',
    'Review hosted workflows first',
  );
  return identities;
}

export function localMerge(cwd: string, expectedRoot?: string) {
  function run(cmd: string, args: string[], guard?: string) {
    return execFileSync(cmd, args, {
      cwd,
      stdio: 'pipe',
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      env: guard ? { ...process.env, BAY_MERGE_REFS: guard } : process.env,
    }).trimEnd();
  }
  const git = (...args: string[]) => run('git', ['--no-replace-objects', ...args]);
  const common = resolve(cwd, git('rev-parse', '--git-common-dir'));
  const dest = () => {
    const url = git('remote', 'get-url', '--all', 'origin');
    assert.ok(
      url &&
        !/[\r\n]/.test(url) &&
        git('remote', 'get-url', '--push', '--all', 'origin') === url &&
        git('config', '--bool', '--default=false', '--get', 'remote.origin.mirror') === 'false',
      'Expected a single matching origin',
    );
    return url;
  };
  function checkHooks() {
    try {
      run('bash', ['tools/ci/install-privacy.sh', '--check']);
    } catch {
      throw new Error('Review and refresh local privacy hooks before pushing');
    }
  }
  function checkTools() {
    assert.ok(
      process.versions.node.split('.')[0] === readFileSync(join(cwd, '.nvmrc'), 'utf8').trim(),
      'Use the pinned Node version',
    );
    checkHooks();
    try {
      console.log(run('bash', ['tools/ci/docker.sh', '--doctor']));
    } catch {
      throw new Error('Check the local Docker socket, Linux engine and built in builder');
    }
  }
  const githubRepo = () => repository(dest(), true);
  function requireClean() {
    assert.ok(!git('status', '--porcelain=v1', '--untracked-files=all'), 'Clean checkout required');
    const branch = git('symbolic-ref', 'HEAD');
    assert.ok(/^refs\/heads\/[a-zA-Z0-9][\w./-]*$/.test(branch) && branch !== main, 'Use a topic branch');
    checkText('branch', branch);
    assert.ok(
      !git('for-each-ref', '--format=%(worktreepath)%(symref)', main),
      'Main must be a free local branch',
    );
    for (const state of [
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'REVERT_HEAD',
      'rebase-merge',
      'rebase-apply',
      'sequencer',
      'BISECT_LOG',
    ])
      assert.ok(
        !existsSync(resolve(cwd, git('rev-parse', '--git-path', state))),
        'Finish the current Git operation',
      );
    return branch;
  }
  function prepare(): Plan {
    const branch = requireClean();
    const head = git('rev-parse', 'HEAD'),
      base = git('rev-parse', main);
    assert.ok(
      head !== base && base === git('rev-parse', 'refs/remotes/origin/main'),
      'Refresh and reconcile main first',
    );
    git('merge-base', '--is-ancestor', base, head);
    git('diff', '--no-ext-diff', '--no-textconv', '--check', base, head, '--');
    checkLocalIdentity(cwd);
    checkHistory(cwd, expectedRoot, { allRefs: true });
    assert.ok(git('rev-parse', 'HEAD') === head, 'Checkout changed during review');
    return { base, head, tree: git('rev-parse', head + '^{tree}'), branch, origin: digest(dest()) };
  }
  function describe(plan: Plan) {
    const { base, head, branch, tree } = plan;
    console.log(branch + '\nBase ' + base + '\nHead ' + head + '\nTree ' + tree);
    console.log(git('diff', '--no-ext-diff', '--no-textconv', '--stat', base, head, '--'));
    console.log('Commits ' + git('rev-list', '--count', base + '..' + head));
    if (
      git(
        'diff',
        '--name-only',
        base,
        head,
        '--',
        '.github',
        'tools',
        'package*.json',
        'drizzle',
        'AGENTS.md',
      )
    )
      console.log(
        'Inspect changes to tooling, CI, dependencies or migrations before running project commands.',
      );
    console.log(
      'Review each commit locally with git log --no-ext-diff --no-textconv -p ' + base + '..' + head,
    );
    console.log('Review ID ' + reviewId(plan));
  }
  const receiptPath = (id: string) => {
    assert.ok(hash.test(id), 'Expected a receipt digest');
    return join(common, 'bay-merge-' + id + '.json');
  };
  function remoteHeads(plan: Plan, after: boolean) {
    const url = dest();
    assert.ok(digest(url) === plan.origin, 'Origin changed');
    const refs = git('ls-remote', '--refs', 'origin', main, plan.branch).split('\n').sort();
    const expected = after
      ? [plan.head + '\t' + main, plan.head + '\t' + plan.branch]
      : [plan.base + '\t' + main];
    assert.deepEqual(refs, expected.sort(), 'Origin moved or topic already exists');
  }
  async function hosted(plan: Plan, target: string, read: Request, after: boolean, baseline = false) {
    const trusted = await hostedChecks(plan, target, read, after, baseline);
    if (after) {
      const emails = git('log', '-1', '--format=%ae%x00%ce', plan.head).split('\0');
      assert.ok(
        trusted && trusted.length === emails.length && trusted.every((v, i) => emails[i] === v),
        'Hosted attribution differs from the reviewed commit',
      );
    }
  }

  async function doctor(repo?: string, read?: Request) {
    checkTools();
    checkLocalIdentity(cwd);
    checkHistory(cwd, expectedRoot, { allRefs: true });
    assert.ok(!git('status', '--porcelain', '--untracked-files=all'), 'Clean checkout required');
    console.log('Git history, identity and privacy hooks passed.');
    if (!repo) return;
    assert.ok(repo === githubRepo() && read, 'Check GitHub SSH origin');
    const base = git('rev-parse', main);
    assert.ok(base === git('rev-parse', 'refs/remotes/origin/main'), 'Refresh and reconcile main first');
    assert.ok(
      git('ls-remote', '--refs', 'origin', main) === base + '\t' + main,
      'Check SSH access and remote main',
    );
    await hosted(
      { base, head: base, branch: main, tree: git('rev-parse', base + '^{tree}'), origin: digest(dest()) },
      repo,
      read,
      true,
      true,
    );
    console.log('Private GitHub repository, SSH read, base identity, pull requests and Actions verified.');
  }

  async function remote(plan: Plan, target: string, after: boolean, read?: Request) {
    const url = dest();
    assert.ok(digest(url) === plan.origin, 'Origin changed');
    if (target === 'local') {
      assert.ok(
        isAbsolute(url) && git('--git-dir=' + url, 'rev-parse', '--is-bare-repository') === 'true',
        'Expected an absolute local bare origin',
      );
    } else {
      // New writes require SSH. Recovery can still inspect historical HTTPS receipts.
      assert.ok(repository(url, !after) === target && read, 'Check the named GitHub origin and read token');
      await hosted(plan, target, read, after);
    }
    remoteHeads(plan, after);
    if (!after) {
      assert.ok(
        git('log', '-1', '--format=%s', plan.head).includes('[skip ci]'),
        'Review a head with the skip ci marker',
      );
      git('diff', '--quiet', '--no-ext-diff', plan.base, plan.head, '--', '.github/workflows');
      checkHooks();
    }
  }

  async function confirmed(plan: Plan, target: string, read?: Request) {
    const check = () => remote(plan, target, true, read);
    if (target === 'local') await check();
    else await confirmRemote(check);
  }

  function advance(plan: Plan) {
    assert.ok(
      requireClean() === plan.branch &&
        git('rev-parse', 'HEAD') === plan.head &&
        digest(dest()) === plan.origin,
      'Checkout changed',
    );
    git('update-ref', '--no-deref', '-m', 'reviewed fast-forward', main, plan.head, plan.base);
    assert.ok(git('rev-parse', main) === plan.head, 'Verify local main');
  }

  async function apply(
    id: string,
    docker: (head: string) => Buffer | ReturnType<typeof verifyDocker>,
    target?: string,
    read?: Request,
  ) {
    const lock = join(common, 'bay-merge.lock');
    mkdirSync(lock);
    try {
      const plan = prepare();
      const { base, head, tree, branch } = plan;
      assert.ok(hash.test(id) && reviewId(plan) === id, 'Review changed or approval missing');
      if (target) await remote(plan, target, false, read);
      const result = await docker(head);
      const reuse = Buffer.isBuffer(result) ? undefined : result;
      if (Buffer.isBuffer(result)) {
        assert.ok(result.toString().includes('Tested commit ' + head + '\n'), 'Docker commit mismatch');
      } else {
        assert.ok(result.reused && result.head === head && result.tree === tree, 'Wrong verified inputs');
      }
      const tests = Buffer.isBuffer(result) ? evidence(result, tree) : result.tests;
      assert.deepEqual(prepare(), plan, 'Review changed during verification');
      if (target) {
        await remote(plan, target, false, read);
        assert.ok(
          requireClean() === branch &&
            git('rev-parse', main) === base &&
            git('rev-parse', 'HEAD') === head &&
            digest(dest()) === plan.origin,
          'Checkout changed before push',
        );
      }
      if (reuse) assert.ok(inWindow(reuse.completed), 'CI record expired before merge');
      const raw =
        JSON.stringify(
          {
            schema: 1,
            plan,
            review: id,
            tests,
            ...(reuse && { reuse: { completed: reuse.completed, refreshSHA256: reuse.refreshSHA256 } }),
            suite: 'verify:full',
            target: target ?? null,
            time: new Date().toISOString(),
          },
          null,
          2,
        ) + '\n';
      const receipt = digest(raw);
      writeFileSync(receiptPath(receipt), raw, { mode: 0o600, flag: 'wx' });
      console.log('Docker passed. Verification receipt ' + receipt);
      if (target) {
        // Send only immutable tips. The installed hook checks the server's
        // advertised old values, and the server accepts both updates or neither.
        console.log(
          'If interrupted run npm run merge:recover -- ' + receipt + ' after checking remote state.',
        );
        run(
          'git',
          [
            '--no-replace-objects',
            'push',
            '--atomic',
            '--no-follow-tags',
            '--recurse-submodules=no',
            'origin',
            head + ':' + branch,
            head + ':' + main,
          ],
          [base, head, branch].join(' '),
        );
        await confirmed(plan, target, read);
        // A push can succeed while its local receipt is lost or changed.
        receiptData(receipt);
      }
      advance(plan);
      if (target) await verify(receipt, read);
      return receipt;
    } finally {
      rmdirSync(lock);
    }
  }
  function receiptData(id: string) {
    const raw = readFileSync(receiptPath(id), 'utf8');
    assert.ok(digest(raw) === id, 'Receipt changed');
    const { plan, review, target } = JSON.parse(raw) as { plan: Plan; review: string; target: string | null };
    assert.ok(
      reviewId(plan) === review && git('rev-parse', plan.head + '^{tree}') === plan.tree,
      'Review mismatch',
    );
    git('merge-base', '--is-ancestor', plan.base, plan.head);
    assert.ok(digest(dest()) === plan.origin, 'Origin changed');
    return { plan, target };
  }
  async function verify(id: string, read?: Request) {
    const { plan, target } = receiptData(id);
    const tip = git('rev-parse', main);
    if (target) await remote(plan, target, true, read);
    assert.ok(
      tip === plan.head,
      target ? 'Remote matches. Reconcile local main separately' : 'Local main changed',
    );
    checkHistory(cwd, expectedRoot, { allRefs: true });
    return plan;
  }
  // Reconcile a successful push after a lost acknowledgement. A receipt
  // never authorizes another push. Recovery cannot write any remote ref.
  async function recover(id: string, read?: Request) {
    const lock = join(common, 'bay-merge.lock');
    mkdirSync(lock);
    try {
      const { plan, target } = receiptData(id);
      assert.ok(target, 'Recovery requires a remote receipt');
      const tip = git('rev-parse', main);
      assert.ok(tip === plan.base || tip === plan.head, 'Local main diverged');
      checkHistory(cwd, expectedRoot, { allRefs: true });
      if (tip === plan.base)
        assert.ok(
          requireClean() === plan.branch && git('rev-parse', 'HEAD') === plan.head,
          'Checkout changed',
        );
      await confirmed(plan, target, read);
      if (tip === plan.base) {
        if (git('rev-parse', 'refs/remotes/origin/main') !== plan.head) {
          git('fetch', '--no-tags', '--no-recurse-submodules', 'origin', main + ':refs/remotes/origin/main');
          assert.ok(git('rev-parse', 'refs/remotes/origin/main') === plan.head, 'Remote main changed');
          remoteHeads(plan, true);
        }
        checkHistory(cwd, expectedRoot, { allRefs: true });
        advance(plan);
      }
      return await verify(id, read);
    } finally {
      rmdirSync(lock);
    }
  }
  return { prepare, describe, apply, verify, recover, doctor, githubRepo, checkTools, receiptData };
}

async function cli() {
  const [mode, ...args] = process.argv.slice(2);
  const { merge: token } = takeCredentials(process.env);
  assert.ok(!process.env.CI && !process.env.GITHUB_ACTIONS, 'Use a trusted local checkout');
  const flow = localMerge(process.cwd());
  if (mode === 'prepare' && !args.length) {
    flow.describe(flow.prepare());
    return;
  }
  const reader = (target?: string | null) =>
    target && target !== 'local'
      ? mergeReader(target, token && process.platform !== 'darwin' ? () => token : undefined)
      : undefined;
  if (mode === 'doctor' && args.length === 1 && args[0] === '--local') return flow.doctor();
  if ((mode === 'doctor' || mode === 'setup') && !args.length) {
    const repo = flow.githubRepo();
    if (mode === 'setup') enroll(repo);
    return flow.doctor(repo, reader(repo));
  }
  if ((mode === 'verify' || mode === 'recover') && args.length === 1) {
    const id = args[0]!;
    const read = reader(flow.receiptData(id).target);
    const plan = await (mode === 'recover' ? flow.recover(id, read) : flow.verify(id, read));
    console.log('Verified reviewed main at ' + plan.head);
    return;
  }
  assert.ok(mode === 'safe' || mode === 'apply', 'Unexpected command');
  const legacyPush = mode === 'apply' && args[1] === '--push';
  let target: string | undefined;
  if (mode === 'safe' || legacyPush) {
    if (mode === 'safe' && args[0] === '--rehearsal') {
      args.shift();
      target = 'local';
    } else {
      target = flow.githubRepo();
      if (legacyPush) {
        assert.ok(args.length === 3 && args[2] === target, 'Expected the SSH origin as push destination');
        args.splice(1);
      }
    }
    flow.checkTools();
  }
  assert.ok(args.length <= 1, 'Unexpected arguments');
  let approval = args[0];
  if (!approval) {
    assert.ok(process.stdin.isTTY, 'Supply the reviewed ID after inspection');
    const plan = flow.prepare();
    flow.describe(plan);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const purpose = target ? 'atomic push to ' + target + ' and fast-forward' : 'local fast-forward only';
      const answer = await rl.question(
        'After review enter the full review ID to approve ' + purpose + ' or press Enter to cancel. ',
      );
      approval = answer.trim();
    } finally {
      rl.close();
    }
  }
  assert.ok(hash.test(approval), 'Missing or invalid review approval');
  const read = reader(target);
  const receipt = await flow.apply(
    approval,
    (head) => verifyDocker(process.cwd(), [head], head),
    target,
    read,
  );
  console.log(target ? 'Verified origin and fast-forwarded local main.' : 'Fast-forwarded local main only.');
  console.log('Recheck with npm run merge:verify -- ' + receipt);
}

if (import.meta.main)
  cli().catch((error: unknown) => {
    const message = error instanceof Error ? error.message.split('\n')[0] : '';
    console.error(
      'Merge stopped.',
      message && /^[a-zA-Z][a-zA-Z ,.0-9-]{2,120}$/.test(message)
        ? message
        : 'Check Git state, privacy hooks and Docker. Inspect both refs before retrying.',
    );
    process.exitCode = 1;
  });
