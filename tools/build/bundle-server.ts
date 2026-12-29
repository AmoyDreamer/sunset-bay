import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import { notices } from '../checks/notices.ts';

const { version } = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
const license = await readFile(new URL('../../LICENSE', import.meta.url), 'utf8');
const { lan } = notices();
if (lan.includes('*/')) throw new Error('Invalid room server license text');
const result = await build({
  entryPoints: ['apps/lan/server.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  charset: 'utf8',
  minify: true,
  metafile: true,
  write: false,
  banner: {
    js: `/* Sunset Bay room server ${version}
${license.trimEnd()}
${lan}
*/
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);`,
  },
  // Use the portable JS implementation and Node's built-in UTF-8 check on every platform.
  define: {
    'process.env.WS_NO_BUFFER_UTIL': 'true',
    'process.env.WS_NO_UTF_8_VALIDATE': 'true',
  },
});
const [meta] = Object.values(result.metafile.outputs);
if (!meta || result.outputFiles.length !== 1) throw new Error('Expected one server bundle');
for (const dep of meta.imports) {
  if (!isBuiltin(dep.path)) throw new Error('Unbundled server dependency: ' + dep.path);
}
if (Object.keys(meta.inputs).some((path) => path.includes('node_modules/three/'))) {
  throw new Error('Unexpected browser renderer in server build');
}
const { contents } = result.outputFiles[0]!;
const output = process.argv[2] || new URL('../../RoomServer.mjs', import.meta.url);
await writeFile(output, contents);
console.log('RoomServer.mjs · ' + contents.length + ' bytes');
