import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkTag } from '../checks/check-history.ts';
import { git, previous, save, source, verify } from './candidate.ts';
import { drill } from './drill.ts';
import { github } from './github.ts';
import { origin, plan } from './quota.ts';
import { publish } from './publish.ts';

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  const token = process.env.BAY_RELEASE_TOKEN;
  const billing = process.env.BAY_BILLING_TOKEN;
  delete process.env.BAY_RELEASE_TOKEN;
  delete process.env.BAY_BILLING_TOKEN;
  const root = process.cwd();
  if (mode === 'prepare' || mode === 'auto' || mode === 'local') {
    assert.ok(args.length <= (mode === 'local' ? 0 : 1), 'Expected at most one account review file');
    const selected =
      mode === 'local' ? { route: 'local', reason: 'Explicit local export' } : await plan(args[0], billing);
    console.log(JSON.stringify(selected));
    if (mode === 'prepare') return;
    const src = source();
    const local = selected.route === 'local';
    const wire = execFileSync('bash', ['tools/ci/docker.sh', ...(local ? ['--export'] : []), src.commit], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', local ? 'pipe' : 'inherit', 'inherit'],
    });
    assert.deepEqual(source(), src, 'Source changed during verification');
    if (!local) {
      console.log('Ready for the separately authorized hosted workflow. No push or dispatch performed.');
      return;
    }
    const receipt = save(root, src, wire);
    verify(root, src, receipt);
    console.log('Verified export in artifacts/emergency/' + receipt);
    console.log('Keep this digest separately. Receipt ' + receipt);
    return;
  }

  const [receipt] = args;
  assert.ok(receipt && ['drill', 'verify', 'publish'].includes(mode!), 'Expected command and receipt');
  const candidate = verify(root, source(), receipt);
  if (args.length === 1) {
    console.log('Verified ' + candidate.tag + ' at ' + candidate.commit);
    if (mode !== 'verify') console.log(await drill(candidate));
    return;
  }

  if (mode === 'drill' && args.length === 4) {
    const [, dir, version, sums] = args;
    const baseline = previous(dir!, version!, sums!);
    console.log(await drill(candidate, baseline));
    console.log('Restored and checked v' + version + ' in scratch storage.');
    return;
  }
  const [, action, repo, object] = args;
  const write = mode === 'publish' && action === '--apply';
  assert.ok(
    (write || (mode === 'verify' && action === '--remote')) && args.length === 4 && repo && object && token,
    'Expected a specific action, repository, tag object and dedicated token',
  );
  assert.equal(origin(), repo);
  checkTag(root, candidate.tag, candidate.version);
  assert.equal(git('rev-parse', '--verify', 'refs/tags/' + candidate.tag), object, 'Tag object changed');
  const lock = join(git('rev-parse', '--git-common-dir'), 'bay-publish.lock');
  if (write) mkdirSync(lock);
  try {
    console.log(await publish(candidate, repo, object, github(token), write));
  } finally {
    if (write) rmdirSync(lock);
  }
}
main().catch((error: unknown) => {
  // Avoid printing API payloads, tokens, diffs or artifact contents.
  const message = error instanceof Error ? error.message.split('\n')[0] : '';
  console.error(
    'Release stopped.',
    message && /^[a-zA-Z][a-zA-Z ,.0-9-]{2,120}$/.test(message)
      ? message
      : 'Check inputs, permissions and the last successful step.',
  );
  process.exitCode = 1;
});
