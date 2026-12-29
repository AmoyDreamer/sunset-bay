// Read Git objects, never personal config files. Never log raw patches, identities or messages.
import { isUtf8 } from 'node:buffer';
import { checkIndexEntry, isReviewedMedia } from './check-source.ts';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkText } from './check-deployment.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function checkIdentity(email: string) {
  if (!/^(?:[\w.+-]+(?:\[bot\])?@users\.noreply\.github\.com|noreply@github\.com)$/i.test(email)) {
    throw new Error('Use a GitHub noreply address for author, committer, tagger and attribution trailers.');
  }
}

function checkMessage(label: string, text: string) {
  for (const address of text.match(/[\w.+-]{1,64}(?:\[bot\])?@[\w.-]{1,250}\.[a-z]{2,63}/gi) ?? [])
    checkIdentity(address);
  checkText(label, text);
  for (const match of text.matchAll(
    /^(?:co-authored-by|signed-off-by|reviewed-by|acked-by):[^\n]*?<([^<>\n]+)>/gim,
  ))
    checkIdentity(match[1]!);
}

export function checkLocalIdentity(cwd: string) {
  for (const key of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    const identity = git(cwd, 'var', key);
    checkIdentity(identity.match(/<([^<>]+)> \d+ [+-]\d{4}/)?.[1] ?? '');
    checkMessage('identity', identity);
  }
}

// Git diff can omit binary content or honor .gitattributes. Walk the actual
// objects introduced by every commit, including side branches and merge edits.
function checkObjects(cwd: string, refs: string[]) {
  const changes = git(
    cwd,
    'log',
    '--format=',
    '--no-show-signature',
    '--root',
    '--raw',
    '-z',
    '--no-abbrev',
    '--no-renames',
    '--diff-merges=first-parent',
    ...refs,
  ).split('\0');
  if (changes.pop() !== '' || changes.length % 2) throw new Error('Invalid history records.');
  const paths = new Map();
  for (let i = 0; i < changes.length; i += 2) {
    const [, mode, , oid, status] = changes[i]!.split(' ');
    if (status === 'D') continue;
    const name = changes[i + 1];
    if (!oid || !mode || !/^[a-f0-9]{40,64}$/.test(oid) || !name || /[\p{Cc}\ufffd]/u.test(name))
      throw new Error('Invalid history entry.');
    checkText('history path', name);
    try {
      checkIndexEntry(mode, name);
    } catch {
      throw new Error('Unreviewed path or file type in history at object ' + oid.slice(0, 12));
    }
    if (!paths.has(oid)) paths.set(oid, new Set());
    paths.get(oid).add(name);
  }
  const objects = [...paths.keys()];
  // Keep binary framing intact and bound memory independently of history length.
  for (let start = 0; start < objects.length; start += 32) {
    const batch = objects.slice(start, start + 32);
    const output = execFileSync('git', ['--no-replace-objects', 'cat-file', '--batch'], {
      cwd,
      input: batch.join('\n') + '\n',
      stdio: 'pipe',
      maxBuffer: 64 * 1024 * 1024,
    });
    let offset = 0;
    for (const oid of batch) {
      const end = output.indexOf(10, offset);
      const [id, type, length] = output.toString('ascii', offset, end).split(' ');
      offset = end + 1;
      const next = offset + Number(length);
      if (end < 0 || id !== oid || type !== 'blob' || !length || !/^\d+$/.test(length) || output[next] !== 10)
        throw new Error('Invalid history blob.');
      const data = output.subarray(offset, next);
      offset = next + 1;
      const label = 'history object ' + oid.slice(0, 12);
      for (const name of paths.get(oid)) {
        if (isReviewedMedia(name, data)) continue;
        if (data.includes(0) || !isUtf8(data)) throw new Error(label + ': unexpected binary data');
        checkText(label, data.toString('utf8'), name);
      }
    }
    if (offset !== output.length) throw new Error('Unexpected history output.');
  }
}

function checkTagMetadata(tag: string, ref: string) {
  const header = tag.split('\n\n', 1)[0]!;
  const name = header.match(/^tag (.+)$/m)?.[1];
  if (!/^type commit$/m.test(header) || !name || ref !== 'refs/tags/' + name)
    throw new Error('Review nested or mismatched tag metadata.');
  checkIdentity(header.match(/^tagger .*<([^<>]+)> \d+ [+-]\d{4}$/m)?.[1] ?? '');
  checkMessage('tag message', tag);
}

