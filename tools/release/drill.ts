import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest, type Candidate } from './candidate.ts';
import type { Request } from './github.ts';
import { publish } from './publish.ts';

// A private in-memory repository with a single tag. No credentials or sockets.
export function simulation(candidate: Candidate) {
  const repo = 'fixture/game',
    object = 'b'.repeat(40);
  const root = 'repos/' + repo;
  const releases: Record<string, unknown>[] = [];
  const data = new Map<string, Buffer>();
  const writes: string[] = [];
  const api: Request = async (path, method = 'GET', body) => {
    const url = new URL('https://fixture.invalid/' + path);
    const route = url.pathname.slice(root.length + 1);
    if (method !== 'GET') writes.push(method + ' ' + route);
    if (path === root)
      return { full_name: repo, private: true, default_branch: 'main', permissions: { push: true } };
    if (route === '/git/ref/heads/main') return { object: { type: 'commit', sha: candidate.commit } };
    if (route === '/git/ref/tags/' + candidate.tag) return { object: { type: 'tag', sha: object } };
    if (route === '/git/tags/' + object)
      return { tag: candidate.tag, object: { type: 'commit', sha: candidate.commit } };
    if (route === '/releases') {
      if (method === 'GET') return structuredClone(releases);
      assert.equal(method, 'POST');
      assert.equal(releases.length, 0);
      const next = { id: 1, ...body };
      releases.push(next);
      return next;
    }
    if (route === '/releases/1/assets') {
      if (method === 'GET')
        return [...data].map(([name, file], i) => ({
          name,
          id: i + 1,
          size: file.length,
          state: 'uploaded',
        }));
      assert.equal(method, 'POST');
      const name = url.searchParams.get('name')!;
      assert.ok(releases[0]?.draft && !data.has(name) && Buffer.isBuffer(body));
      data.set(name, Buffer.from(body));
      return {};
    }
    if (route.startsWith('/releases/assets/')) return [...data.values()][Number(route.split('/').at(-1)) - 1];
    assert.equal(route, '/releases/1');
    assert.equal(method, 'PATCH');
    assert.deepEqual(body, { draft: false });
    releases[0]!.draft = false;
    return releases[0];
  };
  return { repo, object, api, writes, data, releases };
}

export async function drill(candidate: Candidate, baseline: Pick<Candidate, 'assets' | 'bytes'> = candidate) {
  const { repo, object, api, data, writes } = simulation(candidate);
  const interrupted: Request = async (...args) => {
    const response = await api(...args);
    if (data.size === 2 && args[1] === 'POST') throw new Error('Lost upload acknowledgement');
    return response;
  };
  await assert.rejects(publish(candidate, repo, object, interrupted, true), /Lost upload/);
  assert.equal(await publish(candidate, repo, object, api, true), 'published and verified');
  assert.equal(await publish(candidate, repo, object, api, true), 'already verified');
  assert.equal(writes.length, 6);

  // Simulate switching the complete distribution, then a corrupt Worker.
  // Restore the saved directory. Do not "repair" it from the candidate.
  const scratch = mkdtempSync(join(tmpdir(), 'bay-drill-'));
  try {
    const active = join(scratch, 'active'),
      previous = join(scratch, 'previous');
    const init = mkdtempSync(join(scratch, 'stage-'));
    for (const [i, item] of baseline.assets.entries())
      writeFileSync(join(init, item.name), baseline.bytes[i]!);
    renameSync(init, active);
    const healthy = (assets: Candidate['assets']) =>
      assets.every((a) => digest(readFileSync(join(active, a.name))) === a.sha256);
    assert.ok(healthy(baseline.assets));
    renameSync(active, previous);
    const staged = mkdtempSync(join(scratch, 'stage-'));
    for (const { name } of candidate.assets) writeFileSync(join(staged, name), data.get(name)!);
    renameSync(staged, active);
    assert.ok(healthy(candidate.assets));
    writeFileSync(join(active, candidate.assets[2]!.name), 'fault');
    assert.ok(!healthy(candidate.assets));
    renameSync(active, join(scratch, 'quarantine'));
    renameSync(previous, active);
    assert.ok(healthy(baseline.assets));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return 'Offline drill passed. Recovered upload, duplicate blocked, damaged Worker detected and prior files restored.';
}
