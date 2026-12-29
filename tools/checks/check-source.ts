interface Artifact {
  version: string;
  resolved: string;
  integrity: string;
  hasInstallScript?: boolean;
  dev?: boolean;
  license: string;
}
interface Lock {
  packages: Record<string, Artifact> & { '': { dependencies: Record<string, string> } };
}
// Runs before npm ci. Use only Node built-ins and never echo untrusted values.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const media = JSON.parse(readFileSync(new URL('assets/inventory.json', root), 'utf8'));
const runtime: Record<string, string> = {
  three: 'MIT',
  ws: 'MIT',
  '@fontsource/barlow-condensed': 'OFL-1.1',
};
const reviewedLicenses = new Set([
  'MIT',
  'OFL-1.1',
  'ISC',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
]);
// Tooling licenses never authorize an extra dependency in the game bundles.
function reviewedTool(name: string, license: string) {
  switch (license) {
    case 'MPL-2.0':
      return /^lightningcss(?:-[a-z0-9-]+)?$/.test(name);
    case 'LGPL-3.0-or-later':
      return name.startsWith('@img/sharp-libvips-');
    case 'Apache-2.0 AND LGPL-3.0-or-later':
      return name.startsWith('@img/sharp-win32-');
    case 'Apache-2.0 AND LGPL-3.0-or-later AND MIT':
      return name === '@img/sharp-wasm32';
    case '0BSD':
      return name === 'tslib';
    case 'CC0-1.0':
      return name === '@speed-highlight/core';
    case 'MIT OR Apache-2.0':
      return name === '@cloudflare/workers-types';
    default:
      return false;
  }
}
// Installation runs with --ignore-scripts, including these reviewed optional binaries.
const hooks = new Map([
  ['node_modules/esbuild', '0.28.2'],
  ['node_modules/workerd', '1.20261216.1'],
  ['node_modules/fsevents', '2.3.3'],
]);
const textFiles = new Set([
  'tools/ci/Dockerfile',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  '.npmrc',
  '.nvmrc',
  '.prettierignore',
  '.env.example',
  'LICENSE',
]);

const localDirectories = new Set([
  '.openai',
  '.wrangler',
  '.aws',
  '.ssh',
  '.idea',
  '.vscode',
  'node_modules',
  'artifacts',
  'dist',
  'coverage',
  'playwright-report',
  'test-results',
]);

// The Git index includes paths that were force-added despite .gitignore.
// A local .env outside the index must never be read by this check.
export function checkIndexEntry(mode: string, name: string) {
  const text =
    textFiles.has(name) || /\.(?:m?[jt]s|json|md|css|txt|html|ya?ml|sql|sha256|command|sh)$/.test(name);
  // Earlier commits can contain files now ignored and no longer in the index.
  const local = name
    .split('/')
    .some(
      (part: string) =>
        localDirectories.has(part.toLowerCase()) ||
        /^(?:\.env(?:\.|$)|\.dev\.vars|wrangler\.(?:jsonc?|toml)$)/i.test(part) ||
        /\.local(?:\.|$)/i.test(part),
    );
  const generated = name === 'SunsetBay.html' || name === 'RoomServer.mjs';
  if (
    !['100644', '100755'].includes(mode) ||
    generated ||
    (!text && !Object.hasOwn(media, name)) ||
    (name !== '.env.example' && local)
  ) {
    throw new Error('Unreviewed source path or file type. Inspect the index locally before distribution.');
  }
}

function checkIndex() {
  const list = execFileSync('git', ['ls-files', '--stage', '-z'], {
    cwd: fileURLToPath(root),
    encoding: 'utf8',
  });
  for (const entry of list.split('\0').filter(Boolean)) {
    checkIndexEntry(entry.slice(0, 6), entry.slice(entry.indexOf('\t') + 1));
  }
  if (
    execFileSync('git', ['ls-files', '--cached', '--ignored', '--exclude-per-directory=.gitignore', '-z'], {
      cwd: fileURLToPath(root),
    }).length
  )
    throw new Error(
      'Ignored files in Git index. Review with git ls-files -ci --exclude-per-directory=.gitignore',
    );
}

export function checkLock(lock: Lock) {
  const deps = lock.packages[''].dependencies;
  const seen = new Set();
  for (const [path, pkg] of Object.entries<Artifact>(lock.packages)) {
    if (!path) continue;
    // Each lock entry must fetch the exact named package and version, including
    // scoped and nested dependencies. Review aliases separately before admitting one.
    const name = path.split('node_modules/').at(-1)!;
    const tarball = name.split('/').at(-1) + '-' + pkg.version + '.tgz';
    if (
      !/^https:\/\/registry\.npmjs\.org\/[a-zA-Z0-9._@+/-]+\.tgz$/.test(pkg.resolved) ||
      pkg.resolved !== 'https://registry.npmjs.org/' + name + '/-/' + tarball ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/.test(pkg.integrity) ||
      (pkg.hasInstallScript && hooks.get(path) !== pkg.version)
    )
      throw new Error('Unreviewed registry artifact, integrity or install hook in package-lock.json');
    const { dev } = pkg;
    if (!reviewedLicenses.has(pkg.license) && !(dev && reviewedTool(name, pkg.license)))
      throw new Error('Unreviewed dependency license in package-lock.json');
    if (dev) continue;
    if (
      path !== 'node_modules/' + name ||
      !Object.hasOwn(runtime, name) ||
      pkg.license !== runtime[name] ||
      deps[name] !== pkg.version
    )
      throw new Error('Review runtime package version and redistribution license');
    seen.add(name);
  }
  if (seen.size !== Object.keys(runtime).length || seen.size !== Object.keys(deps).length)
    throw new Error('Runtime dependency inventory is incomplete');
}

// The history scan uses the same fingerprints as the release checks. A changed
// image must not fall through to text scanning, even if an old revision removed it.
export function isReviewedMedia(name: string, bytes: Uint8Array) {
  if (!Object.hasOwn(media, name)) return false;
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== media[name]) throw new Error('Media in history requires fingerprint and license review.');
  return true;
}

export function checkMedia(read: (file: URL) => Buffer = readFileSync) {
  for (const path of [
    'assets/sky.jpg',
    'assets/road.jpg',
    'docs/coast.jpg',
    'node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff2',
  ]) {
    if (!Object.hasOwn(media, path)) throw new Error('Incomplete media inventory');
  }
  for (const [file, hash] of Object.entries(media)) {
    if (!/^(assets|docs|node_modules)\/[\w@./-]+$/.test(file) || file.split('/').includes('..'))
      throw new Error('Invalid media location');
    if (
      createHash('sha256')
        .update(read(new URL(file, root)))
        .digest('hex') !== hash
    )
      throw new Error('Media changed. Review origin, metadata and license before updating the inventory.');
  }
}

if (import.meta.main) {
  if (existsSync(new URL('.git', root))) checkIndex();
  if (readFileSync(new URL('.npmrc', root), 'utf8').trim() !== 'registry=https://registry.npmjs.org/')
    throw new Error('Review project npm configuration. Keep credentials outside the repository.');
  checkLock(JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8')));
  console.log('Source and dependency policy passed.');
}