function inspectRefs(cwd: string) {
  const rows = git(cwd, 'for-each-ref', '--format=%(objecttype) %(objectname) %(refname)');
  for (const row of rows.trimEnd().split('\n').filter(Boolean)) {
    const [type, oid, name] = row.split(' ');
    if (!name || !oid) throw new Error('Invalid reference');
    checkMessage('reference', name);
    if (type === 'commit') continue;
    if (type !== 'tag' || git(cwd, 'cat-file', '-t', oid + '^{}').trim() !== 'commit')
      throw new Error('Review non-commit references before publication.');
    const tag = git(cwd, 'cat-file', 'tag', oid);
    checkTagMetadata(tag, name);
  }
}

// A root cannot contain its own commit ID. Trust the reviewed ID in the
// clone or CI settings. Independent clones must still have one shared root.
function trustedRoot(cwd: string) {
  const local = git(cwd, 'config', '--local', '--get', '--default', '', 'sunsetbay.root').trim();
  const ci = process.env.BAY_HISTORY_ROOT;
  if (local && ci && local !== ci) throw new Error('Conflicting history root pins.');
  if (local || ci) return local || ci!;
  const main = git(cwd, 'for-each-ref', '--format=%(refname)', 'refs/heads/main', 'refs/remotes/origin/main');
  return git(cwd, 'rev-list', '--max-parents=0', 'HEAD', ...main.trim().split('\n').filter(Boolean)).trim();
}

export function checkHistory(cwd: string, expected = trustedRoot(cwd), { allRefs = false } = {}) {
  const refs = allRefs ? ['--all', 'HEAD'] : ['HEAD'];
  if (allRefs) inspectRefs(cwd);
  return checkReachable(cwd, expected, refs);
}

function checkReachable(cwd: string, expected: string, refs: string[]) {
  if (git(cwd, 'rev-parse', '--is-shallow-repository').trim() !== 'false')
    throw new Error('Full history required. Fetch the complete branch before checking.');
  if (!objectId.test(expected) || git(cwd, 'rev-list', '--max-parents=0', ...refs).trim() !== expected)
    throw new Error('Unexpected root. Keep this source history independent.');

  const fields = git(
    cwd,
    'log',
    '--no-show-signature',
    '-z',
    '--format=%H%x00%ae%x00%ce%x00%an%n%cn%n%B',
    ...refs,
  ).split('\0');
  if (fields.pop() !== '' || !fields.length || fields.length % 4) throw new Error('Invalid Git metadata.');
  for (let i = 0; i < fields.length; i += 4) {
    try {
      checkIdentity(fields[i + 1]!);
      checkIdentity(fields[i + 2]!);
      checkMessage('message', fields[i + 3]!);
    } catch {
      throw new Error('Review identity, attribution or links in commit ' + fields[i]!.slice(0, 12) + '.');
    }
  }

  checkObjects(cwd, refs);
  return fields.length / 4;
}

const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

// The server advertised these old tips to git push. Reject even an intervening
// fast-forward to an ancestor of the reviewed head. Git checks them again on receipt.
export function checkMergeRefs(input: string, guard: string) {
  const [base, head, topic, extra] = guard.split(' ');
  if (
    !base ||
    !head ||
    !topic?.startsWith('refs/heads/') ||
    topic === 'refs/heads/main' ||
    !objectId.test(base) ||
    !objectId.test(head) ||
    extra !== undefined
  )
    throw new Error('Invalid merge guard.');
  const expected = new Set([
    head + ' refs/heads/main ' + base,
    head + ' ' + topic + ' ' + '0'.repeat(head.length),
  ]);
  for (const row of input.split('\n').filter(Boolean)) {
    if (!expected.delete(row.slice(row.indexOf(' ') + 1))) throw new Error('Push target changed.');
  }
  if (expected.size) throw new Error('Incomplete atomic update.');
}

// Git passes every outgoing ref on stdin, including detached commits and tags.
// Never substitute HEAD for the object the remote is about to receive.
export function checkPush(cwd: string, input: string, expected = trustedRoot(cwd)) {
  const commits = new Set<string>();
  for (const line of input.split('\n')) {
    if (!line) continue;
    const fields = line.split(' ');
    const [source, oid, destination, previous] = fields;
    if (
      fields.length !== 4 ||
      !source ||
      !oid ||
      !objectId.test(oid) ||
      !destination?.startsWith('refs/') ||
      !previous ||
      !objectId.test(previous) ||
      previous.length !== oid.length
    )
      throw new Error('Invalid pre-push input.');
    if (/^0+$/.test(oid) && source === '(delete)') continue;
    git(cwd, 'check-ref-format', destination);
    checkMessage('destination', destination);
    const type = git(cwd, 'cat-file', '-t', oid).trim();
    if (type === 'tag') checkTagMetadata(git(cwd, 'cat-file', 'tag', oid), destination);
    else if (type !== 'commit') throw new Error('Review non-commit push targets.');
    commits.add(git(cwd, 'rev-parse', '--verify', oid + '^{commit}').trim());
  }
  return commits.size ? checkReachable(cwd, expected, [...commits]) : 0;
}

