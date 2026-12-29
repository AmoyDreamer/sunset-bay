import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API } from 'typescript/sync';
import {
  isImportDeclaration,
  isExportDeclaration,
  isImportTypeNode,
  isImportEqualsDeclaration,
  isCallExpression,
  isStringLiteral,
  SyntaxKind,
  type Node,
} from 'typescript/ast';

const layers = {
  'modules/simulation': [],
  'modules/localization': [],
  'modules/protocol': ['modules/simulation'],
  'modules/room': ['modules/protocol', 'modules/simulation'],
  'apps/game/workers': [],
  'apps/game': ['modules/localization', 'modules/simulation', 'modules/protocol', 'modules/room'],
  'apps/worker': ['modules/room', 'modules/protocol'],
  'apps/lan': ['modules/room', 'modules/protocol'],
} as const;
type Layer = keyof typeof layers;
const layerOf = (file: string) => (Object.keys(layers) as Layer[]).find((key) => file.startsWith(key + '/'));

function allowed(layer: Layer, file: string, dependency: string) {
  if (dependency.startsWith('.')) {
    const target = layerOf(posix.join(posix.dirname(file), dependency));
    const allowedLayers: readonly Layer[] = layers[layer];
    return target !== undefined && (target === layer || allowedLayers.includes(target));
  }
  if (layer === 'apps/game') return dependency === 'three' || dependency.startsWith('three/addons/');
  if (layer === 'apps/lan') return dependency === 'ws' || dependency.startsWith('node:');
  return false;
}

// Inspect type-only imports and re-exports as well as dependencies kept by a bundler.
// The classic heartbeat runs in a Blob and must have no runtime imports.
export function checkImports(api: API, file: string, source: string) {
  const layer = layerOf(file);
  if (!layer) throw new Error('Missing application layer for ' + file);
  const lease = api.createSourceFile(file, source);
  function visit(node: Node) {
    if (isImportDeclaration(node) || isExportDeclaration(node)) {
      const dep = node.moduleSpecifier;
      if (dep && (layer === 'apps/game/workers' || !isStringLiteral(dep) || !allowed(layer!, file, dep.text)))
        throw new Error('Disallowed dependency in ' + file);
    }
    if (
      isImportTypeNode(node) ||
      isImportEqualsDeclaration(node) ||
      (isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword)
    )
      throw new Error('Use static ESM imports in ' + file);
    node.forEachChild(visit);
  }
  try {
    visit(lease.sourceFile);
  } finally {
    lease.dispose();
  }
}

const projects = ['modules', 'game', 'presence', 'lan', 'worker', 'tests', 'tools'] as const;
type Project = (typeof projects)[number];
export function projectOf(file: string): Project {
  if (!file.endsWith('.ts')) throw new Error('Use TypeScript for first-party code');
  if (file.startsWith('tools/types/')) return 'modules';
  if (file.startsWith('tests/worker/')) return 'worker';
  if (file.startsWith('tests/')) return 'tests';
  if (file.startsWith('tools/') || !file.includes('/')) return 'tools';
  const layer = layerOf(file);
  if (!layer) throw new Error('Unclassified source file ' + file);
  if (layer.startsWith('modules/')) return 'modules';
  if (layer === 'apps/game/workers') return 'presence';
  if (layer === 'apps/game') return 'game';
  if (layer === 'apps/worker') return 'worker';
  return 'lan';
}
const generated = new Set([
  'node_modules',
  'coverage',
  'artifacts',
  'dist',
  'test-results',
  'playwright-report',
  '.git',
  '.openai',
  '.wrangler',
]);
export function sources(dir = '.'): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = posix.join(dir, entry.name);
    if (generated.has(path) || path === 'RoomServer.mjs') continue;
    if (entry.isDirectory()) files.push(...sources(path));
    else if (/\.[cm]?[jt]sx?$/.test(entry.name)) files.push(path);
  }
  return files.sort();
}

export function checkProject(project: Project, files: string[]) {
  const config = project === 'tools' ? 'tsconfig.json' : 'tsconfig.' + project + '.json';
  const compiler = fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json')));
  const result = spawnSync(
    process.execPath,
    [
      compiler,
      '-p',
      config,
      '--pretty',
      'false',
      '--listFiles',
      '--strict',
      '--noUncheckedIndexedAccess',
      '--exactOptionalPropertyTypes',
      '--isolatedModules',
      '--verbatimModuleSyntax',
      '--noEmit',
    ],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  const output = result.stdout.trim().split(/\r?\n/);
  if (result.status !== 0)
    throw new Error(
      config + ' failed\n' + output.filter((line) => !line.endsWith('.ts')).join('\n') + result.stderr,
    );
  const checked = new Set(output.map((path) => relative(process.cwd(), path).split(sep).join('/')));
  for (const file of files) if (!checked.has(file)) throw new Error(config + ' missed ' + file);
  console.log(config + ' checked ' + files.length + ' assigned files');
}

if (import.meta.main) {
  const files = sources();
  const assigned = files.map((file) => ({ file, project: projectOf(file) }));
  for (const project of projects)
    checkProject(
      project,
      assigned.filter((row) => row.project === project).map((row) => row.file),
    );
  const api = new API();
  try {
    for (const file of files) if (layerOf(file)) checkImports(api, file, readFileSync(file, 'utf8'));
  } finally {
    api.close();
  }
  console.log('All ' + files.length + ' TypeScript files checked, including type-only dependencies.');
}
