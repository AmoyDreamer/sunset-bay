import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { digest, evidence, names, previous, save, summary, verify } from '../../tools/release/candidate.ts';
import { drill, simulation } from '../../tools/release/drill.ts';
import { select } from '../../tools/release/quota.ts';
import { publish } from '../../tools/release/publish.ts';
import { github, type Request } from '../../tools/release/github.ts';
import { checkText } from '../../tools/checks/check-deployment.ts';

const src = { version: '1.2.3', commit: 'a'.repeat(40), tree: 'c'.repeat(40) };
const list = names(src.version);
function sums(b: Buffer[]) {
  return Buffer.from(
    b
      .slice(0, 3)
      .map((data, i) => digest(data) + '  ' + list[i] + '\n')
      .join(''),
  );
}
const original = list.slice(0, 3).map((name) => Buffer.from(name));
const bytes = [...original, sums(original)];
const transcript = Buffer.from(
  'Testing ' +
    src.tree +
    ' on aarch64\n Tests 509 passed (509)\n  13 passed (5.2m)\nSix seats online, co-op revision 11 completed draws\n  1 passed (1.1m)\nLocal verification complete.\n',
);
const record = summary(src, bytes, evidence(transcript, src.tree));
const receipt = digest(JSON.stringify(record, null, 2) + '\n');
const candidate = { ...record, receipt, bytes };
const wire = JSON.stringify({ record, payload: bytes.map((data) => data.toString('base64')) });

test('only a complete report for this tree can identify a bundle', () => {
  assert.throws(() => evidence(transcript, src.commit));
  for (const marker of ['verification complete', 'Six seats online', '509 passed', '13 passed', '1 passed']) {
    assert.throws(() =>
      summary(src, bytes, evidence(Buffer.from(transcript.toString().replace(marker, 'missing')), src.tree)),
    );
  }
  assert.throws(() => names('../1.2.3'));
  assert.throws(() => names('1.02.3'));
});

test('atomic fixed-name export rejects links, extra paths and a replaced bundle with matching sums', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'bay-export-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(() => save(root, { ...src, commit: src.tree }, wire));
  assert.throws(() => save(root, src, wire.replace('509', '510').replace('exitCode":0', 'exitCode":1')));
  assert.deepEqual(readdirSync(root), []);
  symlinkSync(root, join(root, 'artifacts'), 'dir');
  assert.throws(() => save(root, src, wire));
  rmSync(join(root, 'artifacts'));
  assert.equal(save(root, src, wire), receipt);
  assert.deepEqual(verify(root, src, receipt), candidate);
  assert.throws(() => save(root, src, wire));
  assert.throws(() => verify(root, { ...src, version: '1.2.4' }, receipt));
  assert.throws(() => verify(root, { ...src, tree: src.commit }, receipt));
  assert.throws(() => verify(root, src, '../' + receipt));
  const dir = join(root, 'artifacts', 'emergency', receipt);
  writeFileSync(join(dir, 'unexpected'), 'x');
  assert.throws(() => verify(root, src, receipt));
  rmSync(join(dir, 'unexpected'));
  const first = join(dir, list[0]!);
  rmSync(first);
  symlinkSync(join(dir, list[1]!), first);
  assert.throws(() => verify(root, src, receipt));
  rmSync(first);
  const altered = [Buffer.from('new'), ...bytes.slice(1)];
  altered[3] = sums(altered);
  writeFileSync(first, altered[0]!);
  writeFileSync(join(dir, 'SHA256SUMS'), altered[3]);
  assert.throws(() => verify(root, src, receipt));
  writeFileSync(join(dir, 'release-manifest.json'), JSON.stringify(summary(src, altered, record.tests)));
  assert.throws(() => verify(root, src, receipt), /record changed/);
});

test('only current account-wide evidence with a hard stop can select hosted verification', async () => {
  const now = new Date('2026-12-25T16:00:00Z');
  const review = {
    repository: 'fixture/game',
    checkedAt: now.toISOString(),
    includedUSD: 12,
    usedUSD: 10,
    freeStorageMiB: 200,
    zeroBudgetBlocksUsage: true,
    linuxUSDPerMinute: 0.006,
  };
  const response = {
    user: 'fixture',
    timePeriod: { year: 2026, month: 12 },
    usageItems: [{ grossAmount: 10, netAmount: 0 }],
  };
  const calls: string[] = [];
  const read: Request = async (path, method = 'GET') => {
    assert.equal(method, 'GET');
    calls.push(path);
    return path === 'user' ? { login: 'fixture' } : response;
  };
  const route = async (patch = {}, api = read) =>
    (await select(review.repository, { ...review, ...patch }, api, now)).route;
  for (const patch of [
    { usedUSD: 12 },
    { usedUSD: 11.65 },
    { includedUSD: NaN },
    { linuxUSDPerMinute: 0 },
    { checkedAt: 'invalid' },
    { checkedAt: '2026-12-25T15:44:00Z' },
    { checkedAt: '2026-12-25T17:00:00Z' },
    { repository: 'another/game' },
    { zeroBudgetBlocksUsage: false },
    { freeStorageMiB: 0 },
  ]) {
    assert.equal(await route(patch), 'local');
  }
  assert.equal(calls.length, 0);
  assert.equal(await route(), 'hosted');
  assert.deepEqual(calls, ['user', 'users/fixture/settings/billing/usage/summary?year=2026&month=12']);
  assert.equal(
    await route({}, async () => {
      throw new Error('Unavailable');
    }),
    'local',
  );
  for (const data of [
    { user: 'other' },
    { timePeriod: { year: 2026, month: 11 } },
    { usageItems: [] },
    { usageItems: [{ grossAmount: 12, netAmount: 0 }] },
    { usageItems: [{ grossAmount: 8, netAmount: 1 }] },
    { usageItems: [{}] },
  ]) {
    assert.equal(
      await route({}, async (p) => (p === 'user' ? { login: 'fixture' } : { ...response, ...data })),
      'local',
    );
  }
});