// Each page is the closed main-branch PR list from GitHub. A former merge
// can survive in the PR record even when a fresh full clone is clean.
export function checkPulls(cwd: string, pages: unknown, expected = trustedRoot(cwd)) {
  const ref = 'refs/remotes/origin/main';
  checkReachable(cwd, expected, [ref]);
  const main = new Set(git(cwd, 'rev-list', ref).trim().split('\n'));
  if (!Array.isArray(pages) || !pages.length) throw new Error('Expected paginated pull requests.');
  let count = 0;
  const seen = new Set<number>();
  for (const page of pages) {
    if (!Array.isArray(page)) throw new Error('Invalid pull request page.');
    for (const row of page) {
      if (
        !Number.isSafeInteger(row?.number) ||
        row.number <= 0 ||
        seen.has(row.number) ||
        row.base?.ref !== 'main'
      )
        throw new Error('Invalid pull request record.');
      seen.add(row.number);
      try {
        if (typeof row.title !== 'string' || (row.body !== null && typeof row.body !== 'string'))
          throw new Error();
        checkMessage('pull request', row.title + '\n' + (row.body ?? ''));
        if (row.merged_at === null) continue;
        if (
          typeof row.merged_at !== 'string' ||
          !Number.isFinite(Date.parse(row.merged_at)) ||
          !main.has(row.merge_commit_sha)
        )
          throw new Error();
        count++;
      } catch {
        throw new Error('Review private metadata or a missing merge reference on PR #' + row.number + '.');
      }
    }
  }
  return count;
}

export function checkTag(cwd: string, name: string, version: string) {
  if (!/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(name) || name !== 'v' + version)
    throw new Error('Expected a stable tag matching package.json.');
  const ref = 'refs/tags/' + name;
  if (
    git(cwd, 'cat-file', '-t', ref).trim() !== 'tag' ||
    git(cwd, 'rev-parse', ref + '^{commit}') !== git(cwd, 'rev-parse', 'HEAD')
  )
    throw new Error('An annotated tag on the verified commit is required.');
  if (git(cwd, 'rev-parse', 'HEAD') !== git(cwd, 'rev-parse', 'refs/remotes/origin/main'))
    throw new Error('The release must match the current tip of origin/main.');
  checkTagMetadata(git(cwd, 'cat-file', 'tag', ref), ref);
}

if (import.meta.main) {
  try {
    const [action, path] = process.argv.slice(2);
    if (action === '--commit-msg' || action === '--pre-push') {
      // Hooks run from the checkout but use the installed, reviewed code.
      try {
        if (action === '--commit-msg') {
          if (!path) throw new Error();
          checkLocalIdentity(process.cwd());
          checkMessage('message', readFileSync(path, 'utf8'));
        } else {
          const input = readFileSync(0, 'utf8');
          if (process.env.BAY_MERGE_REFS) checkMergeRefs(input, process.env.BAY_MERGE_REFS);
          checkPush(process.cwd(), input);
        }
      } catch {
        throw new Error(
          'Privacy check blocked this Git operation. Review identities, messages, refs and history locally.',
        );
      }
    } else if (action === '--pulls') {
      if (process.stdin.isTTY) throw new Error('Pipe paginated JSON from the GitHub API.');
      let pages: unknown;
      try {
        pages = JSON.parse(readFileSync(0, 'utf8'));
      } catch {
        throw new Error('Expected closed main pull request pages on stdin.');
      }
      const count = checkPulls(root, pages);
      console.log('Verified ' + count + ' merged pull requests against origin/main.');
    } else if (action === '--identity') {
      checkLocalIdentity(root);
      console.log('Git identity check passed.');
    } else {
      const count = checkHistory(root, undefined, { allRefs: process.argv.includes('--all-refs') });
      if (process.env.GITHUB_REF_TYPE === 'tag') {
        const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
        checkTag(root, process.env.GITHUB_REF_NAME ?? '', pkg.version);
      }
      console.log('History checks passed for ' + count + ' commits.');
    }
  } catch (error) {
    // Git can include command output in exceptions, even with piped stderr.
    console.error(
      !(error instanceof Error) || 'status' in error
        ? 'Git check failed. Review the full checkout, identity and tag ancestry.'
        : error.message,
    );
    process.exitCode = 1;
  }
}
