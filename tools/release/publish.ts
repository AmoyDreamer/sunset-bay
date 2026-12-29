import assert from 'node:assert/strict';
import type { Candidate } from './candidate.ts';
import type { Request } from './github.ts';

interface Asset {
  id: number;
  name: string;
  state: string;
  size: number;
}
interface Release {
  id: number;
  tag_name: string;
  draft: boolean;
  name: string;
  body: string;
  prerelease: boolean;
}
function id(value: number) {
  assert.ok(Number.isSafeInteger(value) && value > 0, 'Invalid response ID');
  return value;
}

export async function publish(
  candidate: Candidate,
  repo: string,
  tagObject: string,
  request: Request,
  write = false,
) {
  const { commit, receipt, tag, assets, bytes } = candidate;
  assert.match(repo, /^[\w-]+\/[\w.-]+$/);
  assert.ok(!repo.includes('..') && !repo.endsWith('/.'));
  assert.match(tagObject, /^[0-9a-f]{40}$/);
  const base = 'repos/' + repo;
  const releases = base + '/releases';
  const notes =
    '[Changelog](https://github.com/' +
    repo +
    '/blob/' +
    tag +
    '/CHANGELOG.md) · [版本历史](https://github.com/' +
    repo +
    '/blob/' +
    tag +
    '/CHANGELOG.zh-CN.md)\n\n<!-- verified ' +
    receipt +
    ' ' +
    commit +
    ' ' +
    tagObject +
    ' -->';
  async function guard() {
    const meta = (await request(base)) as {
      private: boolean;
      full_name: string;
      default_branch: string;
      permissions: { push: boolean };
    };
    assert.ok(
      meta.full_name === repo &&
        meta.private === true &&
        meta.default_branch === 'main' &&
        meta.permissions.push === true,
      'Expected private origin with write access',
    );
    for (const [ref, type, sha] of [
      ['heads/main', 'commit', commit],
      ['tags/' + tag, 'tag', tagObject],
    ]) {
      const remote = (await request(base + '/git/ref/' + ref)) as { object: { type: string; sha: string } };
      assert.ok(
        remote.object.type === type && remote.object.sha === sha,
        'Remote main or annotated tag changed',
      );
    }
    const annotation = (await request(base + '/git/tags/' + tagObject)) as {
      tag: string;
      object: { sha: string; type: string };
    };
    assert.ok(
      annotation.tag === tag && annotation.object.type === 'commit' && annotation.object.sha === commit,
      'Unexpected tag target',
    );
  }

  async function pages<T>(path: string) {
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const items = (await request(path + '?per_page=100&page=' + page)) as T[];
      assert.ok(Array.isArray(items));
      all.push(...items);
      if (items.length < 100) return all;
    }
  }
  async function find() {
    const matches = (await pages<Release>(releases)).filter((r) => r.tag_name === tag);
    assert.ok(matches.length <= 1, 'Conflicting releases or drafts');
    const target = matches[0];
    if (target) {
      id(target.id);
      assert.ok(
        target.name === tag &&
          target.body === notes &&
          target.prerelease === false &&
          typeof target.draft === 'boolean',
        'Existing version belongs to a different release. Never overwrite it.',
      );
    }
    return target;
  }
  async function inspect(target: Release) {
    const found = new Set<string>();
    for (const file of await pages<Asset>(releases + '/' + target.id + '/assets')) {
      const i = assets.findIndex((a) => a.name === file.name);
      assert.ok(
        i >= 0 && !found.has(file.name) && file.state === 'uploaded' && file.size === bytes[i]!.length,
        'Unexpected, duplicate or incomplete asset',
      );
      const data = await request(releases + '/assets/' + id(file.id), 'GET', undefined, true);
      assert.ok(Buffer.isBuffer(data) && bytes[i]!.equals(data), 'Remote asset differs from tested bytes');
      found.add(file.name);
    }
    return found;
  }

  await guard();
  let release = await find();
  if (!release) {
    assert.ok(write, 'No published release');
    await guard();
    const draft = (await request(releases, 'POST', {
      tag_name: tag,
      target_commitish: commit,
      name: tag,
      body: notes,
      draft: true,
      prerelease: false,
    })) as Release;
    release = await find();
    assert.ok(release?.draft && release.id === draft.id, 'Draft creation needs reconciliation');
  }
  const path = releases + '/' + release.id;
  const found = await inspect(release);
  if (!release.draft) {
    assert.equal(found.size, assets.length, 'Published release is incomplete');
    await guard();
    return 'already verified';
  }
  assert.ok(write, 'Release is still a draft');
  for (const [i, item] of assets.entries()) {
    if (found.has(item.name)) continue;
    const state = await find();
    assert.ok(state?.draft && state.id === release.id, 'Draft changed');
    await guard();
    await request(path + '/assets?name=' + encodeURIComponent(item.name), 'POST', bytes[i]!);
  }
  assert.equal((await inspect(release)).size, assets.length, 'Incomplete draft');
  const ready = await find();
  assert.ok(ready?.draft && ready.id === release.id, 'Draft changed before publication');
  await guard();
  await request(path, 'PATCH', { draft: false });
  const published = await find();
  assert.ok(
    published && !published.draft && published.id === release.id,
    'Reconcile publication before retrying',
  );
  assert.equal((await inspect(published)).size, assets.length, 'Incomplete publication');
  await guard();
  return 'published and verified';
}