test('lost upload responses resume missing assets once and roll back a damaged Worker offline', async () => {
  assert.match(await drill(candidate), /prior files restored/);
});

test('publication is read-only by default and reconciles an ambiguous final response', async () => {
  const { repo, object, api, writes, data } = simulation(candidate);
  await assert.rejects(publish(candidate, repo, object, api));
  assert.equal(writes.length, 0);
  const lost: Request = async (...args) => {
    const reply = await api(...args);
    if (args[1] === 'PATCH') throw new Error('lost response');
    return reply;
  };
  await assert.rejects(publish(candidate, repo, object, lost, true), /lost response/);
  assert.equal(await publish(candidate, repo, object, api), 'already verified');
  assert.equal(writes.length, 6);
  assert.deepEqual([...data.keys()], list);
  data.delete('SHA256SUMS');
  await assert.rejects(publish(candidate, repo, object, api, true), /incomplete/);
  assert.equal(writes.length, 6);
});

test('reject wrong private scope, branch, lightweight tag and target before writing', async () => {
  for (const [suffix, reply] of [
    ['game', { private: false }],
    ['heads/main', { object: { type: 'commit', sha: src.tree } }],
    ['tags/v1.2.3', { object: { type: 'commit', sha: src.commit } }],
    ['b'.repeat(40), { tag: 'v1.2.3', object: { type: 'tag', sha: src.commit } }],
  ] as const) {
    const { repo, object, api, writes } = simulation(candidate);
    await assert.rejects(
      publish(
        candidate,
        repo,
        object,
        (path, ...args) => (path.endsWith(suffix) ? Promise.resolve(reply) : api(path, ...args)),
        true,
      ),
    );
    assert.equal(writes.length, 0);
  }
});

test('conflicting drafts, duplicate versions, swapped bytes and late retagging cannot be published', async () => {
  for (const fault of ['other', 'duplicate', 'extra', 'swap', 'retag']) {
    const { repo, object, api, writes, data, releases } = simulation(candidate);
    const intercept: Request = async (...args) => {
      if (fault === 'retag' && data.size === 4 && args[0].includes('/git/ref/tags'))
        return { object: { type: 'tag', sha: src.tree } };
      const reply = await api(...args);
      if (args[1] === 'POST' && data.size === 1) {
        if (fault === 'other') releases[0]!.body = 'foreign';
        if (fault === 'duplicate') releases.push({ ...releases[0] });
        if (fault === 'extra') data.set('unreviewed', Buffer.from('a'));
        if (fault === 'swap') data.set(list[0]!, Buffer.alloc(bytes[0]!.length));
      }
      return reply;
    };
    await assert.rejects(publish(candidate, repo, object, intercept, true));
    assert.ok(!writes.some((w) => w.startsWith('PATCH')));
  }
});

test('only the GitHub adapter may use the API hosts and downloads strip authentication on redirects', async () => {
  const host = ['api', 'github.com'].join('.');
  const cdn = ['release-assets', 'githubusercontent', 'com'].join('.');
  assert.throws(() => checkText('README.md', host));
  checkText('tools/release/github.ts', host);
  const read = github('fixture');
  const locations = ['other.invalid', cdn];
  const stub = vi.fn(async (url: string | URL, options: RequestInit) => {
    if (new URL(url).host === host)
      return new Response(null, {
        status: 302,
        headers: { location: 'https://' + locations.shift() + '/asset' },
      });
    assert.equal(new URL(url).host, cdn);
    assert.ok(!new Headers(options.headers).has('authorization'));
    return new Response('abc');
  });
  vi.stubGlobal('fetch', stub);
  try {
    await assert.rejects(read('asset', 'GET', undefined, true), /Unexpected asset redirect/);
    assert.deepEqual(await read('asset', 'GET', undefined, true), Buffer.from('abc'));
    assert.equal(stub.mock.calls.length, 3);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a rollback uses the independently pinned old inventory and leaves the archived bytes intact', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bay-previous-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const old = names('1.2.2');
  const files = old.slice(0, 3).map((name) => Buffer.from('previous ' + name));
  const sums = Buffer.from(files.map((data, i) => digest(data) + '  ' + old[i] + '\n').join(''));
  for (const [i, value] of [...files, sums].entries()) writeFileSync(join(dir, old[i]!), value);
  const baseline = previous(dir, '1.2.2', digest(sums));
  assert.throws(() => previous(dir, '1.2.2', digest('other')));
  assert.throws(() => previous(dir, '1.2.3', digest(sums)));
  await drill(candidate, baseline);
  assert.deepEqual(previous(dir, '1.2.2', digest(sums)), baseline);
  writeFileSync(join(dir, old[1]!), Buffer.from('drift'));
  assert.throws(() => previous(dir, '1.2.2', digest(sums)));
});

test('a failed verifier cannot emit export data even when tee succeeds', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bay-export-fail-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const launcher = readFileSync(new URL('../../tools/ci/container.sh', import.meta.url), 'utf8');
  const shell = launcher.split("bash -ec '")[1]!.split("\n    '")[0]!;
  writeFileSync(join(dir, 'verify.sh'), 'echo failure; exit 37\n');
  const result = spawnSync(
    'bash',
    ['-ec', 'tar(){ :; }; timeout(){ bash verify.sh; }; ' + shell, 'verify', src.commit, 'export'],
    { cwd: dir, encoding: 'utf8' },
  );
  assert.equal(result.status, 37);
  assert.match(result.stderr, /failure/);
  assert.equal(result.stdout, '');
});
