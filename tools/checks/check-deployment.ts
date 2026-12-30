// Distribution must work at the recipient's origin. This check never
// contacts a host and diagnostics never echo the matched URL or line.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Reviewed references for source, package management, credits and standards.
// Match exact hosts so a lookalike subdomain cannot inherit an exception.
const references = new Set([
  'github.com',
  'docs.github.com',
  'registry.npmjs.org',
  'opencollective.com',
  'tidelift.com',
  'eslint.org',
  'developer.mozilla.org',
  'learn.microsoft.com',
  'developers.cloudflare.com',
  'semver.org',
  'www.w3.org',
  'www.sitemaps.org',
  'polyhaven.com',
  'opensource.org',
  'openfontlicense.org',
  'scripts.sil.org',
  'stun.cloudflare.com',
]);

function allowed(host: string) {
  return (
    references.has(host) ||
    /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(host) ||
    /(?:^|\.)(?:invalid|test|example|example\.(?:com|org|net))$/.test(host)
  );
}

// Match only reviewed upstream copyright lines in the files that distribute them.
const credits = new Map([
  ['d377fe587fb0e9ef49c763cfb7de77b959d8649ffe0791e0de1c63390ff16e7b', 'node_modules/ws/LICENSE'],
  ['d02c3794bef585e0cd7bf1219a48459b1f82b2058bae1289db73c57388f6bdd4', 'licenses/async-limiter.txt'],
]);
function checkContact(file: string, content: string, source: string) {
  const email = /(?<![\w.+-])[\w.+-]{1,64}(?:\[bot\])?@[\w.-]{1,250}\.[a-z]{2,63}\b/gi;
  for (const match of content.matchAll(email)) {
    const address = match[0].toLowerCase();
    const host = address.split('@')[1]!;
    if (address === 'git@github.com') continue;
    if (
      /^users\.noreply\.github\.com$/.test(host) ||
      address === 'noreply@github.com' ||
      /(?:^|\.)(?:invalid|test|example|example\.(?:com|org|net))$/.test(host)
    )
      continue;
    const start = content.lastIndexOf('\n', match.index) + 1;
    const end = content.indexOf('\n', match.index);
    const line = content.slice(start, end < 0 ? undefined : end).trim();
    const credit = credits.get(createHash('sha256').update(line).digest('hex'));
    if (
      credit &&
      (source === credit ||
        source === 'THIRD_PARTY.txt' ||
        source === 'RoomServer.mjs' ||
        /^sunset-bay-(?:worker-)?\d+\.\d+\.\d+\.zip$/.test(source))
    )
      continue;
    throw new Error(file + ':' + content.slice(0, start).split('\n').length + ': unreviewed email address');
  }
}

