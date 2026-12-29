import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const kind = process.argv[2];
if (kind !== 'gamepad' && kind !== 'field') throw new Error('Unknown offline check');
const name = kind + '-check';
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const template = await readFile(new URL('tests/scenarios/' + name + '.html', root), 'utf8');
const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['tests/scenarios/' + name + '.ts'],
  bundle: true,
  minify: true,
  write: false,
  charset: 'utf8',
  target: 'es2020',
});
const page = template
  .replace('BUILD_VERSION', version)
  .replace('/*CHECK*/', () => outputFiles[0]!.text.replace(/<\/script/gi, '<\\/script'));
await mkdir(new URL('artifacts/', root), { recursive: true });
const path = 'artifacts/' + name + '.html';
await writeFile(new URL(path, root), page);
console.log(path);