export function checkText(file: string, text: string, source = file) {
  // Bundlers can escape slashes or dots. Include protocol-relative links
  // and bare hosting names, without interpreting base64 as a URL.
  // Normalize encoded URL punctuation without decoding arbitrary binary payloads.
  const content = text
    // A stringified stylesheet can have a class selector right after a line break.
    .replace(/\\[nrt](?=\.)/g, ' ')
    .replaceAll('\\/', '/')
    .replace(/(?:\\u00|\\x|%)(2e|2f|3a|3f|40|26|3d|5b|5d|5c)/gi, (_: string, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  checkContact(file, content, source.replaceAll('\\', '/'));
  const privateData =
    /(?:^|[\s"'(=])(?:[a-z]:)?[\\/](?:users|home)[\\/][^\\/\s]+[\\/]|[?&](?:access_token|auth_token|api_key|signature|x-amz-signature)=[\w%+-]+/im.exec(
      content,
    );
  if (privateData) {
    const line = content.slice(0, privateData.index).split('\n').length;
    throw new Error(file + ':' + line + ': personal path or URL credential');
  }
  // An archive link can expose private repository names even on a trusted host.
  const privatePath = /github\.com[/:][\w.-]+\/[\w.-]+[-_.]private(?:\.git)?(?:\b|$)/i.exec(content);
  if (privatePath) {
    const line = content.slice(0, privatePath.index).split('\n').length;
    throw new Error(file + ':' + line + ': private repository reference');
  }
  const userInfo = /(?:https?:|wss?:|(?<![\w+/]))\/\/[^\s/@"'<>?#]+@/i.exec(content);
  if (userInfo) {
    const line = content.slice(0, userInfo.index).split('\n').length;
    throw new Error(file + ':' + line + ': user information in URL');
  }
  // Only the complete upstream credit lines, never a host-wide exception.
  // The Worker can embed the HTML with escaped newlines.
  const client =
    source === 'THIRD_PARTY.txt' ||
    source === 'SunsetBay.html' ||
    source === 'dist/server/index.js' ||
    /^sunset-bay-(?:worker-)?\d+\.\d+\.\d+\.zip$/.test(source);
  let links = content;
  if (client || source === 'licenses/ltc.txt')
    links = links.replace(
      /(^|\n|\\n)  Project page: https:\/\/eheitzresearch\.wordpress\.com\/415-2\/(?=\r?\n|\\n|$)/g,
      '$1',
    );
  if (client || source === 'licenses/filament.txt')
    links = links.replace(
      /(^|\n|\\n) +http:\/\/www\.apache\.org\/licenses\/(?:LICENSE-2\.0)?(?=\r?\n|\\n|$)/g,
      '$1',
    );
  const urls = /(?:https?:|wss?:|(?<![\w+/]))\/\/(?:[^\s/@"'<>?#]+@)?(\[[\da-f:.]+\]|[\w-]+(?:\.[\w-]+)+)/gi;
  const bare = /(?<![\w.@-])(?:[\w-]+\.)+(?:site|app|dev|cloud|io|net|org|com)\b/gi;
  for (const pattern of [urls, bare]) {
    for (const match of links.matchAll(pattern)) {
      const host = (match[1] ?? match[0]).toLowerCase();
      const releaseAPI =
        (source === 'tools/release/github.ts' || source === 'tools/checks/check-deployment.ts') &&
        ['api.github.com', 'uploads.github.com', 'release-assets.githubusercontent.com'].includes(host);
      if (!releaseAPI && !allowed(host)) {
        const line = links.slice(0, match.index).split('\n').length;
        throw new Error(file + ':' + line + ': unexpected deployment address or unreviewed external host');
      }
    }
  }
}

const outputs = ['SunsetBay.html', 'RoomServer.mjs', 'dist/server/index.js'];
const ignored = new Set([
  '.git',
  'node_modules',
  'artifacts',
  'dist',
  'coverage',
  'playwright-report',
  'test-results',
  '.wrangler',
  '.openai',
  '.idea',
  '.vscode',
  ...outputs,
]);

// Also works in source archives without Git metadata.
export function checkSources(root: string, dir = '') {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = entry.name;
    if (ignored.has(name) || (name !== '.env.example' && /^(?:\.env\b|\.dev\.vars)/.test(name))) continue;
    const file = join(dir, name);
    if (entry.isDirectory()) checkSources(root, file);
    else if (entry.isFile() && !/\.(?:jpg|png|woff2|sqlite|db|key|pem|log|zip)$/i.test(file))
      checkText(file, readFileSync(join(root, file), 'utf8'));
  }
}

export function checkBuild(root: string) {
  checkSources(root);
  for (const file of outputs) checkText(file, readFileSync(join(root, file), 'utf8'));
}

export function checkRelease(dir: string, version: string) {
  for (const file of ['SunsetBay.html', 'SHA256SUMS']) checkText(file, readFileSync(join(dir, file), 'utf8'));
  for (const file of ['sunset-bay-' + version + '.zip', 'sunset-bay-worker-' + version + '.zip']) {
    const contents = execFileSync('unzip', ['-p', join(dir, file)], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    checkText(file, contents);
  }
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  if (process.argv.includes('--source')) checkSources(root);
  else checkBuild(root);
  if (process.argv.includes('--release')) {
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    checkRelease(join(root, 'artifacts/release'), version);
  }
  console.log('Deployment address checks passed.');
}
